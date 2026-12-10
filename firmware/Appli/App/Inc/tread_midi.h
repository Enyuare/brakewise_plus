/**
  ******************************************************************************
  * @file    tread_midi.h
  * @brief   Break Tread Tool MIDI protocol, BrakeWise Plus edition.
  ******************************************************************************
  *
  * Tool -> app (Control Change, channel 1):
  *   CC16 0-100   Depth measurement, in 0.25 mm (rounded to nearest),
  *                right after SysEx 0x62, which has it in 0.01 mm.
  *   CC16 = 127   Depth measurement outside 0.00-25.00 mm (invalid).
  *   CC16 = 121   Button pressed (3.5.0): show the action menu (switch
  *                camera / take a picture / record tread depth) and answer
  *                with CC23. Depth, IMU and lens are sampled at the press.
  *   CC16 = 120   full-resolution still ready (requested with GET /still).
  *                The frame is /capture.jpg on the USB network and a SysEx
  *                0x61 event carries its metadata.
  *   (CC16 115/116 are not sent: the lasers are not used in this version.)
  *
  * App -> tool:
  *   CC17 0-100   LED_PWM brightness, percent          (unchanged)
  *   CC18 any     lasers off - accepted, no-op         (unchanged, lasers unused)
  *   CC19 0-100   LED_PWM_2 brightness, percent        (new)
  *   CC20 0-127   EXT_LED: 0 = off, 1-100 = percent, 101-127 = full (new)
  *   CC21 0/1     lens of the dual-lens head on CAM1: 0 = lens A, 1 = lens B
  *                (3.4.0; was 0 = front CAM1, 1 = side CAM2)
  *   CC22 0-50    telemetry rate in Hz, 0 = off (default 20) (new)
  *   CC23 1-3     button menu choice (3.5.0): 1 = switch camera lens,
  *                2 = take a picture (as GET /still), 3 = record the tread
  *                depth (from the press, if within 60 s)
  *
  * System Exclusive (F0 7D 42 ...) is handed to tread_sysex.c.
  */

#ifndef TREAD_MIDI_H
#define TREAD_MIDI_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define TREAD_MIDI_CC_TOOL_EVENT     16U
#define TREAD_MIDI_CC_LED1           17U
#define TREAD_MIDI_CC_LASERS_OFF     18U
#define TREAD_MIDI_CC_LED2           19U
#define TREAD_MIDI_CC_EXT_LED        20U
#define TREAD_MIDI_CC_CAMERA         21U
#define TREAD_MIDI_CC_TELEMETRY_HZ   22U
#define TREAD_MIDI_CC_BUTTON_ACTION  23U

#define TREAD_MIDI_ACTION_SWITCH_LENS   1U
#define TREAD_MIDI_ACTION_TAKE_PICTURE  2U
#define TREAD_MIDI_ACTION_RECORD_DEPTH  3U

#define TREAD_MIDI_VALUE_MEASUREMENT_MAX 100U
#define TREAD_MIDI_VALUE_CAPTURE_IMAGE   120U
#define TREAD_MIDI_VALUE_BUTTON_MENU     121U
#define TREAD_MIDI_VALUE_INVALID         127U

void TreadMidi_Init(void);
/** Receives app messages and flushes queued tool events. Main loop only. */
void TreadMidi_Service(void);

/** Queues one CC16 tool event (0-100, 120 or 127); it goes out in order,
    as soon as no SysEx is in flight. */
void TreadMidi_QueueToolEvent(uint8_t value);

#ifdef __cplusplus
}
#endif

#endif /* TREAD_MIDI_H */
