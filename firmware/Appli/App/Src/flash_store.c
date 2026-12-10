/**
  ******************************************************************************
  * @file    flash_store.c
  * @brief   CRC-checked, power-loss-safe record storage in the STM32H7S3's
  *          internal flash (BrakeWise Plus port of the W25Q128 version).
  ******************************************************************************
  *
  * Record header, 32 bytes, little-endian:
  *
  *   0x00  4   magic 'B','T','T','C'
  *   0x04  2   format_version (= 1)
  *   0x06  2   slot_id (0 or 1)
  *   0x08  4   seq, monotonic - higher wins
  *   0x0C  2   payload_len
  *   0x0E  2   reserved (0)
  *   0x10  4   payload_crc32
  *   0x14  12  reserved (0)
  *   0x20  N   payload
  *
  * There is no header checksum: header integrity is implied by the magic
  * plus a payload CRC that actually verifies. An erased sector reads as all
  * 0xFF, which fails the magic check, so an empty slot needs no marker.
  *
  * A/B commit. Each slot is a pair of sectors. A write goes to whichever
  * sector is not currently live, and the new record only takes over by
  * having the higher seq - which it only does once its header and payload
  * are both on the chip and its CRC checks out. A power loss anywhere in
  * the middle therefore leaves the previous record untouched and still
  * live; the half-written sector simply loses the comparison, or fails its
  * CRC, or never got its magic written at all.
  *
  * Everything is driven from FlashStore_Service() on top of nvm_flash.c,
  * which stands in for the old non-blocking W25Q driver. On this board the
  * records live in the top four 8 KB sectors of the MCU's internal flash:
  * the application executes from the external MX25L3233F, so programming
  * the internal flash never stalls instruction fetch.
  */

#include "flash_store.h"

#include "nvm_flash.h"

#include <string.h>

/*
 * Internal flash sectors 4-7 (0x08008000-0x0800FFFF). Sectors 0-3 hold the
 * Boot project, whose linker script is capped at 32 KB to keep them apart.
 */
#define FLASH_STORE_SLOT0_SECTOR_A  0x08008000U
#define FLASH_STORE_SLOT0_SECTOR_B  0x0800A000U
#define FLASH_STORE_SLOT1_SECTOR_A  0x0800C000U
#define FLASH_STORE_SLOT1_SECTOR_B  0x0800E000U

/* Header field offsets. */
#define HDR_OFF_MAGIC        0U
#define HDR_OFF_FORMAT       4U
#define HDR_OFF_SLOT_ID      6U
#define HDR_OFF_SEQ          8U
#define HDR_OFF_PAYLOAD_LEN 12U
#define HDR_OFF_RESERVED_1  14U
#define HDR_OFF_CRC32       16U
#define HDR_OFF_RESERVED_2  20U

/*
 * Slot 0's payload is small (the device record is 36 bytes) and is needed
 * synchronously the moment the boot scan finishes, so it is cached here
 * rather than re-read. Slot 1 can be up to 4 KB and is only ever wanted in
 * response to a GET, so it is left on the chip and read on demand.
 */
#define FLASH_STORE_SLOT0_CACHE_SIZE 64U

typedef enum
{
  JOB_NONE = 0,
  JOB_SCAN,   /* boot-time validation of all four sectors */
  JOB_READ,
  JOB_WRITE
} FlashStore_Job_t;

typedef enum
{
  STEP_IDLE = 0,
  STEP_READ_HEADER,
  STEP_READ_PAYLOAD,
  STEP_ERASE,
  STEP_WRITE_HEADER,
  STEP_WRITE_PAYLOAD
} FlashStore_Step_t;

typedef struct
{
  bool present;        /* a valid record with a non-zero payload */
  bool has_record;     /* a valid record, possibly zero-length */
  uint8_t live_sector; /* 0 = A, 1 = B */
  uint32_t seq;
  uint16_t length;
} FlashStore_SlotInfo_t;

static const uint32_t g_sector_address[FLASH_STORE_SLOT_COUNT][2] =
{
  {FLASH_STORE_SLOT0_SECTOR_A, FLASH_STORE_SLOT0_SECTOR_B},
  {FLASH_STORE_SLOT1_SECTOR_A, FLASH_STORE_SLOT1_SECTOR_B}
};

static FlashStore_SlotInfo_t g_slot[FLASH_STORE_SLOT_COUNT];

static FlashStore_Job_t g_job = JOB_NONE;
static FlashStore_Step_t g_step = STEP_IDLE;
static FlashStore_Result_t g_result = FLASH_STORE_RESULT_OK;
static bool g_ready = false;

/* Shared payload buffer - see the note in flash_store.h. */
static uint8_t g_buffer[FLASH_STORE_MAX_PAYLOAD];
static uint16_t g_buffer_length = 0U;

static uint8_t g_header[FLASH_STORE_HEADER_SIZE];

static uint8_t g_slot0_cache[FLASH_STORE_SLOT0_CACHE_SIZE];
static uint16_t g_slot0_cache_length = 0U;

/* Operation in progress. */
static uint8_t g_job_slot = 0U;
static uint8_t g_job_sector = 0U;
static uint16_t g_job_length = 0U;
static uint32_t g_job_crc = 0U;

/* Boot scan cursor. */
static uint8_t g_scan_slot = 0U;
static uint8_t g_scan_sector = 0U;

/*--------------------------------------------------------------------+
 * CRC-32
 *--------------------------------------------------------------------*/

/*
 * Bitwise rather than table-driven. A 256-entry table would cost 1 KB of
 * flash to save roughly 3 us per kilobyte of payload, on a path that runs
 * a handful of times per device lifetime - and the loop below is easier to
 * check against the spec than a generated table is.
 */
uint32_t FlashStore_Crc32Update(uint32_t crc, const uint8_t *data,
                                 size_t length)
{
  if (data == NULL)
  {
    return crc;
  }

  for (size_t i = 0U; i < length; i++)
  {
    crc ^= (uint32_t)data[i];

    for (uint8_t bit = 0U; bit < 8U; bit++)
    {
      uint32_t mask = (uint32_t)0U - (crc & 1U);
      crc = (crc >> 1) ^ (0xEDB88320U & mask);
    }
  }

  return crc;
}

uint32_t FlashStore_Crc32Finalize(uint32_t crc)
{
  return crc ^ 0xFFFFFFFFU;
}

uint32_t FlashStore_Crc32(const uint8_t *data, size_t length)
{
  return FlashStore_Crc32Finalize(
      FlashStore_Crc32Update(FLASH_STORE_CRC32_INIT, data, length));
}

/*--------------------------------------------------------------------+
 * Little-endian header accessors
 *--------------------------------------------------------------------*/

static uint16_t FlashStore_ReadU16(const uint8_t *buffer, uint32_t offset)
{
  return (uint16_t)((uint16_t)buffer[offset] |
                    ((uint16_t)buffer[offset + 1U] << 8));
}

static uint32_t FlashStore_ReadU32(const uint8_t *buffer, uint32_t offset)
{
  return (uint32_t)buffer[offset] |
         ((uint32_t)buffer[offset + 1U] << 8) |
         ((uint32_t)buffer[offset + 2U] << 16) |
         ((uint32_t)buffer[offset + 3U] << 24);
}

static void FlashStore_WriteU16(uint8_t *buffer, uint32_t offset,
                                 uint16_t value)
{
  buffer[offset] = (uint8_t)(value & 0xFFU);
  buffer[offset + 1U] = (uint8_t)((value >> 8) & 0xFFU);
}

static void FlashStore_WriteU32(uint8_t *buffer, uint32_t offset,
                                 uint32_t value)
{
  buffer[offset] = (uint8_t)(value & 0xFFU);
  buffer[offset + 1U] = (uint8_t)((value >> 8) & 0xFFU);
  buffer[offset + 2U] = (uint8_t)((value >> 16) & 0xFFU);
  buffer[offset + 3U] = (uint8_t)((value >> 24) & 0xFFU);
}

/**
  * @brief Checks a just-read header against everything knowable without
  *        the payload.
  */
static bool FlashStore_HeaderLooksValid(const uint8_t *header, uint8_t slot,
                                         uint16_t *length)
{
  if (FlashStore_ReadU32(header, HDR_OFF_MAGIC) != FLASH_STORE_MAGIC)
  {
    return false;
  }

  if (FlashStore_ReadU16(header, HDR_OFF_FORMAT) != FLASH_STORE_FORMAT_VERSION)
  {
    return false;
  }

  if (FlashStore_ReadU16(header, HDR_OFF_SLOT_ID) != (uint16_t)slot)
  {
    return false;
  }

  uint16_t payload_length = FlashStore_ReadU16(header, HDR_OFF_PAYLOAD_LEN);

  if (payload_length > FLASH_STORE_MAX_PAYLOAD)
  {
    return false;
  }

  *length = payload_length;

  return true;
}

/*--------------------------------------------------------------------+
 * Job control
 *--------------------------------------------------------------------*/

static void FlashStore_Finish(FlashStore_Result_t result)
{
  g_job = JOB_NONE;
  g_step = STEP_IDLE;
  g_result = result;
}

/**
  * @brief Starts reading one sector's 32-byte header.
  */
static bool FlashStore_StartHeaderRead(uint8_t slot, uint8_t sector)
{
  if (!NVM_Read(g_sector_address[slot][sector], g_header,
                  FLASH_STORE_HEADER_SIZE))
  {
    return false;
  }

  g_step = STEP_READ_HEADER;

  return true;
}

/**
  * @brief Records a freshly validated record as the slot's live one, if it
  *        beats whatever was found before it.
  *
  * Plain "higher seq wins". Sequence numbers are incremented a handful of
  * times per device lifetime, so the wraparound the spec mentions cannot
  * arise in practice; treating it with signed-difference arithmetic would
  * add a failure mode (an attacker-chosen or corrupted seq resurrecting an
  * older record) in exchange for handling a case that needs 4 billion
  * writes to reach.
  */
static void FlashStore_NoteCandidate(uint8_t slot, uint8_t sector,
                                      uint32_t seq, uint16_t length)
{
  if (g_slot[slot].has_record && (seq <= g_slot[slot].seq))
  {
    return;
  }

  g_slot[slot].has_record = true;
  g_slot[slot].present = (length > 0U);
  g_slot[slot].live_sector = sector;
  g_slot[slot].seq = seq;
  g_slot[slot].length = length;

  /* Cache slot 0's payload while it is in the buffer - see the note on
     FLASH_STORE_SLOT0_CACHE_SIZE. */
  if ((slot == FLASH_STORE_SLOT_DEVICE) &&
      (length <= FLASH_STORE_SLOT0_CACHE_SIZE))
  {
    memcpy(g_slot0_cache, g_buffer, length);
    g_slot0_cache_length = length;
  }
}

/**
  * @brief Advances the boot scan to the next sector, or finishes it.
  */
static void FlashStore_AdvanceScan(void)
{
  g_scan_sector++;

  if (g_scan_sector > 1U)
  {
    g_scan_sector = 0U;
    g_scan_slot++;
  }

  if (g_scan_slot >= FLASH_STORE_SLOT_COUNT)
  {
    g_ready = true;
    FlashStore_Finish(FLASH_STORE_RESULT_OK);
    return;
  }

  if (!FlashStore_StartHeaderRead(g_scan_slot, g_scan_sector))
  {
    g_ready = true;
    FlashStore_Finish(FLASH_STORE_RESULT_IO_ERROR);
  }
}

/**
  * @brief Handles a completed header read.
  */
static void FlashStore_OnHeaderRead(void)
{
  uint8_t slot = (g_job == JOB_SCAN) ? g_scan_slot : g_job_slot;
  uint8_t sector = (g_job == JOB_SCAN) ? g_scan_sector : g_job_sector;
  uint16_t length = 0U;

  if (!FlashStore_HeaderLooksValid(g_header, slot, &length))
  {
    if (g_job == JOB_SCAN)
    {
      /* Empty or unreadable sector - just move on. */
      FlashStore_AdvanceScan();
    }
    else
    {
      FlashStore_Finish(FLASH_STORE_RESULT_BAD_RECORD);
    }
    return;
  }

  g_job_length = length;
  g_job_crc = FlashStore_ReadU32(g_header, HDR_OFF_CRC32);

  if (length == 0U)
  {
    /*
     * A zero-length record is a deliberately erased slot. CRC-32 over no
     * bytes is 0, so validate that rather than skipping the check.
     */
    if (FlashStore_Crc32(NULL, 0U) != g_job_crc)
    {
      if (g_job == JOB_SCAN)
      {
        FlashStore_AdvanceScan();
      }
      else
      {
        FlashStore_Finish(FLASH_STORE_RESULT_BAD_RECORD);
      }
      return;
    }

    g_buffer_length = 0U;

    if (g_job == JOB_SCAN)
    {
      FlashStore_NoteCandidate(slot, sector,
                                FlashStore_ReadU32(g_header, HDR_OFF_SEQ), 0U);
      FlashStore_AdvanceScan();
    }
    else
    {
      FlashStore_Finish(FLASH_STORE_RESULT_OK);
    }
    return;
  }

  if (!NVM_Read(g_sector_address[slot][sector] + FLASH_STORE_HEADER_SIZE,
                  g_buffer, length))
  {
    FlashStore_Finish(FLASH_STORE_RESULT_IO_ERROR);
    return;
  }

  g_step = STEP_READ_PAYLOAD;
}

/**
  * @brief Handles a completed payload read - the point where a record is
  *        finally known to be good or not.
  */
static void FlashStore_OnPayloadRead(void)
{
  uint8_t slot = (g_job == JOB_SCAN) ? g_scan_slot : g_job_slot;
  uint8_t sector = (g_job == JOB_SCAN) ? g_scan_sector : g_job_sector;

  bool crc_ok = (FlashStore_Crc32(g_buffer, g_job_length) == g_job_crc);

  if (g_job == JOB_SCAN)
  {
    if (crc_ok)
    {
      FlashStore_NoteCandidate(slot, sector,
                                FlashStore_ReadU32(g_header, HDR_OFF_SEQ),
                                g_job_length);
    }

    FlashStore_AdvanceScan();
    return;
  }

  if (!crc_ok)
  {
    FlashStore_Finish(FLASH_STORE_RESULT_BAD_RECORD);
    return;
  }

  g_buffer_length = g_job_length;
  FlashStore_Finish(FLASH_STORE_RESULT_OK);
}

/**
  * @brief Builds the header for a pending write and programs it.
  */
static void FlashStore_StartHeaderWrite(void)
{
  uint32_t seq = g_slot[g_job_slot].has_record ? (g_slot[g_job_slot].seq + 1U)
                                               : 1U;

  memset(g_header, 0, sizeof(g_header));

  FlashStore_WriteU32(g_header, HDR_OFF_MAGIC, FLASH_STORE_MAGIC);
  FlashStore_WriteU16(g_header, HDR_OFF_FORMAT, FLASH_STORE_FORMAT_VERSION);
  FlashStore_WriteU16(g_header, HDR_OFF_SLOT_ID, (uint16_t)g_job_slot);
  FlashStore_WriteU32(g_header, HDR_OFF_SEQ, seq);
  FlashStore_WriteU16(g_header, HDR_OFF_PAYLOAD_LEN, g_job_length);
  FlashStore_WriteU32(g_header, HDR_OFF_CRC32,
                       FlashStore_Crc32(g_buffer, g_job_length));

  if (!NVM_Program(g_sector_address[g_job_slot][g_job_sector], g_header,
                     FLASH_STORE_HEADER_SIZE))
  {
    FlashStore_Finish(FLASH_STORE_RESULT_IO_ERROR);
    return;
  }

  g_step = STEP_WRITE_HEADER;
}

/**
  * @brief Commits a completed write into the cached slot state.
  */
static void FlashStore_CompleteWrite(void)
{
  g_slot[g_job_slot].has_record = true;
  g_slot[g_job_slot].present = (g_job_length > 0U);
  g_slot[g_job_slot].live_sector = g_job_sector;
  g_slot[g_job_slot].seq = FlashStore_ReadU32(g_header, HDR_OFF_SEQ);
  g_slot[g_job_slot].length = g_job_length;

  if ((g_job_slot == FLASH_STORE_SLOT_DEVICE) &&
      (g_job_length <= FLASH_STORE_SLOT0_CACHE_SIZE))
  {
    memcpy(g_slot0_cache, g_buffer, g_job_length);
    g_slot0_cache_length = g_job_length;
  }

  g_buffer_length = g_job_length;
  FlashStore_Finish(FLASH_STORE_RESULT_OK);
}

/*--------------------------------------------------------------------+
 * Public interface
 *--------------------------------------------------------------------*/

void FlashStore_Init(void)
{
  memset(g_slot, 0, sizeof(g_slot));
  g_buffer_length = 0U;
  g_slot0_cache_length = 0U;
  g_result = FLASH_STORE_RESULT_OK;
  g_ready = false;
  g_scan_slot = 0U;
  g_scan_sector = 0U;

  if (!NVM_IsUsable())
  {
    /* No chip: both slots stay empty and everything below degrades to
       "nothing stored", which is the compiled-constants path. */
    g_ready = true;
    FlashStore_Finish(FLASH_STORE_RESULT_NO_STORAGE);
    return;
  }

  g_job = JOB_SCAN;

  if (!FlashStore_StartHeaderRead(g_scan_slot, g_scan_sector))
  {
    g_ready = true;
    FlashStore_Finish(FLASH_STORE_RESULT_IO_ERROR);
  }
}

void FlashStore_Service(void)
{
  if (g_job == JOB_NONE)
  {
    return;
  }

  /* Every step here waits on an NVM operation. */
  if (!NVM_IsIdle())
  {
    return;
  }

  if (NVM_GetResult() != NVM_RESULT_OK)
  {
    if (g_job == JOB_SCAN)
    {
      g_ready = true;
    }
    FlashStore_Finish(FLASH_STORE_RESULT_IO_ERROR);
    return;
  }

  switch (g_step)
  {
    case STEP_READ_HEADER:
      FlashStore_OnHeaderRead();
      break;

    case STEP_READ_PAYLOAD:
      FlashStore_OnPayloadRead();
      break;

    case STEP_ERASE:
      FlashStore_StartHeaderWrite();
      break;

    case STEP_WRITE_HEADER:
      if (g_job_length == 0U)
      {
        FlashStore_CompleteWrite();
        break;
      }

      if (!NVM_Program(g_sector_address[g_job_slot][g_job_sector] +
                            FLASH_STORE_HEADER_SIZE,
                        g_buffer, g_job_length))
      {
        FlashStore_Finish(FLASH_STORE_RESULT_IO_ERROR);
        break;
      }

      g_step = STEP_WRITE_PAYLOAD;
      break;

    case STEP_WRITE_PAYLOAD:
      FlashStore_CompleteWrite();
      break;

    case STEP_IDLE:
    default:
      break;
  }
}

bool FlashStore_IsReady(void)
{
  return g_ready;
}

bool FlashStore_IsIdle(void)
{
  return g_job == JOB_NONE;
}

FlashStore_Result_t FlashStore_GetResult(void)
{
  return (g_job == JOB_NONE) ? g_result : FLASH_STORE_RESULT_BUSY;
}

bool FlashStore_IsSlotPresent(uint8_t slot)
{
  return (slot < FLASH_STORE_SLOT_COUNT) && g_slot[slot].present;
}

uint16_t FlashStore_GetSlotLength(uint8_t slot)
{
  return (slot < FLASH_STORE_SLOT_COUNT) ? g_slot[slot].length : 0U;
}

uint32_t FlashStore_GetSlotSeq(uint8_t slot)
{
  return (slot < FLASH_STORE_SLOT_COUNT) ? g_slot[slot].seq : 0U;
}

uint8_t *FlashStore_GetBuffer(void)
{
  return g_buffer;
}

uint16_t FlashStore_GetBufferLength(void)
{
  return g_buffer_length;
}

const uint8_t *FlashStore_GetDeviceRecordCache(uint16_t *length)
{
  *length = g_slot0_cache_length;
  return g_slot0_cache;
}

bool FlashStore_BeginRead(uint8_t slot)
{
  if (slot >= FLASH_STORE_SLOT_COUNT)
  {
    g_result = FLASH_STORE_RESULT_BAD_REQUEST;
    return false;
  }

  if (!g_ready || (g_job != JOB_NONE))
  {
    g_result = FLASH_STORE_RESULT_BUSY;
    return false;
  }

  if (!NVM_IsUsable())
  {
    g_result = FLASH_STORE_RESULT_NO_STORAGE;
    return false;
  }

  if (!g_slot[slot].has_record)
  {
    g_buffer_length = 0U;
    g_result = FLASH_STORE_RESULT_EMPTY;
    return false;
  }

  g_job = JOB_READ;
  g_job_slot = slot;
  g_job_sector = g_slot[slot].live_sector;
  g_result = FLASH_STORE_RESULT_BUSY;

  if (!FlashStore_StartHeaderRead(slot, g_job_sector))
  {
    FlashStore_Finish(FLASH_STORE_RESULT_IO_ERROR);
    return false;
  }

  return true;
}

bool FlashStore_BeginWrite(uint8_t slot, uint16_t length)
{
  if ((slot >= FLASH_STORE_SLOT_COUNT) || (length > FLASH_STORE_MAX_PAYLOAD))
  {
    g_result = FLASH_STORE_RESULT_BAD_REQUEST;
    return false;
  }

  if (!g_ready || (g_job != JOB_NONE))
  {
    g_result = FLASH_STORE_RESULT_BUSY;
    return false;
  }

  if (!NVM_IsUsable())
  {
    g_result = FLASH_STORE_RESULT_NO_STORAGE;
    return false;
  }

  g_job = JOB_WRITE;
  g_job_slot = slot;
  g_job_length = length;
  g_result = FLASH_STORE_RESULT_BUSY;

  /*
   * The inactive sector of the pair. With no valid record at all, either
   * is free; A is the arbitrary choice.
   */
  g_job_sector = (g_slot[slot].has_record && (g_slot[slot].live_sector == 0U))
                     ? 1U
                     : 0U;

  if (!NVM_EraseSector(g_sector_address[slot][g_job_sector]))
  {
    FlashStore_Finish(FLASH_STORE_RESULT_IO_ERROR);
    return false;
  }

  g_step = STEP_ERASE;

  return true;
}
