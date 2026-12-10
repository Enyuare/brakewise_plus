/**
  ******************************************************************************
  * @file    device_record.c
  * @brief   Parse, validate and apply the flash slot 0 device record.
  ******************************************************************************
  */

#include "device_record.h"

#include "as5311_encoder.h"
#include "flash_store.h"

#include <string.h>

/* Field offsets within the 36-byte payload. */
#define REC_OFF_STRUCT_VERSION   0U
#define REC_OFF_HW_REVISION      2U
#define REC_OFF_COUNTS_PER_MM    4U
#define REC_OFF_FULL_LENGTH      8U
#define REC_OFF_UNIT_LABEL      12U
#define REC_OFF_RESERVED        28U

/*
 * The app encodes this same layout on its side, so the offsets are part of
 * the interface rather than an internal detail. Pin them here: a field
 * inserted or resized without moving everything after it would otherwise
 * be caught only by a unit measuring wrongly in the field.
 */
_Static_assert(REC_OFF_UNIT_LABEL + DEVICE_RECORD_LABEL_SIZE ==
                   REC_OFF_RESERVED,
               "unit_label must end where the reserved field begins");
_Static_assert(REC_OFF_RESERVED + 8U == DEVICE_RECORD_SIZE,
               "device record must be 36 bytes: 28 of fields + 8 reserved");
_Static_assert(sizeof(float) == 4U, "counts_per_mm is a 32-bit float");

static DeviceRecord_t g_record;
static bool g_from_flash = false;

static uint16_t DeviceRecord_ReadU16(const uint8_t *buffer, uint32_t offset)
{
  return (uint16_t)((uint16_t)buffer[offset] |
                    ((uint16_t)buffer[offset + 1U] << 8));
}

static uint32_t DeviceRecord_ReadU32(const uint8_t *buffer, uint32_t offset)
{
  return (uint32_t)buffer[offset] |
         ((uint32_t)buffer[offset + 1U] << 8) |
         ((uint32_t)buffer[offset + 2U] << 16) |
         ((uint32_t)buffer[offset + 3U] << 24);
}

static void DeviceRecord_WriteU16(uint8_t *buffer, uint32_t offset,
                                   uint16_t value)
{
  buffer[offset] = (uint8_t)(value & 0xFFU);
  buffer[offset + 1U] = (uint8_t)((value >> 8) & 0xFFU);
}

static void DeviceRecord_WriteU32(uint8_t *buffer, uint32_t offset,
                                   uint32_t value)
{
  buffer[offset] = (uint8_t)(value & 0xFFU);
  buffer[offset + 1U] = (uint8_t)((value >> 8) & 0xFFU);
  buffer[offset + 2U] = (uint8_t)((value >> 16) & 0xFFU);
  buffer[offset + 3U] = (uint8_t)((value >> 24) & 0xFFU);
}

/*
 * The f32 and i32 fields are moved through memcpy rather than a pointer
 * cast: the payload sits at an arbitrary offset in the flash store's
 * buffer, and a cast would be both an alignment and a strict-aliasing
 * violation. The compiler folds this into a word load on this target.
 */
static float DeviceRecord_ReadF32(const uint8_t *buffer, uint32_t offset)
{
  uint32_t bits = DeviceRecord_ReadU32(buffer, offset);
  float value;

  memcpy(&value, &bits, sizeof(value));

  return value;
}

static void DeviceRecord_WriteF32(uint8_t *buffer, uint32_t offset,
                                   float value)
{
  uint32_t bits;

  memcpy(&bits, &value, sizeof(bits));
  DeviceRecord_WriteU32(buffer, offset, bits);
}

/**
  * @brief True if @p value is a normal, finite number.
  *
  * A corrupt payload can decode to NaN or an infinity, and neither is
  * caught by an ordinary range comparison -- every comparison against NaN
  * is false, so a naive band check would *reject* NaN only by accident and
  * a differently-written one would let it through. Dividing by NaN would
  * make every measurement NaN, which reaches the wire as a garbage depth.
  */
static bool DeviceRecord_IsFinitePositive(float value)
{
  return (value > 0.0f) && (value < 1.0e9f);
}

bool DeviceRecord_Parse(const uint8_t *payload, uint16_t length,
                         DeviceRecord_t *record)
{
  if ((payload == NULL) || (record == NULL) || (length < DEVICE_RECORD_SIZE))
  {
    return false;
  }

  uint16_t struct_version =
      DeviceRecord_ReadU16(payload, REC_OFF_STRUCT_VERSION);

  if (struct_version != DEVICE_RECORD_STRUCT_VERSION)
  {
    return false;
  }

  record->struct_version = struct_version;
  record->hw_revision = DeviceRecord_ReadU16(payload, REC_OFF_HW_REVISION);
  record->counts_per_mm = DeviceRecord_ReadF32(payload, REC_OFF_COUNTS_PER_MM);
  record->full_length_reference_counts =
      (int32_t)DeviceRecord_ReadU32(payload, REC_OFF_FULL_LENGTH);

  memcpy(record->unit_label, &payload[REC_OFF_UNIT_LABEL],
         DEVICE_RECORD_LABEL_SIZE);
  record->unit_label[DEVICE_RECORD_LABEL_SIZE] = '\0';

  return true;
}

void DeviceRecord_Serialize(const DeviceRecord_t *record, uint8_t *payload)
{
  memset(payload, 0, DEVICE_RECORD_SIZE);

  DeviceRecord_WriteU16(payload, REC_OFF_STRUCT_VERSION,
                         record->struct_version);
  DeviceRecord_WriteU16(payload, REC_OFF_HW_REVISION, record->hw_revision);
  DeviceRecord_WriteF32(payload, REC_OFF_COUNTS_PER_MM, record->counts_per_mm);
  DeviceRecord_WriteU32(payload, REC_OFF_FULL_LENGTH,
                         (uint32_t)record->full_length_reference_counts);

  /* strncpy semantics without the warning: copy up to the field width and
     leave the rest of the already-zeroed field as NUL padding. */
  size_t label_length = strlen(record->unit_label);

  if (label_length > DEVICE_RECORD_LABEL_SIZE)
  {
    label_length = DEVICE_RECORD_LABEL_SIZE;
  }

  memcpy(&payload[REC_OFF_UNIT_LABEL], record->unit_label, label_length);
}

bool DeviceRecord_IsSane(const DeviceRecord_t *record)
{
  if (record == NULL)
  {
    return false;
  }

  if (!DeviceRecord_IsFinitePositive(record->counts_per_mm))
  {
    return false;
  }

  float scale_low =
      AS5311_COUNTS_PER_MM_DEFAULT * (1.0f - DEVICE_RECORD_SANITY_FRACTION);
  float scale_high =
      AS5311_COUNTS_PER_MM_DEFAULT * (1.0f + DEVICE_RECORD_SANITY_FRACTION);

  if ((record->counts_per_mm < scale_low) ||
      (record->counts_per_mm > scale_high))
  {
    return false;
  }

  int32_t reference_low =
      (int32_t)((float)AS5311_FULL_LENGTH_REFERENCE_COUNTS_DEFAULT *
                (1.0f - DEVICE_RECORD_SANITY_FRACTION));
  int32_t reference_high =
      (int32_t)((float)AS5311_FULL_LENGTH_REFERENCE_COUNTS_DEFAULT *
                (1.0f + DEVICE_RECORD_SANITY_FRACTION));

  if ((record->full_length_reference_counts < reference_low) ||
      (record->full_length_reference_counts > reference_high))
  {
    return false;
  }

  return true;
}

void DeviceRecord_Apply(void)
{
  /* The compiled-in defaults, which stay in force unless a stored record
     turns out to be both well-formed and plausible. */
  memset(&g_record, 0, sizeof(g_record));
  g_record.struct_version = DEVICE_RECORD_STRUCT_VERSION;
  g_record.hw_revision = 0U;
  g_record.counts_per_mm = AS5311_COUNTS_PER_MM_DEFAULT;
  g_record.full_length_reference_counts =
      AS5311_FULL_LENGTH_REFERENCE_COUNTS_DEFAULT;
  g_from_flash = false;

  uint16_t length = 0U;
  const uint8_t *payload = FlashStore_GetDeviceRecordCache(&length);

  if (length == 0U)
  {
    /* No storage, or nothing written yet. */
    return;
  }

  DeviceRecord_t stored;

  if (!DeviceRecord_Parse(payload, length, &stored))
  {
    return;
  }

  if (!DeviceRecord_IsSane(&stored))
  {
    return;
  }

  g_record = stored;
  g_from_flash = true;

  AS5311_Encoder_SetCalibration(stored.counts_per_mm,
                                 stored.full_length_reference_counts);
}

bool DeviceRecord_IsFromFlash(void)
{
  return g_from_flash;
}

const DeviceRecord_t *DeviceRecord_Get(void)
{
  return &g_record;
}
