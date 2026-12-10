/**
  ******************************************************************************
  * @file    flash_store.h
  * @brief   CRC-checked, power-loss-safe record storage in the on-board
  *          internal flash (sectors 4-7).
  ******************************************************************************
  *
  * Two logical slots, each an A/B pair of 4 KB sectors at the top of the
  * chip so that any future use of the flash as a filesystem from address 0
  * cannot collide with them:
  *
  *   Slot 0  device record       0x08008000 / 0x0800A000
  *   Slot 1  app calibration     0x0800C000 / 0x0800E000
  *
  * Slot 0 holds the per-unit encoder constants; the firmware parses it and
  * measures with it (see device_record.h). Slot 1 is an opaque byte array
  * the app owns - the firmware stores and returns it and never looks
  * inside. Both are read and written through this same slot-agnostic
  * interface.
  *
  * Everything here is non-blocking: operations are started by
  * FlashStore_BeginRead()/FlashStore_BeginWrite() and advanced by
  * FlashStore_Service() from the main loop, on top of the equally
  * non-blocking NVM driver (nvm_flash.c).
  */

#ifndef FLASH_STORE_H
#define FLASH_STORE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define FLASH_STORE_SLOT_DEVICE   0U  /* firmware-owned encoder constants */
#define FLASH_STORE_SLOT_APP      1U  /* opaque app calibration blob */
#define FLASH_STORE_SLOT_COUNT    2U

/* 4 KB sector minus the 32-byte record header. */
#define FLASH_STORE_HEADER_SIZE      32U
#define FLASH_STORE_MAX_PAYLOAD    4064U

/* 'B','T','T','C' little-endian. An erased sector reads as all 0xFF, which
   fails this check - that is the "empty slot" signal, so an empty slot
   needs no special marker. */
#define FLASH_STORE_MAGIC        0x43545442U
#define FLASH_STORE_FORMAT_VERSION    1U

typedef enum
{
  FLASH_STORE_RESULT_OK = 0,
  FLASH_STORE_RESULT_BUSY,
  FLASH_STORE_RESULT_NO_STORAGE,   /* the flash chip did not answer at boot */
  FLASH_STORE_RESULT_BAD_REQUEST,  /* bad slot or oversized payload */
  FLASH_STORE_RESULT_EMPTY,        /* read of a slot holding no valid record */
  FLASH_STORE_RESULT_BAD_RECORD,   /* magic/version/CRC check failed */
  FLASH_STORE_RESULT_IO_ERROR      /* the underlying flash operation failed */
} FlashStore_Result_t;

/*--------------------------------------------------------------------+
 * CRC-32
 *--------------------------------------------------------------------+
 *
 * IEEE 802.3: reflected, polynomial 0xEDB88320, init 0xFFFFFFFF, final XOR
 * 0xFFFFFFFF. This is what java.util.zip.CRC32 computes, so the firmware
 * and the app agree on every record and on every PUT/GET payload.
 *
 * Deliberately software, not the STM32F4's hardware CRC peripheral: that
 * unit implements the non-reflected MPEG-2 variant (0x04C11DB7, no final
 * XOR) and would silently disagree with the app. The hardware unit being
 * right there makes this an easy trap.
 *
 * Exposed incrementally so a SysEx PUT can accumulate the CRC as bytes are
 * unpacked, rather than buffering first and checksumming afterwards.
 */
#define FLASH_STORE_CRC32_INIT 0xFFFFFFFFU

/**
  * @brief Folds @p length bytes into a running CRC.
  * @param crc FLASH_STORE_CRC32_INIT to start, or the previous return value.
  */
uint32_t FlashStore_Crc32Update(uint32_t crc, const uint8_t *data,
                                 size_t length);

/**
  * @brief Applies the final XOR to a running CRC.
  */
uint32_t FlashStore_Crc32Finalize(uint32_t crc);

/**
  * @brief One-shot CRC over a whole buffer.
  */
uint32_t FlashStore_Crc32(const uint8_t *data, size_t length);

/*--------------------------------------------------------------------+
 * Lifecycle
 *--------------------------------------------------------------------*/

/**
  * @brief Starts the boot-time scan of both slots.
  *
  * The scan reads and fully CRC-validates all four sectors, so that the
  * live record of each slot - and whether there is one at all - is known
  * before anything asks. It runs through FlashStore_Service() like any
  * other operation; FlashStore_IsReady() reports when it has finished.
  *
  * Safe to call when no flash is present: the scan completes immediately
  * with both slots marked empty.
  *
  * @note Call after NVM_Init().
  */
void FlashStore_Init(void);

/**
  * @brief Advances whatever operation is in flight. Call every main-loop
  *        iteration, after NVM_Service().
  */
void FlashStore_Service(void);

/**
  * @brief True once the boot-time scan has finished, whether or not it
  *        found anything.
  */
bool FlashStore_IsReady(void);

/**
  * @brief True when no operation is in flight and a new one can start.
  */
bool FlashStore_IsIdle(void);

/**
  * @brief Outcome of the last completed operation.
  */
FlashStore_Result_t FlashStore_GetResult(void);

/*--------------------------------------------------------------------+
 * Slot state (valid once FlashStore_IsReady())
 *--------------------------------------------------------------------*/

/**
  * @brief True if @p slot holds a valid, CRC-checked, non-empty record.
  *
  * A zero-length record counts as absent: a PUT with payload_len 0 is how
  * the app erases a slot, and the result should read back as "nothing
  * there" rather than as a present-but-empty blob.
  */
bool FlashStore_IsSlotPresent(uint8_t slot);

/**
  * @brief Payload length of @p slot's live record, or 0 if there is none.
  */
uint16_t FlashStore_GetSlotLength(uint8_t slot);

/**
  * @brief Sequence number of @p slot's live record, or 0 if there is none.
  */
uint32_t FlashStore_GetSlotSeq(uint8_t slot);

/*--------------------------------------------------------------------+
 * Transfer buffer
 *--------------------------------------------------------------------+
 *
 * One buffer is shared by reads and writes, since only one operation runs
 * at a time. A SysEx PUT unpacks straight into it and a GET transmits
 * straight out of it, so a 4 KB payload is never held twice.
 */

/**
  * @brief The shared payload buffer, FLASH_STORE_MAX_PAYLOAD bytes.
  *
  * After a successful FlashStore_BeginRead() it holds the record's payload;
  * before FlashStore_BeginWrite() the caller fills it with what to store.
  * Its contents are undefined while an operation is in flight.
  */
uint8_t *FlashStore_GetBuffer(void);

/**
  * @brief Length of the payload left in the buffer by the last successful
  *        read.
  */
uint16_t FlashStore_GetBufferLength(void);

/**
  * @brief Slot 0's payload, cached from the boot scan.
  *
  * Slot 0 is small and is needed synchronously the moment the scan
  * finishes - before the first measurement goes out - so it is kept in RAM
  * rather than re-read. Valid once FlashStore_IsReady(); @p length is 0
  * when no valid device record was found.
  */
const uint8_t *FlashStore_GetDeviceRecordCache(uint16_t *length);

/*--------------------------------------------------------------------+
 * Operations
 *--------------------------------------------------------------------*/

/**
  * @brief Starts reading @p slot's live record into the shared buffer.
  *
  * @retval false if the slot number is bad, no record is present, the flash
  *         is absent, or another operation is in flight.
  */
bool FlashStore_BeginRead(uint8_t slot);

/**
  * @brief Starts writing @p length bytes from the shared buffer to @p slot.
  *
  * Writes to whichever sector of the pair is not currently live, so a power
  * loss part-way through always leaves the previous record intact: the new
  * record only becomes live by virtue of its higher sequence number, which
  * is only true once its header and payload are both fully written and its
  * CRC checks out.
  *
  * A @p length of 0 writes a valid zero-length record, which is how a slot
  * is erased - FlashStore_IsSlotPresent() reports false afterwards.
  *
  * @retval false if the slot number is bad, the payload is too long, the
  *         flash is absent, or another operation is in flight.
  */
bool FlashStore_BeginWrite(uint8_t slot, uint16_t length);

#ifdef __cplusplus
}
#endif

#endif /* FLASH_STORE_H */
