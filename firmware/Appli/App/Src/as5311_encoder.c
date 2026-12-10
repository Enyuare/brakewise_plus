/**
  ******************************************************************************
  * @file    as5311_encoder.c
  * @brief   Quadrature accumulation wrapper around TIM5 encoder mode for the
  *          AS5311 linear magnetic encoder (TREAD_A = PA0, TREAD_B = PA1).
  *          BrakeWise Plus port: TIM5 is 32-bit, so the delta is taken as a
  *          signed 32-bit difference instead of the old 16-bit fold.
  ******************************************************************************
  */

#include "as5311_encoder.h"
#include "tim.h"

/*
 * Values from -3 through +3 counts display as exactly zero.
 *
 * At the default 257.01 counts/mm, 3 counts is approximately 0.012 mm.
 * Left as a fixed count rather than derived from the scale factor: it is
 * a threshold on encoder noise, which is a property of the encoder rather
 * than of the mechanism's travel per millimeter.
 */
#define AS5311_ZERO_DEADBAND_COUNTS  3

/*
 * Settle time before the power-on baseline is captured.
 *
 * The probe is spring-returned to its rest position (full extension) with
 * nothing holding it, so it can still be mechanically oscillating back to
 * rest in the first moments after power-on. Init() is the auto-zero point
 * for this design (no manual zero step needed if the spring has already
 * settled there) -- capturing the baseline too early would latch onto a
 * mid-oscillation transient instead of true rest. Adjust if the mechanism's
 * actual settle time turns out to differ.
 */
#define AS5311_INIT_SETTLE_MS  100U

/*
 * This unit's calibration. Seeded from the compiled-in defaults and
 * replaced by AS5311_Encoder_SetCalibration() when a valid device record
 * is found in flash slot 0. Held as variables rather than used as macros
 * directly so that a field-calibrated unit measures with its own numbers,
 * while a unit with no stored record behaves exactly as this firmware did
 * before slot 0 existed.
 */
static float s_counts_per_mm = AS5311_COUNTS_PER_MM_DEFAULT;
static int32_t s_full_length_reference_counts =
    AS5311_FULL_LENGTH_REFERENCE_COUNTS_DEFAULT;

/* Continuously accumulated encoder position. */
static volatile int32_t s_accumulated_count = 0;

/* Count captured when the user manually zeroes the encoder. */
static volatile int32_t s_zero_count = 0;

/* Previous raw 32-bit TIM5 counter value. */
static uint32_t s_last_raw_count = 0;

static int32_t AS5311_Encoder_GetRelativeCounts(void)
{
  int32_t relative_count =
      s_accumulated_count - s_zero_count;

  if ((relative_count >= -AS5311_ZERO_DEADBAND_COUNTS) &&
      (relative_count <= AS5311_ZERO_DEADBAND_COUNTS))
  {
    return 0;
  }

  return relative_count;
}

void AS5311_Encoder_SetCalibration(float counts_per_mm,
                                    int32_t full_length_reference_counts)
{
  s_counts_per_mm = counts_per_mm;
  s_full_length_reference_counts = full_length_reference_counts;
}

int32_t AS5311_Encoder_GetPushedInCounts(void)
{
  int32_t pushed = s_full_length_reference_counts - AS5311_Encoder_GetCounts();

  /* Same deadband as GetCounts(), around rest instead of flush. */
  if ((pushed >= -AS5311_ZERO_DEADBAND_COUNTS) && (pushed <= AS5311_ZERO_DEADBAND_COUNTS))
  {
    return 0;
  }

  return pushed;
}

float AS5311_Encoder_GetPushedInMm(void)
{
  return (float)AS5311_Encoder_GetPushedInCounts() / s_counts_per_mm;
}

float AS5311_Encoder_GetCountsPerMm(void)
{
  return s_counts_per_mm;
}

int32_t AS5311_Encoder_GetFullLengthReferenceCounts(void)
{
  return s_full_length_reference_counts;
}

void AS5311_Encoder_Init(void)
{
  if (HAL_TIM_Encoder_Start(&htim5, TIM_CHANNEL_ALL) != HAL_OK)
  {
    Error_Handler();
  }

  /*
   * Let the spring-returned probe finish settling at rest before the
   * power-on baseline (this design's auto-zero point) is captured.
   */
  HAL_Delay(AS5311_INIT_SETTLE_MS);

  s_last_raw_count =
      (uint32_t)__HAL_TIM_GET_COUNTER(&htim5);

  s_accumulated_count = 0;

  /*
   * Assume power-on happens at rest (full extension) -- see the
   * AS5311_Encoder_Init() doc comment in the header for the caveat when
   * that assumption doesn't hold.
   */
  AS5311_Encoder_CalibrateToReference(s_full_length_reference_counts);
}

void AS5311_Encoder_Update(void)
{
  uint32_t raw_count =
      (uint32_t)__HAL_TIM_GET_COUNTER(&htim5);

  /*
   * Casting the difference to int32_t handles 32-bit timer wraparound in
   * either direction.
   */
  int32_t delta =
      (int32_t)(raw_count - s_last_raw_count);

  /*
   * Extension should produce a positive measurement.
   *
   * Change += to -= only if extension reads negative.
   */
  s_accumulated_count -= delta;

  s_last_raw_count = raw_count;
}

void AS5311_Encoder_Zero(void)
{
  /*
   * Manual zeroing only. This is called by your double-click logic.
   */
  s_zero_count = s_accumulated_count;
}

void AS5311_Encoder_CalibrateToReference(int32_t reference_counts)
{
  s_zero_count = s_accumulated_count - reference_counts;
}

int32_t AS5311_Encoder_GetCounts(void)
{
  return AS5311_Encoder_GetRelativeCounts();
}

float AS5311_Encoder_GetDistanceMm(void)
{
  int32_t relative_count =
      AS5311_Encoder_GetRelativeCounts();

  return (float)relative_count / s_counts_per_mm;
}