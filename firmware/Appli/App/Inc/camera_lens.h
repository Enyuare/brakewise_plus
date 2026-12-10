/**
  ******************************************************************************
  * @file    camera_lens.h
  * @brief   Dual-lens camera head: lens select over the SC line, push-button
  *          switching, and a timestamped switch-event log.
  ******************************************************************************
  *
  *   CAM_SC        PC13  output  BTN1 pad J14 (1k + 100 nF), to the head's SC
  *   CAM_LENS_BTN  PC14  input   BTN2 pad J18 (1k + 100 nF), internal pull-up,
  *                               button shorts the pad to GND (pressed = low)
  *
  * The board's USB mux stays on camera 1 (CAM_SEL low, /OE low) and only
  * CAM1_PWR_EN is on; board_io.c owns those pins.
  */

#ifndef CAMERA_LENS_H
#define CAMERA_LENS_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* SC drive mode -------------------------------------------------------------
 * SC_MODE_BUTTON (default): SC is the head's own lens push-button wire,
 *                          active low with the head's own debounce (measured
 *                          2026-12-07 on the F007:A333 head: it switches when
 *                          SC goes high -> low and stays low; a plain level
 *                          toggle only switches on every other change). PC13
 *                          idles HIGH ("released"); camera_switch_lens()
 *                          gives an SC_PULSE_MS LOW ("pressed") pulse.
 *                          Since 3.5.0 BTN2 does not drive SC directly: a
 *                          press opens the app's action menu (app_main.c).
 * SC_MODE_LEVEL:           SC is a level select. Each switch toggles PC13;
 *                          low = lens A, high = lens B.
 * SC_MODE_PULSE:           SC is a rising-edge toggle input. Each switch
 *                          drives PC13 high for SC_PULSE_MS, then low.
 * In BUTTON and PULSE modes the firmware can't read the head's lens back, so
 * "active lens" is what it has counted since boot (lens A at power-on).
 * Pick one with -DSC_MODE=SC_MODE_LEVEL (etc.), or change the default below.
 */
#define SC_MODE_LEVEL   0
#define SC_MODE_PULSE   1
#define SC_MODE_BUTTON  2

#ifndef SC_MODE
#define SC_MODE  SC_MODE_BUTTON
#endif

#ifndef SC_PULSE_MS
#if SC_MODE == SC_MODE_BUTTON
#define SC_PULSE_MS           500U   /* button mode: minimum LOW ("press") time */
#else
#define SC_PULSE_MS            50U   /* pulse mode: PC13 high time */
#endif
#endif

#ifndef SC_SWITCH_LOCKOUT_MS
#define SC_SWITCH_LOCKOUT_MS  300U   /* no second switch within this time */
#endif

#ifndef SC_BUTTON_DEBOUNCE_MS
#define SC_BUTTON_DEBOUNCE_MS  25U   /* PC14 must read stable this long */
#endif

typedef enum
{
  CAMERA_LENS_A = 0,
  CAMERA_LENS_B = 1
} CameraLens_t;

typedef enum
{
  CAMLOG_BUTTON_PRESS = 0,  /* debounced press on PC14 */
  CAMLOG_SWITCH_REQUEST,    /* camera_switch_lens() from the app/USB path */
  CAMLOG_SWITCH_LOCKED_OUT, /* request ignored: within SC_SWITCH_LOCKOUT_MS */
  CAMLOG_SC_HIGH,           /* PC13 driven high */
  CAMLOG_SC_LOW,            /* PC13 driven low */
  CAMLOG_USB_DISCONNECT,    /* OTG_HS port disconnect (interrupt) */
  CAMLOG_USB_CONNECT,       /* device attached, enumeration starting */
  CAMLOG_USB_ENUMERATED,    /* enumerated, UVC class starting; arg = VID:PID */
  CAMLOG_USB_ERROR,         /* enumeration or class failure */
  CAMLOG_STREAM_START,      /* streaming negotiated, ISO pipe running */
  CAMLOG_FIRST_FRAME        /* first complete JPEG frame after (re)start */
} CamLogEvent_t;

/** Configures the boot state: lens A, SC low. Call after MX_GPIO_Init(). */
void CameraLens_Init(void);

/** Button, debounce, lockout and SC pulse timing. Non-blocking; call from
    the main loop (at least every few ms). */
void CameraLens_Service(void);

/** True once per debounced BTN2 press (PC14); clears the press. */
bool CameraLens_TakeButtonPress(void);

/**
  * @brief Switches to the other lens (A <-> B).
  * @retval false if ignored because of SC_SWITCH_LOCKOUT_MS.
  */
bool camera_switch_lens(void);

/**
  * @brief Selects @p lens; switches only if it is not already active.
  * @retval true if @p lens is (now being) active.
  */
bool camera_select_lens(CameraLens_t lens);

CameraLens_t camera_get_lens(void);

/** Milliseconds from the last switch to its first frame, or 0 if no frame
    has arrived since the last switch. */
uint32_t CameraLens_LastSwitchMs(void);

/** Records an event with the current HAL tick. Safe from interrupts. */
void CamLog_Event(CamLogEvent_t event, uint32_t arg);

/** Writes the log as plain text (oldest first) into @p out.
    @retval bytes written, excluding the terminator. */
size_t CamLog_Format(char *out, size_t size);

#ifdef __cplusplus
}
#endif

#endif /* CAMERA_LENS_H */
