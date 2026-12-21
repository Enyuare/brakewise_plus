/**
  ******************************************************************************
  * @file    app_main.h
  * @brief   BrakeWise Plus application (camera bridge + Break Tread Tool
  *          protocol). Called from the USER CODE sections of Core/Src/main.c.
  ******************************************************************************
  */

#ifndef APP_MAIN_H
#define APP_MAIN_H

#include <stdbool.h>
#include <stdint.h>

#include "board_io.h"
#include "tread_sysex.h"

#ifdef __cplusplus
extern "C" {
#endif

void App_Init(void);
void App_Loop(void);
uint32_t App_FormatLoopTime(char *buf, uint32_t size);  /* UDP "DEBUG looptime" */

void App_SelectCamera(BoardCamera_t camera);
void App_SetTelemetryRateHz(uint8_t hz);
void App_GetTelemetry(TreadSysEx_Telemetry_t *telemetry);
uint16_t App_GetCaptureId(void);
uint32_t App_GetCaptureSeq(void);
/** True while a requested still is being taken (still or fallback). */
bool App_CaptureBusy(void);
/** Starts a full-resolution still (GET /still).
    @retval false if one is already in progress. */
bool App_RequestStill(void);
/** The last recorded depth measurement. @retval false if there has been none. */
bool App_GetLastMeasurement(TreadSysEx_Measurement_t *measurement);
/** The user's choice from the button menu (CC23, TREAD_MIDI_ACTION_*).
    @retval false if unknown, or a picture is already being taken. */
bool App_ButtonAction(uint8_t action);
/** Button presses that opened the app menu since boot. */
uint32_t App_GetButtonPressCount(void);

#ifdef __cplusplus
}
#endif

#endif /* APP_MAIN_H */
