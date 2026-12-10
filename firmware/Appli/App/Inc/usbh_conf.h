/**
  ******************************************************************************
  * @file    usbh_conf.h
  * @brief   ST USB Host Library configuration for the BrakeWise Plus camera
  *          port (USB_OTG_HS, internal HS PHY, PM5/PM6 via TS3USB221 mux).
  ******************************************************************************
  */

#ifndef USBH_CONF_H
#define USBH_CONF_H

#ifdef __cplusplus
extern "C" {
#endif

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "main.h"
#include "stm32h7rsxx.h"
#include "stm32h7rsxx_hal.h"

/*
 * UVC cameras have large configuration descriptors (every frame size of
 * every format) and many alternate settings on the streaming interface, so
 * these are far bigger than the ST example defaults.
 */
#define USBH_MAX_NUM_ENDPOINTS        2U
#define USBH_MAX_NUM_INTERFACES       32U
#define USBH_MAX_NUM_CONFIGURATION    1U
#define USBH_KEEP_CFG_DESCRIPTOR      1U
#define USBH_MAX_NUM_SUPPORTED_CLASS  1U
#define USBH_MAX_SIZE_CONFIGURATION   8192U
#define USBH_MAX_DATA_BUFFER          1024U
#define USBH_DEBUG_LEVEL              0U
#define USBH_USE_OS                   0U

#define HOST_HS 0
#define HOST_FS 1

#define USBH_malloc  malloc
#define USBH_free    free
#define USBH_memset  memset
#define USBH_memcpy  memcpy

#define USBH_UsrLog(...) do {} while (0)
#define USBH_ErrLog(...) do {} while (0)
#define USBH_DbgLog(...) do {} while (0)

#ifdef __cplusplus
}
#endif

#endif /* USBH_CONF_H */
