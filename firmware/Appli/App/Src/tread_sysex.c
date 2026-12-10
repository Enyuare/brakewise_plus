/**
  ******************************************************************************
  * @file    tread_sysex.c
  * @brief   MIDI System Exclusive transport: framing, septet packing, and
  *          the IDENTIFY / GET / PUT commands.
  ******************************************************************************
  *
  * Transmit is a generator rather than a staged buffer. A DATA response
  * carrying a full 4064-byte calibration blob is about 4.7 KB on the wire,
  * and staging that would mean a second copy of a payload already sitting
  * in the storage layer's buffer. Instead the fixed prefix is staged (it is
  * at most a few dozen bytes) and the packed payload is generated a group
  * at a time straight out of that buffer, through a small window that
  * TinyUSB drains at whatever rate its endpoint allows.
  *
  * Receive is the mirror image. A PUT is unpacked into the storage layer's
  * buffer as its bytes arrive, with the CRC accumulated byte by byte, so
  * the packed form is never held anywhere. The decode is bounded by the
  * buffer's own size rather than by the declared payload_len, so a
  * malformed or hostile message cannot run past the end of it.
  */

#include "tread_sysex.h"

#include "device_record.h"
#include "flash_store.h"
#include "main.h"
#include "tusb.h"
#include "nvm_flash.h"

#include <string.h>

/* MIDI status bytes and USB-MIDI code index numbers for SysEx. */
#define MIDI_STATUS_SYSEX_START 0xF0U
#define MIDI_STATUS_SYSEX_END   0xF7U

#define MIDI_CIN_SYSEX_START_OR_CONTINUE 0x04U
#define MIDI_CIN_SYSEX_END_1            0x05U
#define MIDI_CIN_SYSEX_END_2            0x06U
#define MIDI_CIN_SYSEX_END_3            0x07U

/*
 * Longest fixed argument list before a variable-length body: PUT's
 * slot (1) + payload_len (3 septets) + crc32 (5 septets) = 9.
 */
#define SYSEX_ARG_CAPACITY 16U

/*
 * Holds a response's fixed part - everything up to the payload. The
 * identify response is the longest at 31 bytes (32 minus its F7).
 */
#define SYSEX_PREFIX_CAPACITY 64U

/*
 * How much is offered to TinyUSB at once. Only needs to exceed the 8-byte
 * granularity of a packed group; the rest is headroom so the endpoint
 * rarely goes idle waiting for a refill.
 */
#define SYSEX_WINDOW_CAPACITY 64U

/*--------------------------------------------------------------------+
 * Receive state
 *--------------------------------------------------------------------*/

typedef enum
{
  RX_IDLE = 0,       /* outside any SysEx message */
  RX_MANUFACTURER,   /* saw F0, expecting 7D */
  RX_PRODUCT,        /* expecting 42 */
  RX_COMMAND,        /* expecting the command byte */
  RX_ARGS,           /* collecting the command's fixed arguments */
  RX_BODY,           /* streaming a variable-length body */
  RX_DISCARD         /* not for us - swallow to F7 without answering */
} SysEx_RxState_t;

static SysEx_RxState_t g_rx_state = RX_IDLE;
static uint8_t g_rx_command = 0U;
static uint8_t g_rx_args[SYSEX_ARG_CAPACITY];
static uint8_t g_rx_arg_count = 0U;
static uint8_t g_rx_args_expected = 0U;

/*
 * Set when a message has already gone wrong but its F7 has not arrived
 * yet. The rest is swallowed and the NACK is sent at F7, so the app gets
 * exactly one response per message it sent.
 */
static bool g_rx_failed = false;
static uint8_t g_rx_error = 0U;

/* Incremental 7->8 unpacking state for a PUT body. */
static uint8_t g_put_slot = 0U;
static uint16_t g_put_declared_length = 0U;
static uint32_t g_put_declared_crc = 0U;
static uint32_t g_put_crc = 0U;
static uint16_t g_put_written = 0U;
static uint8_t g_put_group_prefix = 0U;
static uint8_t g_put_group_position = 0U;
static bool g_put_have_prefix = false;

/*--------------------------------------------------------------------+
 * Transmit state
 *--------------------------------------------------------------------*/

typedef enum
{
  TX_IDLE = 0,
  TX_PREFIX,   /* draining the staged fixed part */
  TX_PAYLOAD,  /* packing the payload a group at a time */
  TX_END       /* the closing F7 */
} SysEx_TxStage_t;

static SysEx_TxStage_t g_tx_stage = TX_IDLE;
static uint8_t g_tx_prefix[SYSEX_PREFIX_CAPACITY];
static uint8_t g_tx_prefix_length = 0U;
static uint8_t g_tx_prefix_sent = 0U;
static bool g_tx_overflow = false;

/* Payload source: borrowed, not copied - the storage layer's buffer. */
static const uint8_t *g_tx_payload = NULL;
static uint16_t g_tx_payload_length = 0U;
static uint16_t g_tx_payload_index = 0U;

static uint8_t g_tx_window[SYSEX_WINDOW_CAPACITY];
static uint8_t g_tx_window_length = 0U;
static uint8_t g_tx_window_sent = 0U;

/*--------------------------------------------------------------------+
 * Deferred storage operations
 *--------------------------------------------------------------------*/

typedef enum
{
  PENDING_NONE = 0,
  PENDING_READ,
  PENDING_WRITE
} SysEx_Pending_t;

static SysEx_Pending_t g_pending = PENDING_NONE;
static uint8_t g_pending_slot = 0U;
static uint8_t g_pending_command = 0U;

/* A command that completed while an event was still on the wire. */
static bool g_dispatch_deferred = false;

/* Application-supplied IDENTIFY capability bits (BrakeWise Plus). */
static uint16_t g_extra_capabilities = 0U;

/*--------------------------------------------------------------------+
 * Septet packing
 *--------------------------------------------------------------------*/

size_t TreadSysEx_PackedSize(size_t length)
{
  if (length == 0U)
  {
    return 0U;
  }

  /* One prefix byte per group of up to 7, plus one septet per byte. */
  return length + ((length + 6U) / 7U);
}

size_t TreadSysEx_UnpackedSize(size_t packed_length)
{
  if (packed_length == 0U)
  {
    return 0U;
  }

  size_t whole_groups = packed_length / 8U;
  size_t remainder = packed_length % 8U;

  /* A remainder of exactly 1 would be a prefix byte with nothing after
     it, which no packer emits. */
  if (remainder == 1U)
  {
    return 0U;
  }

  return (whole_groups * 7U) + ((remainder > 0U) ? (remainder - 1U) : 0U);
}

size_t TreadSysEx_Pack(const uint8_t *input, size_t length, uint8_t *output)
{
  size_t written = 0U;
  size_t index = 0U;

  while (index < length)
  {
    size_t group = length - index;

    if (group > 7U)
    {
      group = 7U;
    }

    uint8_t prefix = 0U;

    for (size_t i = 0U; i < group; i++)
    {
      if ((input[index + i] & 0x80U) != 0U)
      {
        prefix |= (uint8_t)(1U << i);
      }
    }

    output[written++] = prefix;

    for (size_t i = 0U; i < group; i++)
    {
      output[written++] = (uint8_t)(input[index + i] & 0x7FU);
    }

    index += group;
  }

  return written;
}

size_t TreadSysEx_Unpack(const uint8_t *input, size_t length,
                          uint8_t *output, size_t output_capacity)
{
  size_t expected = TreadSysEx_UnpackedSize(length);

  if ((expected == 0U) || (expected > output_capacity))
  {
    return 0U;
  }

  size_t written = 0U;
  size_t index = 0U;

  while (index < length)
  {
    uint8_t prefix = input[index++];

    if ((prefix & 0x80U) != 0U)
    {
      return 0U;
    }

    size_t group = length - index;

    if (group > 7U)
    {
      group = 7U;
    }

    for (size_t i = 0U; i < group; i++)
    {
      uint8_t septet = input[index + i];

      if ((septet & 0x80U) != 0U)
      {
        return 0U;
      }

      output[written++] =
          (uint8_t)(septet | (((prefix >> i) & 0x01U) << 7));
    }

    index += group;
  }

  return written;
}

/*--------------------------------------------------------------------+
 * Response building
 *--------------------------------------------------------------------*/

static void SysEx_TxReset(void)
{
  g_tx_stage = TX_IDLE;
  g_tx_prefix_length = 0U;
  g_tx_prefix_sent = 0U;
  g_tx_overflow = false;
  g_tx_payload = NULL;
  g_tx_payload_length = 0U;
  g_tx_payload_index = 0U;
  g_tx_window_length = 0U;
  g_tx_window_sent = 0U;
}

static bool SysEx_TxBusy(void)
{
  return g_tx_stage != TX_IDLE;
}

static void SysEx_TxByte(uint8_t value)
{
  if (g_tx_prefix_length >= SYSEX_PREFIX_CAPACITY)
  {
    g_tx_overflow = true;
    return;
  }

  g_tx_prefix[g_tx_prefix_length++] = value;
}

/**
  * @brief Appends @p septet_count little-endian septets of @p value.
  */
static void SysEx_TxSeptets(uint32_t value, uint8_t septet_count)
{
  for (uint8_t i = 0U; i < septet_count; i++)
  {
    SysEx_TxByte((uint8_t)((value >> (7U * i)) & 0x7FU));
  }
}

static void SysEx_TxPacked(const uint8_t *data, size_t length)
{
  size_t packed_length = TreadSysEx_PackedSize(length);

  if ((g_tx_prefix_length + packed_length) > SYSEX_PREFIX_CAPACITY)
  {
    g_tx_overflow = true;
    return;
  }

  g_tx_prefix_length += (uint8_t)TreadSysEx_Pack(data, length,
                                                  &g_tx_prefix[g_tx_prefix_length]);
}

static void SysEx_TxBegin(uint8_t response)
{
  SysEx_TxReset();
  SysEx_TxByte(MIDI_STATUS_SYSEX_START);
  SysEx_TxByte(TREAD_SYSEX_MANUFACTURER_ID);
  SysEx_TxByte(TREAD_SYSEX_PRODUCT_ID);
  SysEx_TxByte(response);
}

/**
  * @brief Arms the built response for transmission.
  *
  * A response whose prefix overflowed is dropped rather than truncated: a
  * short SysEx would be parsed by the app as a valid but wrong message,
  * whereas silence is at least unambiguous. Nothing here can overflow
  * today - the static assert below covers the largest prefix - so this is
  * a guard, not a code path.
  *
  * @param payload      borrowed for the life of the transmission; the
  *                     storage layer's buffer, never a copy.
  */
static void SysEx_TxCommit(const uint8_t *payload, uint16_t payload_length)
{
  if (g_tx_overflow)
  {
    SysEx_TxReset();
    return;
  }

  g_tx_payload = payload;
  g_tx_payload_length = payload_length;
  g_tx_payload_index = 0U;
  g_tx_prefix_sent = 0U;
  g_tx_stage = TX_PREFIX;
}

static void SysEx_SendAck(uint8_t command)
{
  SysEx_TxBegin(TREAD_SYSEX_RSP_ACK);
  SysEx_TxByte((uint8_t)(command & 0x7FU));
  SysEx_TxCommit(NULL, 0U);
}

static void SysEx_SendNack(uint8_t command, uint8_t error)
{
  SysEx_TxBegin(TREAD_SYSEX_RSP_NACK);
  SysEx_TxByte((uint8_t)(command & 0x7FU));
  SysEx_TxByte((uint8_t)(error & 0x7FU));
  SysEx_TxCommit(NULL, 0U);
}

/**
  * @brief Builds a DATA response whose payload is packed straight out of
  *        the storage layer's buffer as it is transmitted.
  */
static void SysEx_SendData(uint8_t slot, const uint8_t *payload,
                            uint16_t length)
{
  SysEx_TxBegin(TREAD_SYSEX_RSP_DATA);
  SysEx_TxByte((uint8_t)(slot & 0x7FU));
  SysEx_TxSeptets(length, 3U);
  SysEx_TxSeptets(FlashStore_Crc32(payload, length), 5U);
  SysEx_TxCommit(payload, length);
}

/**
  * @brief Builds the identify response.
  */
static void SysEx_SendIdentify(void)
{
  uint16_t capabilities = 0U;

  if (NVM_IsUsable())
  {
    capabilities |= TREAD_SYSEX_CAP_STORAGE_PRESENT;
  }

  if (FlashStore_IsSlotPresent(FLASH_STORE_SLOT_DEVICE))
  {
    capabilities |= TREAD_SYSEX_CAP_SLOT0_VALID;
  }

  if (FlashStore_IsSlotPresent(FLASH_STORE_SLOT_APP))
  {
    capabilities |= TREAD_SYSEX_CAP_SLOT1_PRESENT;
  }

  /*
   * Deliberately independent of the bit above: a record can be stored and
   * readable (bit 1) yet still rejected by the sanity band, in which case
   * the compiled defaults are in force and this bit stays clear. That
   * difference is exactly what the app needs to tell "not calibrated yet"
   * from "calibration written but refused".
   */
  if (DeviceRecord_IsFromFlash())
  {
    capabilities |= TREAD_SYSEX_CAP_ENCODER_FROM_FLASH;
  }

  capabilities |= g_extra_capabilities;

  const DeviceRecord_t *record = DeviceRecord_Get();

  uint16_t hw_revision = record->hw_revision;

  if (hw_revision > 0x7FU)
  {
    /* The field is a u7 on the wire; a larger stored value is reported as
       the maximum rather than wrapping into a different revision. */
    hw_revision = 0x7FU;
  }

  SysEx_TxBegin(TREAD_SYSEX_RSP_IDENTIFY);

  SysEx_TxByte(TREAD_SYSEX_PROTOCOL_VERSION);
  SysEx_TxByte(TREAD_SYSEX_FW_VERSION_MAJOR);
  SysEx_TxByte(TREAD_SYSEX_FW_VERSION_MINOR);
  SysEx_TxByte(TREAD_SYSEX_FW_VERSION_PATCH);
  SysEx_TxByte((uint8_t)hw_revision);

  SysEx_TxSeptets(capabilities, 2U);

  SysEx_TxPacked((const uint8_t *)UID_BASE, 12U);

  SysEx_TxSeptets(FlashStore_GetSlotLength(FLASH_STORE_SLOT_DEVICE), 3U);
  SysEx_TxSeptets(FlashStore_GetSlotLength(FLASH_STORE_SLOT_APP), 3U);

  SysEx_TxCommit(NULL, 0U);
}

/*
 * 3 framing + 1 response id + 1 protocol + 3 firmware version
 * + 1 hw revision + 2 capability septets + 14 packed UID + 3 + 3 slot
 * lengths. The F7 is emitted by the generator, not staged.
 */
_Static_assert((3U + 1U + 1U + 3U + 1U + 2U + 14U + 3U + 3U) <=
                   SYSEX_PREFIX_CAPACITY,
               "identify response prefix must fit the staging buffer");

/*--------------------------------------------------------------------+
 * Transmit generator
 *--------------------------------------------------------------------*/

/**
  * @brief Refills the transmit window from whatever stage is current.
  * @retval false once the whole message has been generated.
  */
static bool SysEx_TxRefill(void)
{
  g_tx_window_length = 0U;
  g_tx_window_sent = 0U;

  if (g_tx_stage == TX_PREFIX)
  {
    while ((g_tx_prefix_sent < g_tx_prefix_length) &&
           (g_tx_window_length < SYSEX_WINDOW_CAPACITY))
    {
      g_tx_window[g_tx_window_length++] = g_tx_prefix[g_tx_prefix_sent++];
    }

    if (g_tx_prefix_sent >= g_tx_prefix_length)
    {
      g_tx_stage = (g_tx_payload_length > 0U) ? TX_PAYLOAD : TX_END;
    }

    return true;
  }

  if (g_tx_stage == TX_PAYLOAD)
  {
    /*
     * Whole groups only, so a group is never split across two refills -
     * the prefix byte and its septets always travel together.
     */
    while (((g_tx_window_length + 8U) <= SYSEX_WINDOW_CAPACITY) &&
           (g_tx_payload_index < g_tx_payload_length))
    {
      uint16_t remaining = g_tx_payload_length - g_tx_payload_index;
      size_t group = (remaining > 7U) ? 7U : remaining;

      g_tx_window_length += (uint8_t)TreadSysEx_Pack(
          &g_tx_payload[g_tx_payload_index], group,
          &g_tx_window[g_tx_window_length]);

      g_tx_payload_index += (uint16_t)group;
    }

    if (g_tx_payload_index >= g_tx_payload_length)
    {
      g_tx_stage = TX_END;
    }

    return true;
  }

  if (g_tx_stage == TX_END)
  {
    g_tx_window[g_tx_window_length++] = MIDI_STATUS_SYSEX_END;
    g_tx_stage = TX_IDLE;
    return true;
  }

  return false;
}

/*--------------------------------------------------------------------+
 * Command handling
 *--------------------------------------------------------------------*/

/**
  * @brief How many fixed argument septets a command carries.
  * @retval false if the command is not one this firmware knows.
  */
static bool SysEx_CommandArgCount(uint8_t command, uint8_t *count)
{
  switch (command)
  {
    case TREAD_SYSEX_CMD_IDENTIFY:
      *count = 0U;
      return true;

    case TREAD_SYSEX_CMD_GET:
      *count = 1U; /* slot */
      return true;

    case TREAD_SYSEX_CMD_PUT:
      *count = 9U; /* slot + payload_len (u21) + crc32 (u32) */
      return true;

    default:
      return false;
  }
}

static uint32_t SysEx_SeptetsToInt(const uint8_t *septets, uint8_t count)
{
  uint32_t value = 0U;

  for (uint8_t i = 0U; i < count; i++)
  {
    value |= ((uint32_t)(septets[i] & 0x7FU)) << (7U * i);
  }

  return value;
}

static void SysEx_Fail(uint8_t error)
{
  if (!g_rx_failed)
  {
    g_rx_failed = true;
    g_rx_error = error;
  }
}

/**
  * @brief Validates a PUT's arguments, once they have all arrived.
  *
  * Everything knowable before the body is checked here, so an oversized or
  * misaddressed write is rejected without ever touching storage - and the
  * body is still swallowed to the F7 so exactly one NACK comes back.
  */
static void SysEx_BeginPut(void)
{
  g_put_slot = (uint8_t)(g_rx_args[0] & 0x7FU);
  g_put_declared_length = (uint16_t)SysEx_SeptetsToInt(&g_rx_args[1], 3U);
  g_put_declared_crc = SysEx_SeptetsToInt(&g_rx_args[4], 5U);

  g_put_crc = FLASH_STORE_CRC32_INIT;
  g_put_written = 0U;
  g_put_group_prefix = 0U;
  g_put_group_position = 0U;
  g_put_have_prefix = false;

  if (g_put_slot >= FLASH_STORE_SLOT_COUNT)
  {
    SysEx_Fail(TREAD_SYSEX_ERR_UNKNOWN_SLOT);
    return;
  }

  if (g_put_declared_length > FLASH_STORE_MAX_PAYLOAD)
  {
    SysEx_Fail(TREAD_SYSEX_ERR_TOO_LONG);
    return;
  }

  if (!NVM_IsUsable())
  {
    SysEx_Fail(TREAD_SYSEX_ERR_NO_STORAGE);
    return;
  }

  if (!FlashStore_IsIdle() || (g_pending != PENDING_NONE))
  {
    SysEx_Fail(TREAD_SYSEX_ERR_BUSY);
    return;
  }
}

/**
  * @brief Consumes one unpacked payload byte of a PUT.
  *
  * Bounded by the storage buffer's own size as well as by the declared
  * length, so a message claiming one size and sending another cannot run
  * past the buffer.
  */
static void SysEx_PutByte(uint8_t value)
{
  if (g_put_written >= FLASH_STORE_MAX_PAYLOAD)
  {
    SysEx_Fail(TREAD_SYSEX_ERR_TOO_LONG);
    return;
  }

  if (g_put_written >= g_put_declared_length)
  {
    /* More payload than the message said it was sending. */
    SysEx_Fail(TREAD_SYSEX_ERR_MALFORMED);
    return;
  }

  FlashStore_GetBuffer()[g_put_written++] = value;
  g_put_crc = FlashStore_Crc32Update(g_put_crc, &value, 1U);
}

/**
  * @brief Feeds one body septet of a PUT through the 7->8 unpacking.
  */
static void SysEx_PutSeptet(uint8_t septet)
{
  if (!g_put_have_prefix)
  {
    g_put_group_prefix = septet;
    g_put_group_position = 0U;
    g_put_have_prefix = true;
    return;
  }

  SysEx_PutByte((uint8_t)(septet |
                          (((g_put_group_prefix >> g_put_group_position) &
                            0x01U)
                           << 7)));

  g_put_group_position++;

  if (g_put_group_position >= 7U)
  {
    g_put_have_prefix = false;
  }
}

/**
  * @brief Finishes a PUT whose F7 has arrived: verify, then commit.
  */
static void SysEx_FinishPut(void)
{
  if (g_put_written != g_put_declared_length)
  {
    SysEx_SendNack(TREAD_SYSEX_CMD_PUT, TREAD_SYSEX_ERR_MALFORMED);
    return;
  }

  if (FlashStore_Crc32Finalize(g_put_crc) != g_put_declared_crc)
  {
    SysEx_SendNack(TREAD_SYSEX_CMD_PUT, TREAD_SYSEX_ERR_BAD_CRC);
    return;
  }

  /*
   * Slot 0 is the one the firmware itself measures with, so an
   * implausible value is refused here rather than stored and then quietly
   * ignored at the next boot. A zero-length write is the documented way
   * to clear a slot, so it skips the check.
   */
  if ((g_put_slot == FLASH_STORE_SLOT_DEVICE) && (g_put_written > 0U))
  {
    DeviceRecord_t candidate;

    if (!DeviceRecord_Parse(FlashStore_GetBuffer(), g_put_written,
                             &candidate))
    {
      SysEx_SendNack(TREAD_SYSEX_CMD_PUT, TREAD_SYSEX_ERR_MALFORMED);
      return;
    }

    if (!DeviceRecord_IsSane(&candidate))
    {
      SysEx_SendNack(TREAD_SYSEX_CMD_PUT, TREAD_SYSEX_ERR_OUT_OF_RANGE);
      return;
    }
  }

  if (!FlashStore_BeginWrite(g_put_slot, g_put_written))
  {
    SysEx_SendNack(TREAD_SYSEX_CMD_PUT, TREAD_SYSEX_ERR_WRITE_FAILED);
    return;
  }

  /* The ACK waits for the erase and program to actually finish. */
  g_pending = PENDING_WRITE;
  g_pending_slot = g_put_slot;
  g_pending_command = TREAD_SYSEX_CMD_PUT;
}

/**
  * @brief Starts a GET, or answers it immediately when there is nothing
  *        stored.
  */
static void SysEx_HandleGet(void)
{
  uint8_t slot = (uint8_t)(g_rx_args[0] & 0x7FU);

  if (slot >= FLASH_STORE_SLOT_COUNT)
  {
    SysEx_SendNack(TREAD_SYSEX_CMD_GET, TREAD_SYSEX_ERR_UNKNOWN_SLOT);
    return;
  }

  if (!NVM_IsUsable())
  {
    SysEx_SendNack(TREAD_SYSEX_CMD_GET, TREAD_SYSEX_ERR_NO_STORAGE);
    return;
  }

  if (!FlashStore_IsIdle() || (g_pending != PENDING_NONE))
  {
    SysEx_SendNack(TREAD_SYSEX_CMD_GET, TREAD_SYSEX_ERR_BUSY);
    return;
  }

  if (!FlashStore_IsSlotPresent(slot))
  {
    /* An empty slot is a valid answer, not an error. */
    SysEx_SendData(slot, NULL, 0U);
    return;
  }

  if (!FlashStore_BeginRead(slot))
  {
    SysEx_SendNack(TREAD_SYSEX_CMD_GET, TREAD_SYSEX_ERR_NO_STORAGE);
    return;
  }

  g_pending = PENDING_READ;
  g_pending_slot = slot;
  g_pending_command = TREAD_SYSEX_CMD_GET;
}

/**
  * @brief Acts on a message whose F7 has arrived.
  */
static void SysEx_Dispatch(void)
{
  /*
   * A telemetry/capture event may still be on the wire. Building the
   * response now would reset the transmitter mid-message, so hold the
   * dispatch until the event has gone out. The app sends one command at a
   * time and waits, so the receive state is not overwritten meanwhile.
   */
  if (SysEx_TxBusy() || (g_tx_window_sent < g_tx_window_length))
  {
    g_dispatch_deferred = true;
    return;
  }

  g_dispatch_deferred = false;

  if (g_rx_failed)
  {
    SysEx_SendNack(g_rx_command, g_rx_error);
    return;
  }

  if (g_rx_arg_count < g_rx_args_expected)
  {
    /* Ended before its arguments were complete. */
    SysEx_SendNack(g_rx_command, TREAD_SYSEX_ERR_MALFORMED);
    return;
  }

  switch (g_rx_command)
  {
    case TREAD_SYSEX_CMD_IDENTIFY:
      SysEx_SendIdentify();
      break;

    case TREAD_SYSEX_CMD_GET:
      SysEx_HandleGet();
      break;

    case TREAD_SYSEX_CMD_PUT:
      SysEx_FinishPut();
      break;

    default:
      SysEx_SendNack(g_rx_command, TREAD_SYSEX_ERR_UNSUPPORTED);
      break;
  }
}

static void SysEx_StartMessage(void)
{
  g_rx_state = RX_MANUFACTURER;
  g_rx_command = 0U;
  g_rx_arg_count = 0U;
  g_rx_args_expected = 0U;
  g_rx_failed = false;
  g_rx_error = 0U;
}

/**
  * @brief Feeds one SysEx data byte through the receiver.
  */
static void SysEx_HandleByte(uint8_t byte)
{
  if (byte == MIDI_STATUS_SYSEX_START)
  {
    /*
     * An F0 while a message is already open means the previous one was
     * truncated. If it had got far enough to identify itself, say so
     * rather than leaving the app waiting for a response that will never
     * come; then start the new message cleanly.
     */
    if ((g_rx_state != RX_IDLE) && (g_rx_state != RX_DISCARD) &&
        (g_rx_command != 0U))
    {
      SysEx_SendNack(g_rx_command, TREAD_SYSEX_ERR_MALFORMED);
    }

    SysEx_StartMessage();
    return;
  }

  if (byte == MIDI_STATUS_SYSEX_END)
  {
    if ((g_rx_state == RX_ARGS) || (g_rx_state == RX_BODY))
    {
      SysEx_Dispatch();
    }

    g_rx_state = RX_IDLE;
    return;
  }

  if ((byte & 0x80U) != 0U)
  {
    /* A status byte inside a SysEx message: this one is not arriving
       intact. */
    if (g_rx_state != RX_IDLE)
    {
      g_rx_state = RX_DISCARD;
    }
    return;
  }

  switch (g_rx_state)
  {
    case RX_MANUFACTURER:
      /* Another vendor's SysEx - not ours, and not an error. */
      g_rx_state = (byte == TREAD_SYSEX_MANUFACTURER_ID) ? RX_PRODUCT
                                                         : RX_DISCARD;
      break;

    case RX_PRODUCT:
      g_rx_state = (byte == TREAD_SYSEX_PRODUCT_ID) ? RX_COMMAND : RX_DISCARD;
      break;

    case RX_COMMAND:
      g_rx_command = byte;

      if (!SysEx_CommandArgCount(byte, &g_rx_args_expected))
      {
        g_rx_args_expected = 0U;
        SysEx_Fail(TREAD_SYSEX_ERR_UNSUPPORTED);
      }

      g_rx_state = (g_rx_args_expected > 0U) ? RX_ARGS : RX_BODY;
      break;

    case RX_ARGS:
      g_rx_args[g_rx_arg_count++] = byte;

      if (g_rx_arg_count >= g_rx_args_expected)
      {
        g_rx_state = RX_BODY;

        if (!g_rx_failed && (g_rx_command == TREAD_SYSEX_CMD_PUT))
        {
          SysEx_BeginPut();
        }
      }
      break;

    case RX_BODY:
      if (g_rx_failed)
      {
        /* Swallowed, so the single NACK still lands at the F7. */
        break;
      }

      if (g_rx_command == TREAD_SYSEX_CMD_PUT)
      {
        SysEx_PutSeptet(byte);
      }
      else
      {
        /* No other command takes a body. */
        SysEx_Fail(TREAD_SYSEX_ERR_MALFORMED);
      }
      break;

    case RX_DISCARD:
    case RX_IDLE:
    default:
      break;
  }
}

/*--------------------------------------------------------------------+
 * Deferred completion
 *--------------------------------------------------------------------*/

/**
  * @brief Turns a finished storage operation into its response.
  */
static void SysEx_ServicePending(void)
{
  if ((g_pending == PENDING_NONE) || !FlashStore_IsIdle())
  {
    return;
  }

  /* The response buffer has to be free before a new response is built. */
  if (SysEx_TxBusy())
  {
    return;
  }

  FlashStore_Result_t result = FlashStore_GetResult();

  if (g_pending == PENDING_READ)
  {
    if (result == FLASH_STORE_RESULT_OK)
    {
      SysEx_SendData(g_pending_slot, FlashStore_GetBuffer(),
                      FlashStore_GetBufferLength());
    }
    else
    {
      SysEx_SendNack(g_pending_command, TREAD_SYSEX_ERR_NO_STORAGE);
    }
  }
  else
  {
    if (result == FLASH_STORE_RESULT_OK)
    {
      /*
       * A new device record takes effect now rather than at the next
       * boot, so the calibration sequence can write constants and
       * immediately verify them against the probe. Changing the
       * full-length reference is safe mid-run because
       * AutoRecalibrate_Service() re-anchors to it within ~300 ms of the
       * probe next coming to rest.
       */
      if (g_pending_slot == FLASH_STORE_SLOT_DEVICE)
      {
        DeviceRecord_Apply();
      }

      SysEx_SendAck(g_pending_command);
    }
    else
    {
      SysEx_SendNack(g_pending_command, TREAD_SYSEX_ERR_WRITE_FAILED);
    }
  }

  g_pending = PENDING_NONE;
}

/*--------------------------------------------------------------------+
 * Public interface
 *--------------------------------------------------------------------*/

static void SysEx_TxSigned(int32_t value, uint8_t septet_count)
{
  /* Two's complement, truncated to the field width. */
  SysEx_TxSeptets((uint32_t)value, septet_count);
}

static void SysEx_TxTelemetryBody(const TreadSysEx_Telemetry_t *t)
{
  SysEx_TxSeptets(t->timestamp_ms, 5U);
  SysEx_TxSigned(t->depth_counts, 5U);
  SysEx_TxSigned(t->depth_um, 5U);

  for (uint8_t i = 0U; i < 3U; i++)
  {
    SysEx_TxSeptets((uint16_t)t->accel[i], 3U);
  }

  for (uint8_t i = 0U; i < 3U; i++)
  {
    SysEx_TxSeptets((uint16_t)t->gyro[i], 3U);
  }

  SysEx_TxByte((uint8_t)(t->camera & 0x7FU));
  SysEx_TxByte((uint8_t)(t->flags & 0x7FU));
}

bool TreadSysEx_TxIdle(void)
{
  return !SysEx_TxBusy() && (g_tx_window_sent >= g_tx_window_length) &&
         !g_dispatch_deferred && (g_pending == PENDING_NONE);
}

bool TreadSysEx_SendTelemetry(const TreadSysEx_Telemetry_t *telemetry)
{
  if (!tud_midi_mounted() || !TreadSysEx_TxIdle() ||
      (g_rx_state != RX_IDLE))
  {
    return false;
  }

  SysEx_TxBegin(TREAD_SYSEX_EVT_TELEMETRY);
  SysEx_TxTelemetryBody(telemetry);
  SysEx_TxCommit(NULL, 0U);
  return g_tx_stage != TX_IDLE;
}

bool TreadSysEx_SendCapture(const TreadSysEx_Capture_t *capture)
{
  if (!tud_midi_mounted() || !TreadSysEx_TxIdle() ||
      (g_rx_state != RX_IDLE))
  {
    return false;
  }

  SysEx_TxBegin(TREAD_SYSEX_EVT_CAPTURE);
  SysEx_TxSeptets(capture->capture_id, 2U);
  SysEx_TxSeptets(capture->frame_seq, 5U);
  SysEx_TxTelemetryBody(&capture->at_capture);
  SysEx_TxCommit(NULL, 0U);
  return g_tx_stage != TX_IDLE;
}

bool TreadSysEx_SendMeasurement(const TreadSysEx_Measurement_t *measurement)
{
  if (!tud_midi_mounted() || !TreadSysEx_TxIdle() ||
      (g_rx_state != RX_IDLE))
  {
    return false;
  }

  SysEx_TxBegin(TREAD_SYSEX_EVT_MEASUREMENT);
  SysEx_TxSeptets(measurement->measurement_id, 2U);
  SysEx_TxSigned(measurement->depth_cmm, 5U);
  SysEx_TxByte((uint8_t)(measurement->status & 0x7FU));
  SysEx_TxByte((uint8_t)(measurement->cc16_value & 0x7FU));
  SysEx_TxTelemetryBody(&measurement->at_press);
  SysEx_TxCommit(NULL, 0U);
  return g_tx_stage != TX_IDLE;
}

void TreadSysEx_SetExtraCapabilities(uint16_t capabilities)
{
  g_extra_capabilities = capabilities;
}

void TreadSysEx_Init(void)
{
  g_rx_state = RX_IDLE;
  g_pending = PENDING_NONE;
  g_dispatch_deferred = false;
  SysEx_TxReset();
}

bool TreadSysEx_HandlePacket(const uint8_t packet[4])
{
  uint8_t code_index = packet[0] & 0x0FU;
  uint8_t byte_count;

  switch (code_index)
  {
    case MIDI_CIN_SYSEX_START_OR_CONTINUE:
    case MIDI_CIN_SYSEX_END_3:
      byte_count = 3U;
      break;

    case MIDI_CIN_SYSEX_END_2:
      byte_count = 2U;
      break;

    case MIDI_CIN_SYSEX_END_1:
      byte_count = 1U;
      break;

    default:
      return false;
  }

  for (uint8_t i = 0U; i < byte_count; i++)
  {
    SysEx_HandleByte(packet[1U + i]);
  }

  return true;
}

void TreadSysEx_Service(void)
{
  if (g_dispatch_deferred && !SysEx_TxBusy() &&
      (g_tx_window_sent >= g_tx_window_length))
  {
    SysEx_Dispatch();
  }

  SysEx_ServicePending();

  if ((g_tx_stage == TX_IDLE) && (g_tx_window_sent >= g_tx_window_length))
  {
    return;
  }

  if (!tud_midi_mounted())
  {
    /* Nothing is listening; drop the response rather than holding it
       until some unrelated later moment. */
    SysEx_TxReset();
    return;
  }

  /*
   * One window per call. TinyUSB takes only what fits its endpoint FIFO,
   * so a 4.7 KB DATA response spreads over many main-loop iterations
   * instead of stalling one - which is the same reason the flash driver
   * is a state machine.
   */
  if (g_tx_window_sent >= g_tx_window_length)
  {
    if (!SysEx_TxRefill())
    {
      SysEx_TxReset();
      return;
    }
  }

  if (g_tx_window_sent < g_tx_window_length)
  {
    uint32_t remaining = (uint32_t)(g_tx_window_length - g_tx_window_sent);
    uint32_t written =
        tud_midi_stream_write(0U, &g_tx_window[g_tx_window_sent], remaining);

    g_tx_window_sent += (uint8_t)written;
  }
}
