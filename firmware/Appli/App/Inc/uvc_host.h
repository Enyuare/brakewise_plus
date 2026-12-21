/**
  ******************************************************************************
  * @file    uvc_host.h
  * @brief   Minimal USB Video Class (UVC) host for the camera port
  *          (USB_OTG_HS), built on the ST USB Host Library.
  ******************************************************************************
  *
  * Scope: one camera at a time (the TS3USB221 mux picks front or side),
  * MJPEG only, isochronous streaming endpoint with one transaction per
  * microframe (wMaxPacketSize <= 1024). Complete JPEG frames go to
  * frame_store.c.
  *
  * Preview mode: the MJPEG frame closest to 640x480 without exceeding it
  * (the phone link is 12 Mbit/s full-speed USB, so more resolution only
  * costs frame rate), at the slowest interval that is still >= 15 fps if
  * the camera offers one.
  *
  * Still mode (GET /still): the preview stops, the camera is renegotiated to its
  * largest MJPEG frame, the first frames are skipped while exposure
  * settles, and the next complete JPEG goes to frame_store.c as the
  * capture. Then the preview is renegotiated. A still that does not fit in
  * RAM, or a mode the camera fails to deliver, steps down to the next
  * smaller frame size; the size that worked is tried first next time.
  */

#ifndef UVC_HOST_H
#define UVC_HOST_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum
{
  UVC_STATUS_NO_DEVICE = 0,   /* nothing attached / enumerating */
  UVC_STATUS_NOT_UVC,         /* attached device is not a usable UVC camera */
  UVC_STATUS_NO_MJPEG,        /* UVC camera without an MJPEG format */
  UVC_STATUS_NEGOTIATING,     /* probe/commit in progress */
  UVC_STATUS_STREAMING,
  UVC_STATUS_STILL,           /* taking a full-resolution still */
  UVC_STATUS_ERROR
} UvcStatus_t;

typedef enum
{
  UVC_STILL_IDLE = 0,
  UVC_STILL_BUSY,
  UVC_STILL_DONE,             /* still committed as the capture */
  UVC_STILL_FAILED            /* nothing captured; preview resumes */
} UvcStillState_t;

typedef struct
{
  UvcStatus_t status;
  uint16_t width;
  uint16_t height;
  uint32_t frame_interval_100ns;
  uint16_t packet_size;
  uint8_t alt_setting;
  uint32_t frames_ok;
  uint32_t frames_dropped;
  uint16_t vid;
  uint16_t pid;
  uint16_t still_max_width;   /* largest MJPEG frame the camera offers */
  uint16_t still_max_height;
  uint16_t still_width;       /* last still taken, 0 if none */
  uint16_t still_height;
  uint32_t still_ms;          /* how long the last still took */
} UvcInfo_t;

void UvcHost_Init(void);
void UvcHost_Service(void);
UvcInfo_t UvcHost_GetInfo(void);
bool UvcHost_IsStreaming(void);
const char *UvcHost_StatusText(UvcStatus_t status);

/**
 * Starts a full-resolution still. False if the camera is not streaming the
 * preview, a still is already running, or the camera has no frame larger
 * than the preview (take the preview frame instead).
 */
bool UvcHost_RequestStill(void);
/** DONE/FAILED stay until the next RequestStill(). */
UvcStillState_t UvcHost_StillState(void);
/** Frame-store seq of the last DONE still. */
uint32_t UvcHost_StillSeq(void);

/* Called from usbh_conf.c in interrupt context. */
bool UvcHost_OnUrbIsr(uint8_t channel, uint32_t urb_state);
void UvcHost_OnDisconnectIsr(void);
/** Text list of the camera's adjustable controls (UVC camera terminal and
    processing unit) and MJPEG frame sizes, read from its descriptors, for
    the UDP "DEBUG camera" command. Returns the length written. */
uint32_t UvcHost_FormatCameraInfo(char *buf, uint32_t size);

/** Test: picture size to try first, by width (0 = largest). False if the camera has no such picture size. Until the next restart. */
bool UvcHost_SetStillWidth(uint16_t width);
/** Width of the picture size tried first. */
uint16_t UvcHost_StillWidth(void);
/** Logs the next complete frame as "first frame" (camera_lens.c, after a
    lens switch that does not make the camera re-enumerate). */
void UvcHost_MarkNextFrame(void);

#ifdef __cplusplus
}
#endif

#endif /* UVC_HOST_H */
