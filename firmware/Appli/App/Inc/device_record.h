/**
  ******************************************************************************
  * @file    device_record.h
  * @brief   The firmware-owned device record in flash slot 0: this unit's
  *          identity and its measured encoder calibration.
  ******************************************************************************
  *
  * Wire/storage layout, 36 bytes, little-endian:
  *
  *   u16   struct_version                       (= 1)
  *   u16   hw_revision                          (0 = unknown)
  *   f32   as5311_counts_per_mm
  *   i32   as5311_full_length_reference_counts
  *   char  unit_label[16]                       NUL-padded ASCII, "BTT-002"
  *   u8    reserved[8]                          (0)
  *
  * The two encoder values are per-unit physical properties. The compiled-in
  * defaults in as5311_encoder.h were measured on a single device, so every
  * other unit needs its own, written here by the calibration sequence in
  * the test app over SysEx.
  *
  * Applied by the firmware, not by the app: the counts-to-millimeters
  * conversion happens in AS5311_Encoder_GetDistanceMm() and the MIDI wire
  * protocol carries millimeters, so the app never sees raw counts and could
  * not apply a scale factor itself.
  *
  * Fallback is the whole point of the validation here. If slot 0 is absent,
  * fails CRC, carries an unknown struct_version, or holds a value outside a
  * sanity band, the firmware uses the compiled-in constants and reports
  * that it did so through the identify response. Silently measuring with a
  * garbage scale factor is the worst failure available here, so nothing in
  * this module accepts a value it cannot justify.
  */

#ifndef DEVICE_RECORD_H
#define DEVICE_RECORD_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define DEVICE_RECORD_SIZE            36U
#define DEVICE_RECORD_STRUCT_VERSION   1U
#define DEVICE_RECORD_LABEL_SIZE      16U

/*
 * Accepted band around each compiled-in default, as a fraction. A stored
 * value outside it is treated as corrupt rather than as a bold
 * calibration: the mechanism is the same design in every unit, so a real
 * per-unit difference is a fraction of a percent, and +/-10% is already
 * far wider than anything physical.
 */
#define DEVICE_RECORD_SANITY_FRACTION (0.10f)

typedef struct
{
  uint16_t struct_version;
  uint16_t hw_revision;
  float counts_per_mm;
  int32_t full_length_reference_counts;
  /* The stored field is 16 bytes and need not be NUL-terminated; this copy
     always is. */
  char unit_label[DEVICE_RECORD_LABEL_SIZE + 1U];
} DeviceRecord_t;

/**
  * @brief Parses a stored payload into @p record.
  *
  * Checks length and struct_version only. Range checking is
  * DeviceRecord_IsSane()'s job, kept separate so that a record which is
  * structurally fine but numerically implausible can be reported
  * differently from one that is malformed.
  *
  * @retval false if @p length is short or struct_version is unrecognized.
  */
bool DeviceRecord_Parse(const uint8_t *payload, uint16_t length,
                         DeviceRecord_t *record);

/**
  * @brief Serializes @p record into DEVICE_RECORD_SIZE bytes.
  */
void DeviceRecord_Serialize(const DeviceRecord_t *record, uint8_t *payload);

/**
  * @brief True if both encoder values lie within
  *        DEVICE_RECORD_SANITY_FRACTION of their compiled-in defaults.
  */
bool DeviceRecord_IsSane(const DeviceRecord_t *record);

/**
  * @brief Reads slot 0 and applies it, or leaves the compiled defaults in
  *        place.
  *
  * Call once after FlashStore_IsReady() and before AS5311_Encoder_Init(),
  * so that the boot-time anchor uses this unit's own full-length reference.
  */
void DeviceRecord_Apply(void);

/**
  * @brief True if the encoder constants in use came from flash.
  *
  * False means the compiled-in fallback is in use, whether because no
  * record was stored, the flash is absent, or a stored record was rejected.
  * Reported to the app as capability bit 3 of the identify response.
  */
bool DeviceRecord_IsFromFlash(void);

/**
  * @brief The record in use. When DeviceRecord_IsFromFlash() is false this
  *        holds the compiled-in defaults, hw_revision 0 and an empty label.
  */
const DeviceRecord_t *DeviceRecord_Get(void);

#ifdef __cplusplus
}
#endif

#endif /* DEVICE_RECORD_H */
