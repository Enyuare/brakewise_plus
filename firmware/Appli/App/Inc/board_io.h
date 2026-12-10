/**
  ******************************************************************************
  * @file    board_io.h
  * @brief   BrakeWise Plus board I/O: illumination LEDs, camera power and
  *          USB mux, buttons, status LED, fault inputs. Lasers held off.
  ******************************************************************************
  */

#ifndef BOARD_IO_H
#define BOARD_IO_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum
{
  BOARD_CAMERA_FRONT = 0,  /* CAM1, CAM_SEL low  -> TS3USB221 port 1 */
  BOARD_CAMERA_SIDE  = 1   /* CAM2, CAM_SEL high -> TS3USB221 port 2 */
} BoardCamera_t;

typedef enum
{
  BOARD_LED_PWM_1 = 0,     /* LED_PWM,   PB10, TIM2_CH3 */
  BOARD_LED_PWM_2 = 1      /* LED_PWM_2, PB11, TIM2_CH4 */
} BoardLed_t;

typedef enum
{
  STATUS_PATTERN_NO_USB = 0, /* slow blink: phone/computer not connected */
  STATUS_PATTERN_NO_CAMERA,  /* double blink: USB up, no camera streaming */
  STATUS_PATTERN_OK,         /* solid: USB up and camera streaming */
  STATUS_PATTERN_FAULT       /* fast blink: camera power fault */
} StatusPattern_t;

void BoardIO_Init(void);
void BoardIO_Service(void);

/* Illumination ------------------------------------------------------------*/
void BoardIO_SetLedPercent(BoardLed_t led, uint8_t percent);
uint8_t BoardIO_GetLedPercent(BoardLed_t led);
/* External LED (Q3): 0-100 %, 20 kHz PWM driven from the TIM2 interrupt. */
void BoardIO_SetExtLedPercent(uint8_t percent);
uint8_t BoardIO_GetExtLedPercent(void);
void BoardIO_SetExtLed(bool on);   /* 100 % / 0 % */
bool BoardIO_GetExtLed(void);      /* true when above 0 % */

/* Cameras -----------------------------------------------------------------*/
/* Fixed on camera 1 (front) since 3.4.0: the dual-lens head switches
   lenses over SC (camera_lens.h). The power/mux state machine in
   board_io.c stays, so a two-camera build can bring BoardIO_SelectCamera()
   back from git (fw 3.3.x). */
BoardCamera_t BoardIO_GetCamera(void);
/** Power-cycles the current camera (mux off, 5 V off 150 ms, on, settle,
    mux on) so the USB host sees a fresh attach. Ignored mid-sequence. */
void BoardIO_RestartCamera(void);
bool BoardIO_CameraSwitchInProgress(void);
bool BoardIO_CameraPowerFault(void);

/* Status LED --------------------------------------------------------------*/
void BoardIO_SetStatusPattern(StatusPattern_t pattern);
void BoardIO_FlashStatus(void);

#ifdef __cplusplus
}
#endif

#endif /* BOARD_IO_H */
