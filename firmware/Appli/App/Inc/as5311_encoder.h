/**
  ******************************************************************************
  * @file    as5311_encoder.h
  * @brief   Quadrature accumulation wrapper around TIM5 encoder mode for the
  *          AS5311 linear magnetic encoder.
  ******************************************************************************
  */

#ifndef AS5311_ENCODER_H
#define AS5311_ENCODER_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/*
 * BrakeWise Plus V3 probe, measured 2026-12-07 on the first V3 board:
 * pin length 13.31 mm (rest = fully out, flush = fully in). Rest read
 * 6360 counts and flush 5842-5848 (two flush pushes, mean ~5845) on the
 * old Break Tread Tool scale, so the full 13.31 mm travel is 515 counts:
 *
 *   515 / 13.31 = 38.69 counts/mm  (about 0.026 mm per count)
 *
 * Two-point (rest/flush) measurement only; refine with a multi-depth sweep
 * using gauge blocks. The previous value, 257.01 counts/mm, was the
 * original Break Tread Tool mechanism (24.75 mm pin) calibrated 2026-08-05
 * across 48 presses -- see README.md's Calibration section.
 *
 * This is the compiled-in *default*. It is a per-unit physical property,
 * measured on one device, so a unit that has been calibrated in the field
 * carries its own value in flash slot 0 and that value is applied at boot
 * instead -- see device_record.h. This constant is what the firmware falls
 * back to when no valid record is stored, which is also exactly how the
 * firmware behaved before slot 0 existed.
 */
#define AS5311_COUNTS_PER_MM_DEFAULT (38.69f)

/*
 * Counts from flush (0.00 mm) to rest (full extension): 515 counts =
 * 13.31 mm pin length on the V3 probe (measured 2026-12-07, see above).
 * The old Break Tread Tool value was 6360 (24.75 mm pin, master average of
 * 84 full-length readings taken 2026-08-05). A raw count value, independent
 * of the scale factor -- its mm label moves if that is ever
 * recalibrated, but this reference itself doesn't need to change.
 * The probe is spring-returned to this position at rest, so it doubles
 * as: (a) the boot-time anchor AS5311_Encoder_Init() assumes, since
 * power-on almost always happens at rest, and (b) the target
 * main.c's auto-recalibration corrects back to. A fixed constant, not
 * something recomputed at runtime, so repeated corrections can't
 * accumulate drift in either direction.
 *
 * As with the scale factor above, this is the compiled-in default; a
 * calibrated unit's own value comes from flash slot 0.
 */
#define AS5311_FULL_LENGTH_REFERENCE_COUNTS_DEFAULT (515L)

/**
  * @brief Replaces the compiled-in defaults with this unit's own measured
  *        calibration.
  *
  * Call before AS5311_Encoder_Init(), so that the boot-time anchor uses
  * this unit's full-length reference rather than the default one. Safe to
  * call later as well -- the scale factor takes effect on the next
  * reading, and a changed reference is picked up by main.c's
  * auto-recalibration the next time the probe rests at full length.
  *
  * @param counts_per_mm                   this unit's scale factor.
  * @param full_length_reference_counts    this unit's rest position.
  */
void AS5311_Encoder_SetCalibration(float counts_per_mm,
                                    int32_t full_length_reference_counts);

/**
  * @brief The scale factor currently in use -- the stored one if this unit
  *        has a valid device record, otherwise AS5311_COUNTS_PER_MM_DEFAULT.
  */
float AS5311_Encoder_GetCountsPerMm(void);

/**
  * @brief The full-length rest position currently in use.
  */
int32_t AS5311_Encoder_GetFullLengthReferenceCounts(void);

/**
  * @brief Starts TIM5 in encoder mode and initializes position tracking.
  *
  * Anchors the boot-time baseline to the full-length reference currently
  * in use (see AS5311_Encoder_SetCalibration()) rather than to zero, on
  * the assumption that power-on happens with the probe at its
  * spring-returned rest position (full extension) -- so the device reads
  * correctly immediately, without waiting for the idle
  * auto-recalibration's first correction. If power-on happens away from
  * full length (e.g. probe held retracted, or stuck before fully
  * extending), this assumption is wrong until the next zero or successful
  * auto-recalibration.
  *
  * @note  Call after MX_TIM5_Init().
  */
void AS5311_Encoder_Init(void);

/**
  * @brief Reads TIM5 and accumulates encoder motion.
  * @note  Call continuously from the main loop.
  */
void AS5311_Encoder_Update(void);

/**
  * @brief Makes the current encoder position the new zero position.
  */
void AS5311_Encoder_Zero(void);

/**
  * @brief Recalibrates so the current encoder position reports as
  *        reference_counts, rather than as zero.
  *
  * Used to correct drift against a known-good checkpoint (e.g. the
  * spring-returned full-length rest position) without disturbing the
  * relationship between that checkpoint and every other position, since
  * this only shifts the shared zero offset -- it does not change the
  * scale factor. Call with a fixed value (the full-length reference
  * currently in force), not one that changes over time, or repeated calls
  * could let the reference drift.
  *
  * @param reference_counts What the current position should read as.
  */
void AS5311_Encoder_CalibrateToReference(int32_t reference_counts);

/**
  * @brief Returns the position relative to the current zero.
  * @retval Relative position in encoder counts.
  */
int32_t AS5311_Encoder_GetCounts(void);

/**
  * @brief Returns the position relative to the current zero.
  * @retval Relative position in millimeters.
  */
float AS5311_Encoder_GetDistanceMm(void);

/**
  * @brief How far the pin is pushed in from rest, in counts: 0 at rest
  *        (full extension), the full-length reference (515) when flush.
  *        This is the reading the device reports (telemetry, web page)
  *        since fw 3.4.4; GetCounts()/GetDistanceMm() stay extension-based
  *        for the auto-recalibration.
  */
int32_t AS5311_Encoder_GetPushedInCounts(void);

/** As AS5311_Encoder_GetPushedInCounts(), in millimeters (0.00 at rest,
    13.31 when flush). */
float AS5311_Encoder_GetPushedInMm(void);

#ifdef __cplusplus
}
#endif

#endif /* AS5311_ENCODER_H */