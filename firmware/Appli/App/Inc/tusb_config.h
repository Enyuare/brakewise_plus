/**
  ******************************************************************************
  * @file    tusb_config.h
  * @brief   TinyUSB configuration for the BrakeWise Plus.
  ******************************************************************************
  *
  * TinyUSB owns only USB_OTG_FS (rhport 0, PM11/PM12) as a device: a
  * composite of a CDC-NCM network adapter (camera video over HTTP) and the
  * class-compliant USB MIDI interface of the Break Tread Tool protocol.
  *
  * USB_OTG_HS (the camera side) is NOT TinyUSB's: the ST USB Host Library
  * drives it through the HAL HCD driver (see uvc_host.c / usbh_conf.c).
  */

#ifndef TUSB_CONFIG_H_
#define TUSB_CONFIG_H_

#ifdef __cplusplus
extern "C" {
#endif

#define CFG_TUSB_MCU               OPT_MCU_STM32H7RS
#define CFG_TUSB_OS                OPT_OS_NONE
#define CFG_TUSB_DEBUG             0

#define BOARD_TUD_RHPORT           0
#define CFG_TUSB_RHPORT0_MODE      (OPT_MODE_DEVICE | OPT_MODE_FULL_SPEED)

#define CFG_TUD_ENABLED            1
#define CFG_TUH_ENABLED            0
#define CFG_TUD_MAX_SPEED          OPT_MODE_FULL_SPEED

#define CFG_TUSB_MEM_SECTION
#define CFG_TUSB_MEM_ALIGN         __attribute__((aligned(4)))

#define CFG_TUD_ENDPOINT0_SIZE     64

/* Classes */
#define CFG_TUD_CDC                0
#define CFG_TUD_MSC                0
#define CFG_TUD_HID                0
#define CFG_TUD_VENDOR             0
#define CFG_TUD_MIDI               1
#define CFG_TUD_ECM_RNDIS          0
#define CFG_TUD_NCM                1

/* MIDI: same buffer sizes as the Break Tread Tool firmware. */
#define CFG_TUD_MIDI_RX_BUFSIZE    256
#define CFG_TUD_MIDI_TX_BUFSIZE    256

/* NCM: 3 IN NTBs so lwIP can queue segments while one is on the bus
   (1 made LinkOutput spin in tud_task for up to 125 ms per send while
   streaming); 2 OUT so the host can send while one is being parsed. */
/* fw 3.6.4 (2026-12-14): IN NTB 2048 -> 8192 so one USB transfer carries
   up to 5 full datagrams (NCM batching) instead of 1. */
#define CFG_TUD_NCM_IN_NTB_MAX_SIZE   8192
#define CFG_TUD_NCM_OUT_NTB_MAX_SIZE  2048
#define CFG_TUD_NCM_IN_NTB_N          2   /* 3.6.4: was 3 (x2048); 2 x 8192 fits RAM */
#define CFG_TUD_NCM_OUT_NTB_N         2

#ifdef __cplusplus
}
#endif

#endif /* TUSB_CONFIG_H_ */
