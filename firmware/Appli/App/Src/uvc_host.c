/**
  ******************************************************************************
  * @file    uvc_host.c
  * @brief   Minimal UVC host class for the ST USB Host Library.
  ******************************************************************************
  *
  * Flow, once the core has enumerated a device whose first interface is
  * class 0x0E (Video):
  *
  *   Init         parse the raw configuration descriptor: Video Control and
  *                first Video Streaming interface, bcdUVC, the MJPEG format
  *                and its frames, and every isochronous alternate setting.
  *   Requests     negotiate the preview mode: SET_INTERFACE(VS, 0), then
  *                VS_PROBE SET_CUR / GET_CUR and VS_COMMIT SET_CUR
  *                (UVC 1.5 section 4.3.1.1).
  *   Process      SET_INTERFACE(VS, alt), open the isochronous pipe and
  *                start receiving. A still request stops the stream,
  *                renegotiates a larger frame (same steps), waits for one
  *                good JPEG, then renegotiates the preview.
  *   ISR          every completed microframe: strip the UVC payload header,
  *                append to the frame being assembled, hand the frame to
  *                frame_store.c on EOF or FID toggle, re-arm the transfer.
  *
  * Disconnect / re-enumeration (e.g. the dual-lens head after a lens
  * switch): the HCD disconnect interrupt stops the ISR re-arming the pipe;
  * USBH_Process() then calls DeInit (pipe freed, partial frame dropped,
  * latest frame invalidated) and restarts the port, so the next attach
  * enumerates from scratch and Init/Requests/Process start the preview
  * again. A device stuck after an enumeration or class error (no
  * disconnect to recover from) gets its 5 V power-cycled, at most
  * UVC_RECOVERY_MAX_TRIES times until it streams again. Each step is
  * logged with a timestamp in camera_lens.c's log (GET /camlog).
  */

#include "uvc_host.h"

#include "board_io.h"
#include "camera_lens.h"
#include "frame_store.h"
#include "usb_otg.h"
#include "usbh_core.h"

#include <stdio.h>
#include <string.h>

#define UVC_CLASS_CODE            0x0EU
#define UVC_SC_VIDEOCONTROL       0x01U
#define UVC_SC_VIDEOSTREAMING     0x02U

#define DESC_TYPE_INTERFACE       0x04U
#define DESC_TYPE_ENDPOINT        0x05U
#define DESC_TYPE_CS_INTERFACE    0x24U

/* Recovery from a host stuck in HOST_ABORT_STATE after an error. */
#define UVC_RECOVERY_STUCK_MS     2000U
#define UVC_RECOVERY_MAX_TRIES    3U

#define VC_HEADER                 0x01U
#define VS_FORMAT_UNCOMPRESSED    0x04U
#define VS_FORMAT_MJPEG           0x06U
#define VS_FRAME_MJPEG            0x07U
#define VS_FORMAT_FRAME_BASED     0x10U

#define UVC_SET_CUR               0x01U
#define UVC_GET_CUR               0x81U
#define VS_PROBE_CONTROL          0x01U
#define VS_COMMIT_CONTROL         0x02U

#define PAYLOAD_FID               0x01U
#define PAYLOAD_EOF               0x02U
#define PAYLOAD_ERR               0x40U

#define MAX_ALTS                  16U
#define MAX_FRAMES                24U
#define TARGET_WIDTH              640U   /* 2026-12-14: live back to 640x480 (720p live ~2 fps, ~0.5 s lag); stills stay 720p */
#define TARGET_HEIGHT             480U
#define LIVE_INTERVAL_100NS       666666U   /* preview: >= 15 fps period */
#define STILL_INTERVAL_100NS      1000000U  /* still: <= 10 fps, less bandwidth */

/* Frames thrown away after switching to the still mode while the camera's
   auto-exposure settles. */
#define STILL_SKIP_FRAMES         2U
#define STILL_ATTEMPT_BASE_MS     400U
#define STILL_ATTEMPT_MAX_MS      3000U
#define STILL_TOTAL_MS            6000U

typedef struct
{
  uint8_t alt;
  uint8_t ep;
  uint16_t mps;     /* bits 10:0 */
  uint8_t mult;     /* additional transactions per microframe */
} UvcAlt_t;

typedef struct
{
  uint8_t index;            /* bFrameIndex */
  uint16_t width;
  uint16_t height;
  uint32_t live_interval;
  uint32_t still_interval;
} UvcFrame_t;

typedef enum
{
  REQ_SET_IF0 = 0,
  REQ_PROBE_SET,
  REQ_PROBE_GET,
  REQ_COMMIT_SET,
  REQ_DONE
} UvcReqState_t;

typedef enum
{
  PROC_NEGOTIATE = 0,
  PROC_SET_ALT,
  PROC_OPEN_PIPE,
  PROC_STREAMING,
  PROC_STILL_RUN,
  PROC_IDLE
} UvcProcState_t;

typedef enum
{
  MODE_LIVE = 0,
  MODE_STILL
} UvcMode_t;

typedef enum
{
  STILL_OUT_NONE = 0,
  STILL_OUT_DONE,
  STILL_OUT_OVERFLOW
} UvcStillOutcome_t;

/* 10 KB, CPU-only (HCD DMA is off): DTCM, zeroed by App_Init(). */
static USBH_HandleTypeDef g_usbh __attribute__((section(".dtcm_bss")));

/* Parsed configuration */
static uint8_t g_vs_itf;
static uint16_t g_bcd_uvc;
static uint8_t g_format_index;
static UvcFrame_t g_frames[MAX_FRAMES];
static uint8_t g_frame_count;
static uint8_t g_live;                    /* index into g_frames */
static uint8_t g_still_order[MAX_FRAMES]; /* larger than preview, biggest first */
static uint8_t g_still_count;
/* Width each picture tries first. 1280 (fw 3.7.12, back from the 3.7.11
   960x720 trial): pictures are 1280x720 and the app saves them uncropped.
   STILLSIZE changes it until the next restart. */
#define STILL_WIDTH_DEFAULT 1280U
static uint16_t g_still_width_first = STILL_WIDTH_DEFAULT;
static UvcAlt_t g_alts[MAX_ALTS];
static uint8_t g_alt_count;
static UvcAlt_t g_alt;

/* Current mode (only changed while the pipe is closed) */
static UvcMode_t g_mode;
static uint16_t g_cur_width;
static uint16_t g_cur_height;
static uint32_t g_cur_interval;

/* Negotiation */
static uint8_t g_probe[48] __attribute__((aligned(4)));
static uint16_t g_probe_len;
static UvcReqState_t g_req_state;
static UvcProcState_t g_proc_state;

/* Still sequencing (main loop) */
static volatile bool g_still_request;
static volatile UvcStillState_t g_still_state = UVC_STILL_IDLE;
static uint32_t g_still_seq;
static uint8_t g_still_try;
static uint32_t g_still_began;
static uint32_t g_attempt_began;
static uint32_t g_attempt_ms;
static uint16_t g_still_width;
static uint16_t g_still_height;
static uint32_t g_still_ms;

/* Streaming (shared with the ISR) */
static volatile bool g_streaming;
static volatile uint8_t g_pipe = 0xFFU;
static uint8_t g_iso_buf[1024] __attribute__((aligned(32)));
static uint8_t *g_wr;
static uint32_t g_wr_cap;
static uint32_t g_wr_len;
static uint8_t g_cur_fid = 0xFFU;
static bool g_frame_error;
static bool g_frame_seen;        /* any payload since the last frame end */
static uint8_t g_skip;           /* still mode: frames left to discard */
static volatile UvcStillOutcome_t g_still_outcome;
static volatile uint32_t g_isr_still_seq;

static volatile UvcStatus_t g_status = UVC_STATUS_NO_DEVICE;
static volatile uint32_t g_frames_ok;
static volatile uint32_t g_frames_dropped;

/* Switch-time logging and error recovery */
static volatile bool g_first_frame_pending;
static uint32_t g_abort_since;
static bool g_in_abort;
static uint8_t g_recovery_tries;

static uint16_t Le16(const uint8_t *p)
{
  return (uint16_t)(p[0] | ((uint16_t)p[1] << 8));
}

static uint32_t Le32(const uint8_t *p)
{
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) |
         ((uint32_t)p[3] << 24);
}

static void Put32(uint8_t *p, uint32_t v)
{
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
  p[2] = (uint8_t)(v >> 16);
  p[3] = (uint8_t)(v >> 24);
}

/*--------------------------------------------------------------------+
 * Descriptor parsing
 *--------------------------------------------------------------------*/

/* The shortest frame interval that is >= @p target (i.e. no faster than
   1/target), otherwise the longest one offered. */
static uint32_t Uvc_PickInterval(const uint8_t *frame, uint8_t length, uint32_t target)
{
  uint32_t def = Le32(&frame[21]);
  uint8_t type = frame[25];

  if (type == 0U)
  {
    /* Continuous: min, max, step. */
    if (length < 38U)
    {
      return def;
    }

    uint32_t min = Le32(&frame[26]);
    uint32_t max = Le32(&frame[30]);
    uint32_t step = Le32(&frame[34]);
    uint32_t want = (target < min) ? min : target;

    if (want > max)
    {
      want = max;
    }

    if (step > 0U)
    {
      want = min + (((want - min) + step - 1U) / step) * step;
      if (want > max)
      {
        want = max;
      }
    }

    return want;
  }

  uint32_t best = 0U;
  uint32_t longest = 0U;

  for (uint8_t i = 0U; (i < type) && ((26U + 4U * i + 4U) <= length); i++)
  {
    uint32_t v = Le32(&frame[26U + 4U * i]);

    if (v > longest)
    {
      longest = v;
    }

    if ((v >= target) && ((best == 0U) || (v < best)))
    {
      best = v;
    }
  }

  if (best != 0U)
  {
    return best;
  }

  return (longest != 0U) ? longest : def;
}

static uint32_t Uvc_Area(const UvcFrame_t *f)
{
  return (uint32_t)f->width * f->height;
}

/* Preview: 640x480 exactly, else the largest that fits in it, else the
   smallest larger one. Still candidates: every frame larger than the
   preview, biggest first. */
static void Uvc_ChooseFrames(void)
{
  uint32_t best_score = 0U;

  for (uint8_t i = 0U; i < g_frame_count; i++)
  {
    const UvcFrame_t *f = &g_frames[i];
    uint32_t area = Uvc_Area(f);
    uint32_t score;

    if ((f->width == TARGET_WIDTH) && (f->height == TARGET_HEIGHT))
    {
      score = 0xFFFFFFFFU;
    }
    else if ((f->width <= TARGET_WIDTH) && (f->height <= TARGET_HEIGHT))
    {
      score = 0x80000000U + area;           /* fits: bigger is better */
    }
    else
    {
      score = 0x80000000U - (area >> 2);    /* too big: smaller is better */
    }

    if ((i == 0U) || (score > best_score))
    {
      best_score = score;
      g_live = i;
    }
  }

  uint32_t live_area = Uvc_Area(&g_frames[g_live]);

  g_still_count = 0U;

  for (uint8_t i = 0U; i < g_frame_count; i++)
  {
    if (Uvc_Area(&g_frames[i]) > live_area)
    {
      g_still_order[g_still_count++] = i;
    }
  }

  /* Insertion sort, largest area first. */
  for (uint8_t i = 1U; i < g_still_count; i++)
  {
    uint8_t v = g_still_order[i];
    uint8_t j = i;

    while ((j > 0U) && (Uvc_Area(&g_frames[g_still_order[j - 1U]]) < Uvc_Area(&g_frames[v])))
    {
      g_still_order[j] = g_still_order[j - 1U];
      j--;
    }

    g_still_order[j] = v;
  }

}

static bool Uvc_ParseConfig(USBH_HandleTypeDef *phost)
{
  const uint8_t *cfg = phost->device.CfgDesc_Raw;
  uint16_t total = phost->device.CfgDesc.wTotalLength;
  uint16_t pos = 0U;

  uint8_t cur_itf = 0xFFU;
  uint8_t cur_alt = 0U;
  uint8_t cur_class = 0U;
  uint8_t cur_sub = 0U;
  bool have_vc = false;
  bool have_vs = false;
  bool in_chosen_mjpeg = false;

  g_alt_count = 0U;
  g_frame_count = 0U;
  g_format_index = 0U;
  g_bcd_uvc = 0x0100U;

  if (total > USBH_MAX_SIZE_CONFIGURATION)
  {
    total = USBH_MAX_SIZE_CONFIGURATION;
  }

  while ((pos + 2U) <= total)
  {
    const uint8_t *d = &cfg[pos];
    uint8_t len = d[0];
    uint8_t type = d[1];

    if ((len < 2U) || ((pos + len) > total))
    {
      break;
    }

    if ((type == DESC_TYPE_INTERFACE) && (len >= 9U))
    {
      cur_itf = d[2];
      cur_alt = d[3];
      cur_class = d[5];
      cur_sub = d[6];

      if ((cur_class == UVC_CLASS_CODE) && (cur_sub == UVC_SC_VIDEOCONTROL))
      {
        have_vc = true;
      }
      else if ((cur_class == UVC_CLASS_CODE) && (cur_sub == UVC_SC_VIDEOSTREAMING) &&
               !have_vs)
      {
        have_vs = true;
        g_vs_itf = cur_itf;
      }
    }
    else if ((type == DESC_TYPE_CS_INTERFACE) && (cur_class == UVC_CLASS_CODE))
    {
      uint8_t subtype = (len >= 3U) ? d[2] : 0U;

      if ((cur_sub == UVC_SC_VIDEOCONTROL) && (subtype == VC_HEADER) && (len >= 5U))
      {
        g_bcd_uvc = Le16(&d[3]);
      }
      else if ((cur_sub == UVC_SC_VIDEOSTREAMING) && have_vs && (cur_itf == g_vs_itf))
      {
        if ((subtype == VS_FORMAT_MJPEG) && (len >= 11U))
        {
          /* Use the first MJPEG format only. */
          in_chosen_mjpeg = (g_format_index == 0U);
          if (in_chosen_mjpeg)
          {
            g_format_index = d[3];
          }
        }
        else if ((subtype == VS_FORMAT_UNCOMPRESSED) ||
                 (subtype == VS_FORMAT_FRAME_BASED))
        {
          in_chosen_mjpeg = false;
        }
        else if ((subtype == VS_FRAME_MJPEG) && in_chosen_mjpeg && (len >= 26U) &&
                 (g_frame_count < MAX_FRAMES))
        {
          UvcFrame_t *f = &g_frames[g_frame_count++];

          f->index = d[3];
          f->width = Le16(&d[5]);
          f->height = Le16(&d[7]);
          f->live_interval = Uvc_PickInterval(d, len, LIVE_INTERVAL_100NS);
          f->still_interval = Uvc_PickInterval(d, len, STILL_INTERVAL_100NS);
        }
      }
    }
    else if ((type == DESC_TYPE_ENDPOINT) && (len >= 7U) && have_vs &&
             (cur_itf == g_vs_itf) && (cur_alt != 0U))
    {
      uint8_t ep = d[2];
      uint16_t raw = Le16(&d[4]);

      if (((d[3] & 0x03U) == 0x01U) && ((ep & 0x80U) != 0U) &&
          (g_alt_count < MAX_ALTS))
      {
        g_alts[g_alt_count].alt = cur_alt;
        g_alts[g_alt_count].ep = ep;
        g_alts[g_alt_count].mps = raw & 0x07FFU;
        g_alts[g_alt_count].mult = (uint8_t)((raw >> 11) & 0x03U);
        g_alt_count++;
      }
    }

    pos = (uint16_t)(pos + len);
  }

  if (!have_vc || !have_vs || (g_alt_count == 0U))
  {
    g_status = UVC_STATUS_NOT_UVC;
    return false;
  }

  if ((g_format_index == 0U) || (g_frame_count == 0U))
  {
    g_status = UVC_STATUS_NO_MJPEG;
    return false;
  }

  Uvc_ChooseFrames();
  return true;
}

/*
 * Smallest single-transaction alternate setting that carries the camera's
 * requested payload size; failing that, the largest single-transaction one.
 * Multi-transaction (high-bandwidth) settings are not used.
 */
static bool Uvc_PickAlt(uint32_t max_payload)
{
  bool found = false;
  UvcAlt_t largest = {0};

  for (uint8_t i = 0U; i < g_alt_count; i++)
  {
    const UvcAlt_t *a = &g_alts[i];

    if ((a->mult != 0U) || (a->mps > sizeof(g_iso_buf)))
    {
      continue;
    }

    if (a->mps > largest.mps)
    {
      largest = *a;
    }

    if ((a->mps >= max_payload) && (!found || (a->mps < g_alt.mps)))
    {
      g_alt = *a;
      found = true;
    }
  }

  if (!found && (largest.mps != 0U))
  {
    g_alt = largest;
    found = true;
  }

  return found;
}

/*--------------------------------------------------------------------+
 * Negotiation (shared by the preview and the still)
 *--------------------------------------------------------------------*/

static void Uvc_SetupMode(UvcMode_t mode, const UvcFrame_t *f)
{
  g_mode = mode;
  g_cur_width = f->width;
  g_cur_height = f->height;
  g_cur_interval = (mode == MODE_STILL) ? f->still_interval : f->live_interval;

  memset(g_probe, 0, sizeof(g_probe));
  g_probe[0] = 0x01U;  /* bmHint: dwFrameInterval fixed */
  g_probe[2] = g_format_index;
  g_probe[3] = f->index;
  Put32(&g_probe[4], g_cur_interval);

  g_req_state = REQ_SET_IF0;
}

static USBH_StatusTypeDef Uvc_ClassRequestCtl(USBH_HandleTypeDef *phost,
                                              uint8_t request, uint8_t control)
{
  bool in = (request & 0x80U) != 0U;

  phost->Control.setup.b.bmRequestType =
      (uint8_t)((in ? USB_D2H : USB_H2D) | USB_REQ_RECIPIENT_INTERFACE | USB_REQ_TYPE_CLASS);
  phost->Control.setup.b.bRequest = request;
  phost->Control.setup.b.wValue.w = (uint16_t)((uint16_t)control << 8);
  phost->Control.setup.b.wIndex.w = g_vs_itf;
  phost->Control.setup.b.wLength.w = g_probe_len;

  return USBH_CtlReq(phost, g_probe, g_probe_len);
}

/* Probe/commit for the mode set by Uvc_SetupMode(). USBH_OK once committed
   and an alternate setting is chosen. */
static USBH_StatusTypeDef Uvc_Negotiate(USBH_HandleTypeDef *phost)
{
  USBH_StatusTypeDef st;

  switch (g_req_state)
  {
    case REQ_SET_IF0:
      st = USBH_SetInterface(phost, g_vs_itf, 0U);
      if (st != USBH_BUSY)
      {
        g_req_state = REQ_PROBE_SET;  /* some cameras stall this; carry on */
      }
      return USBH_BUSY;

    case REQ_PROBE_SET:
      st = Uvc_ClassRequestCtl(phost, UVC_SET_CUR, VS_PROBE_CONTROL);
      if (st == USBH_OK)
      {
        g_req_state = REQ_PROBE_GET;
      }
      else if (st != USBH_BUSY)
      {
        return USBH_FAIL;
      }
      return USBH_BUSY;

    case REQ_PROBE_GET:
      st = Uvc_ClassRequestCtl(phost, UVC_GET_CUR, VS_PROBE_CONTROL);
      if ((st == USBH_OK) || ((st != USBH_BUSY) && (st != USBH_FAIL)))
      {
        /* A stalled GET_CUR leaves our own probe values in place. */
        g_req_state = REQ_COMMIT_SET;
      }
      else if (st == USBH_FAIL)
      {
        return USBH_FAIL;
      }
      return USBH_BUSY;

    case REQ_COMMIT_SET:
      st = Uvc_ClassRequestCtl(phost, UVC_SET_CUR, VS_COMMIT_CONTROL);
      if (st == USBH_OK)
      {
        if (!Uvc_PickAlt(Le32(&g_probe[22])))
        {
          return USBH_FAIL;
        }

        g_req_state = REQ_DONE;
        return USBH_OK;
      }
      else if (st != USBH_BUSY)
      {
        return USBH_FAIL;
      }
      return USBH_BUSY;

    case REQ_DONE:
    default:
      return USBH_OK;
  }
}

/*--------------------------------------------------------------------+
 * Stream control (main loop)
 *--------------------------------------------------------------------*/

static void Uvc_SubmitIso(void)
{
  (void)HAL_HCD_HC_SubmitRequest(&hhcd_USB_OTG_HS, g_pipe, 1U, EP_TYPE_ISOC,
                                 1U, g_iso_buf, g_alt.mps, 0U);
}

/* Drops a half-assembled frame. Only with the ISR quiet. */
static void Uvc_DropPartial(void)
{
  if (g_wr != NULL)
  {
    if (g_mode == MODE_STILL)
    {
      FrameStore_AbortStill();
    }
    else
    {
      FrameStore_AbortWrite();
    }
    g_wr = NULL;
  }
}

static void Uvc_StopStream(USBH_HandleTypeDef *phost)
{
  /* The ISR checks g_streaming first and stops re-arming the pipe. */
  g_streaming = false;

  if (g_pipe != 0xFFU)
  {
    (void)USBH_ClosePipe(phost, g_pipe);
    (void)USBH_FreePipe(phost, g_pipe);
    g_pipe = 0xFFU;
  }

  Uvc_DropPartial();
}

static void Uvc_StartLive(void)
{
  Uvc_SetupMode(MODE_LIVE, &g_frames[g_live]);
  g_proc_state = PROC_NEGOTIATE;
}

static void Uvc_FinishStill(bool ok)
{
  g_still_ms = HAL_GetTick() - g_still_began;

  if (ok)
  {
    g_still_seq = g_isr_still_seq;
    g_still_width = g_cur_width;
    g_still_height = g_cur_height;
    g_still_state = UVC_STILL_DONE;
  }
  else
  {
    g_still_state = UVC_STILL_FAILED;
  }
}

/* Position in g_still_order of the size STILLSIZE asked for, else 0 (largest). */
static uint8_t Uvc_StillFirstPos(void)
{
  for (uint8_t pos = 0U; pos < g_still_count; pos++)
  {
    if (g_frames[g_still_order[pos]].width == g_still_width_first)
    {
      return pos;
    }
  }
  return 0U;
}

bool UvcHost_SetStillWidth(uint16_t width)
{
  if (width == 0U)
  {
    g_still_width_first = 0U;
    return true;
  }
  for (uint8_t pos = 0U; pos < g_still_count; pos++)
  {
    if (g_frames[g_still_order[pos]].width == width)
    {
      g_still_width_first = width;
      return true;
    }
  }
  return false;
}

uint16_t UvcHost_StillWidth(void)
{
  return (g_still_count > 0U) ? g_frames[g_still_order[Uvc_StillFirstPos()]].width : 0U;
}

/* Next still candidate from position @p pos, or back to the preview. */
static void Uvc_StillAttempt(uint8_t pos)
{
  uint32_t now = HAL_GetTick();

  if ((pos >= g_still_count) || ((now - g_still_began) >= STILL_TOTAL_MS))
  {
    Uvc_FinishStill(false);
    Uvc_StartLive();
    return;
  }

  g_still_try = pos;
  Uvc_SetupMode(MODE_STILL, &g_frames[g_still_order[pos]]);

  uint32_t frame_ms = g_cur_interval / 10000U;
  uint32_t ms = STILL_ATTEMPT_BASE_MS + (STILL_SKIP_FRAMES + 3U) * frame_ms;
  g_attempt_ms = (ms > STILL_ATTEMPT_MAX_MS) ? STILL_ATTEMPT_MAX_MS : ms;
  g_attempt_began = now;
  g_proc_state = PROC_NEGOTIATE;
}

/* The frame did not fit in RAM, or the camera did not deliver a good one
   in time at this size: try the next smaller size. */
static void Uvc_StillStepDown(USBH_HandleTypeDef *phost)
{
  Uvc_StopStream(phost);
  Uvc_StillAttempt((uint8_t)(g_still_try + 1U));
}

/*--------------------------------------------------------------------+
 * Class callbacks
 *--------------------------------------------------------------------*/

static USBH_StatusTypeDef Uvc_Init(USBH_HandleTypeDef *phost)
{
  g_streaming = false;
  g_pipe = 0xFFU;
  g_wr = NULL;
  g_frames_ok = 0U;
  g_frames_dropped = 0U;
  g_still_width = 0U;
  g_still_height = 0U;

  if (!Uvc_ParseConfig(phost))
  {
    return USBH_NOT_SUPPORTED;
  }

  if (g_bcd_uvc >= 0x0150U)
  {
    g_probe_len = 48U;
  }
  else if (g_bcd_uvc >= 0x0110U)
  {
    g_probe_len = 34U;
  }
  else
  {
    g_probe_len = 26U;
  }

  Uvc_SetupMode(MODE_LIVE, &g_frames[g_live]);
  g_proc_state = PROC_SET_ALT;
  g_status = UVC_STATUS_NEGOTIATING;
  return USBH_OK;
}

static USBH_StatusTypeDef Uvc_DeInit(USBH_HandleTypeDef *phost)
{
  Uvc_StopStream(phost);

  if (g_still_state == UVC_STILL_BUSY)
  {
    Uvc_FinishStill(false);
  }

  g_still_request = false;
  FrameStore_InvalidateLatest();
  g_status = UVC_STATUS_NO_DEVICE;
  return USBH_OK;
}

static USBH_StatusTypeDef Uvc_Requests(USBH_HandleTypeDef *phost)
{
  USBH_StatusTypeDef st = Uvc_Negotiate(phost);

  if (st == USBH_FAIL)
  {
    g_status = UVC_STATUS_ERROR;
  }

  return st;
}

static USBH_StatusTypeDef Uvc_Process(USBH_HandleTypeDef *phost)
{
  switch (g_proc_state)
  {
    case PROC_NEGOTIATE:
    {
      USBH_StatusTypeDef st = Uvc_Negotiate(phost);

      if (st == USBH_OK)
      {
        g_proc_state = PROC_SET_ALT;
      }
      else if (st != USBH_BUSY)
      {
        if (g_mode == MODE_STILL)
        {
          Uvc_StillStepDown(phost);
        }
        else
        {
          g_status = UVC_STATUS_ERROR;
          g_proc_state = PROC_IDLE;
        }
      }
      break;
    }

    case PROC_SET_ALT:
    {
      USBH_StatusTypeDef st = USBH_SetInterface(phost, g_vs_itf, g_alt.alt);

      if (st == USBH_OK)
      {
        g_proc_state = PROC_OPEN_PIPE;
      }
      else if (st != USBH_BUSY)
      {
        if (g_mode == MODE_STILL)
        {
          Uvc_StillStepDown(phost);
        }
        else
        {
          g_status = UVC_STATUS_ERROR;
          g_proc_state = PROC_IDLE;
        }
      }
      break;
    }

    case PROC_OPEN_PIPE:
      g_pipe = USBH_AllocPipe(phost, g_alt.ep);
      (void)USBH_OpenPipe(phost, g_pipe, g_alt.ep, phost->device.address,
                          phost->device.speed, USBH_EP_ISO, g_alt.mps);
      g_wr = NULL;
      g_wr_len = 0U;
      g_cur_fid = 0xFFU;
      g_frame_error = false;
      g_frame_seen = false;

      if (g_mode == MODE_STILL)
      {
        g_skip = STILL_SKIP_FRAMES;
        g_still_outcome = STILL_OUT_NONE;
        g_attempt_began = HAL_GetTick();
        g_proc_state = PROC_STILL_RUN;
      }
      else
      {
        if (g_status != UVC_STATUS_STREAMING)
        {
          /* First start after enumeration (not a return from a still). */
          g_first_frame_pending = true;
          CamLog_Event(CAMLOG_STREAM_START,
                       ((uint32_t)g_cur_width << 16) | g_cur_height);
        }
        g_status = UVC_STATUS_STREAMING;
        g_proc_state = PROC_STREAMING;
      }

      g_streaming = true;
      Uvc_SubmitIso();
      break;

    case PROC_STREAMING:
      if (g_still_request)
      {
        g_still_request = false;
        Uvc_StopStream(phost);
        FrameStore_PrepareStill();
        g_status = UVC_STATUS_STILL;
        g_still_began = HAL_GetTick();
        /* Every picture tries the largest size first (1280x720) and only
           steps down for that picture if it fails; a failure is not
           remembered for the next one (fw 3.7.9). */
        Uvc_StillAttempt(Uvc_StillFirstPos());
      }
      break;

    case PROC_STILL_RUN:
    {
      UvcStillOutcome_t out = g_still_outcome;

      if (out == STILL_OUT_DONE)
      {
        Uvc_StopStream(phost);
        Uvc_FinishStill(true);
        Uvc_StartLive();
      }
      else if (out == STILL_OUT_OVERFLOW)
      {
        Uvc_StillStepDown(phost);
      }
      else if ((HAL_GetTick() - g_attempt_began) >= g_attempt_ms)
      {
        Uvc_StillStepDown(phost);
      }
      break;
    }

    case PROC_IDLE:
    default:
      break;
  }

  return USBH_OK;
}

static USBH_StatusTypeDef Uvc_SOFProcess(USBH_HandleTypeDef *phost)
{
  (void)phost;
  return USBH_OK;
}

static USBH_ClassTypeDef g_uvc_class =
{
  "UVC",
  UVC_CLASS_CODE,
  Uvc_Init,
  Uvc_DeInit,
  Uvc_Requests,
  Uvc_Process,
  Uvc_SOFProcess,
  NULL,
};

/*--------------------------------------------------------------------+
 * Frame assembly (interrupt context)
 *--------------------------------------------------------------------*/

/* A complete JPEG: SOI first, EOI within the last few bytes (some cameras
   pad the payload after EOI). */
static bool Uvc_JpegComplete(const uint8_t *p, uint32_t len)
{
  if ((len < 4U) || (p[0] != 0xFFU) || (p[1] != 0xD8U))
  {
    return false;
  }

  uint32_t stop = (len > 64U) ? (len - 64U) : 0U;

  for (uint32_t i = len - 1U; i > stop; i--)
  {
    if ((p[i - 1U] == 0xFFU) && (p[i] == 0xD9U))
    {
      return true;
    }
  }

  return false;
}

static void Uvc_FinishFrameLive(void)
{
  if (g_wr != NULL)
  {
    if (!g_frame_error && (g_wr_len > 4U) && (g_wr[0] == 0xFFU) && (g_wr[1] == 0xD8U))
    {
      FrameStore_CommitWrite(g_wr_len, g_cur_width, g_cur_height);
      g_frames_ok++;

      if (g_first_frame_pending)
      {
        g_first_frame_pending = false;
        g_recovery_tries = 0U;
        CamLog_Event(CAMLOG_FIRST_FRAME, ((uint32_t)g_cur_width << 16) | g_cur_height);
      }
    }
    else
    {
      FrameStore_AbortWrite();
      g_frames_dropped++;
    }
  }
  else if (g_frame_seen || g_frame_error)
  {
    g_frames_dropped++;
  }
}

static void Uvc_FinishFrameStill(void)
{
  if (g_skip > 0U)
  {
    if (g_frame_seen)
    {
      g_skip--;
    }
    return;  /* nothing was written while skipping */
  }

  if (g_wr == NULL)
  {
    return;
  }

  if (!g_frame_error && Uvc_JpegComplete(g_wr, g_wr_len))
  {
    g_isr_still_seq = FrameStore_CommitStill(g_wr_len, g_cur_width, g_cur_height);
    g_still_outcome = STILL_OUT_DONE;
  }
  else
  {
    FrameStore_AbortStill();
  }
}

static void Uvc_FinishFrame(void)
{
  if (g_mode == MODE_STILL)
  {
    Uvc_FinishFrameStill();
  }
  else
  {
    Uvc_FinishFrameLive();
  }

  g_wr = NULL;
  g_wr_len = 0U;
  g_frame_error = false;
  g_frame_seen = false;
}

static uint8_t *Uvc_BeginFrame(uint32_t *capacity)
{
  if (g_mode == MODE_LIVE)
  {
    return FrameStore_BeginWrite(capacity);
  }

  if ((g_skip > 0U) || (g_still_outcome != STILL_OUT_NONE))
  {
    return NULL;
  }

  return FrameStore_BeginStill(capacity);
}

static void Uvc_HandlePayload(const uint8_t *buf, uint32_t len)
{
  if (len < 2U)
  {
    return;
  }

  uint8_t hdr_len = buf[0];
  uint8_t flags = buf[1];

  if ((hdr_len < 2U) || (hdr_len > len))
  {
    return;
  }

  uint8_t fid = flags & PAYLOAD_FID;

  /* A FID toggle without EOF still ends the previous frame. */
  if ((g_cur_fid != 0xFFU) && (fid != g_cur_fid) && (g_frame_seen || (g_wr != NULL)))
  {
    Uvc_FinishFrame();
  }

  g_cur_fid = fid;

  if ((flags & PAYLOAD_ERR) != 0U)
  {
    g_frame_error = true;
  }

  uint32_t plen = len - hdr_len;

  if (plen > 0U)
  {
    if (!g_frame_seen && !g_frame_error)
    {
      g_wr = Uvc_BeginFrame(&g_wr_cap);
      g_wr_len = 0U;

      if ((g_wr == NULL) && (g_mode == MODE_LIVE))
      {
        g_frame_error = true;  /* every buffer busy: drop this frame */
      }
    }

    g_frame_seen = true;

    if (g_wr != NULL)
    {
      if ((g_wr_len + plen) <= g_wr_cap)
      {
        memcpy(&g_wr[g_wr_len], &buf[hdr_len], plen);
        g_wr_len += plen;
      }
      else
      {
        g_frame_error = true;

        if ((g_mode == MODE_STILL) && (g_still_outcome == STILL_OUT_NONE))
        {
          /* Too big for RAM at this size: the main loop steps down. */
          FrameStore_AbortStill();
          g_wr = NULL;
          g_still_outcome = STILL_OUT_OVERFLOW;
        }
      }
    }
  }

  if ((flags & PAYLOAD_EOF) != 0U)
  {
    Uvc_FinishFrame();
  }
}

bool UvcHost_OnUrbIsr(uint8_t channel, uint32_t urb_state)
{
  if (!g_streaming || (channel != g_pipe))
  {
    return false;
  }

  if (urb_state == (uint32_t)URB_DONE)
  {
    uint32_t count = HAL_HCD_HC_GetXferCount(&hhcd_USB_OTG_HS, channel);
    Uvc_HandlePayload(g_iso_buf, count);
  }

  /* Re-arm for the next (micro)frame whatever happened to this one. */
  Uvc_SubmitIso();
  return true;
}

void UvcHost_MarkNextFrame(void)
{
  if (g_status == UVC_STATUS_STREAMING)
  {
    g_first_frame_pending = true;
  }
}

void UvcHost_OnDisconnectIsr(void)
{
  g_streaming = false;
  g_first_frame_pending = false;
  CamLog_Event(CAMLOG_USB_DISCONNECT, 0U);
}

/*--------------------------------------------------------------------+
 * Public interface
 *--------------------------------------------------------------------*/

static void Uvc_UserProcess(USBH_HandleTypeDef *phost, uint8_t id)
{
  if (id == HOST_USER_DISCONNECTION)
  {
    g_streaming = false;
    g_status = UVC_STATUS_NO_DEVICE;
  }
  else if (id == HOST_USER_CONNECTION)
  {
    CamLog_Event(CAMLOG_USB_CONNECT, 0U);
  }
  else if (id == HOST_USER_CLASS_SELECTED)
  {
    CamLog_Event(CAMLOG_USB_ENUMERATED,
                 ((uint32_t)phost->device.DevDesc.idVendor << 16) |
                 phost->device.DevDesc.idProduct);
  }
  else if (id == HOST_USER_UNRECOVERED_ERROR)
  {
    g_status = UVC_STATUS_ERROR;
    CamLog_Event(CAMLOG_USB_ERROR, 1U);
  }
}

void UvcHost_Init(void)
{
  (void)USBH_Init(&g_usbh, Uvc_UserProcess, HOST_HS);
  (void)USBH_RegisterClass(&g_usbh, &g_uvc_class);
  (void)USBH_Start(&g_usbh);
}

void UvcHost_Service(void)
{
  (void)USBH_Process(&g_usbh);

  /* An attached device that is not a camera never reaches Init. */
  if ((g_usbh.gState == HOST_ABORT_STATE) && (g_status == UVC_STATUS_NEGOTIATING))
  {
    g_status = UVC_STATUS_ERROR;
    CamLog_Event(CAMLOG_USB_ERROR, 2U);
  }

  /* Stuck in HOST_ABORT_STATE (enumeration failed, or the class refused the
     device) with no disconnect to restart it: power-cycle the camera so it
     detaches and enumerates again. Bounded, so a device that will never
     work (not a camera) doesn't power-cycle forever. */
  if (g_usbh.gState == HOST_ABORT_STATE)
  {
    uint32_t now = HAL_GetTick();

    if (!g_in_abort)
    {
      g_in_abort = true;
      g_abort_since = now;
    }
    else if (((now - g_abort_since) >= UVC_RECOVERY_STUCK_MS) &&
             (g_recovery_tries < UVC_RECOVERY_MAX_TRIES) &&
             !BoardIO_CameraSwitchInProgress())
    {
      g_recovery_tries++;
      g_abort_since = now;
      CamLog_Event(CAMLOG_USB_ERROR, 100U + g_recovery_tries);
      BoardIO_RestartCamera();
    }
  }
  else
  {
    g_in_abort = false;
  }

  /* A still that never reached the class (camera gone or broken). */
  if ((g_still_state == UVC_STILL_BUSY) && g_still_request &&
      (g_status != UVC_STATUS_STREAMING))
  {
    g_still_request = false;
    g_still_state = UVC_STILL_FAILED;
  }
}

UvcInfo_t UvcHost_GetInfo(void)
{
  UvcInfo_t info;
  const UvcFrame_t *live = &g_frames[g_live];
  const UvcFrame_t *max = (g_still_count > 0U) ? &g_frames[g_still_order[0]] : live;

  info.status = g_status;
  info.width = live->width;
  info.height = live->height;
  info.frame_interval_100ns = live->live_interval;
  info.packet_size = g_alt.mps;
  info.alt_setting = g_alt.alt;
  info.frames_ok = g_frames_ok;
  info.frames_dropped = g_frames_dropped;
  info.vid = g_usbh.device.DevDesc.idVendor;
  info.pid = g_usbh.device.DevDesc.idProduct;
  info.still_max_width = max->width;
  info.still_max_height = max->height;
  info.still_width = g_still_width;
  info.still_height = g_still_height;
  info.still_ms = g_still_ms;
  return info;
}

bool UvcHost_IsStreaming(void)
{
  return ((g_status == UVC_STATUS_STREAMING) && g_streaming) ||
         (g_status == UVC_STATUS_STILL);
}

bool UvcHost_RequestStill(void)
{
  if ((g_status != UVC_STATUS_STREAMING) || (g_proc_state != PROC_STREAMING) ||
      (g_still_state == UVC_STILL_BUSY) || (g_still_count == 0U))
  {
    return false;
  }

  g_still_state = UVC_STILL_BUSY;
  g_still_request = true;
  return true;
}

UvcStillState_t UvcHost_StillState(void)
{
  return g_still_state;
}

uint32_t UvcHost_StillSeq(void)
{
  return g_still_seq;
}

/*---------------------------------------------------------------------------
 * DEBUG camera: what the camera says it can adjust (fw 3.7.6)
 *-------------------------------------------------------------------------*/
static const char *const k_ct_names[19] = {
  "scanning mode", "auto exposure mode", "auto exposure priority",
  "exposure time (absolute)", "exposure time (relative)",
  "focus (absolute)", "focus (relative)", "iris (absolute)", "iris (relative)",
  "zoom (absolute)", "zoom (relative)", "pan/tilt (absolute)",
  "pan/tilt (relative)", "roll (absolute)", "roll (relative)", NULL, NULL,
  "auto focus", "privacy"
};
static const char *const k_pu_names[18] = {
  "brightness", "contrast", "hue", "saturation", "sharpness", "gamma",
  "white balance temperature", "white balance component",
  "backlight compensation", "gain", "power line frequency", "auto hue",
  "auto white balance temperature", "auto white balance component",
  "digital multiplier", "digital multiplier limit", "analog video standard",
  "analog lock status"
};

static uint32_t Uvc_Append(char *buf, uint32_t size, uint32_t n, const char *fmt,
                           const char *a, unsigned v1, unsigned v2)
{
  if (n >= size)
  {
    return n;
  }
  int w = snprintf(&buf[n], size - n, fmt, a, v1, v2);
  if (w < 0)
  {
    return n;
  }
  n += (uint32_t)w;
  return (n < size) ? n : size;
}

static uint32_t Uvc_AppendControls(char *buf, uint32_t size, uint32_t n,
                                   const uint8_t *bm, uint8_t bm_len,
                                   const char *const *names, uint32_t count)
{
  bool any = false;

  for (uint32_t bit = 0U; bit < (uint32_t)bm_len * 8U; bit++)
  {
    if ((bm[bit / 8U] & (1U << (bit % 8U))) == 0U)
    {
      continue;
    }
    if ((bit < count) && (names[bit] != NULL))
    {
      n = Uvc_Append(buf, size, n, "  - %s\n", names[bit], 0U, 0U);
    }
    else
    {
      n = Uvc_Append(buf, size, n, "%s  - bit %u\n", "", bit, 0U);
    }
    any = true;
  }
  if (!any)
  {
    n = Uvc_Append(buf, size, n, "%s  (none)\n", "", 0U, 0U);
  }
  return n;
}

uint32_t UvcHost_FormatCameraInfo(char *buf, uint32_t size)
{
  uint32_t n = 0U;

  if ((buf == NULL) || (size == 0U))
  {
    return 0U;
  }
  buf[0] = '\0';
  if ((g_status == UVC_STATUS_NO_DEVICE) || (g_status == UVC_STATUS_NOT_UVC))
  {
    return Uvc_Append(buf, size, 0U, "camera: %s\n", UvcHost_StatusText(g_status), 0U, 0U);
  }

  const uint8_t *cfg = g_usbh.device.CfgDesc_Raw;
  uint16_t total = g_usbh.device.CfgDesc.wTotalLength;
  uint8_t cur_class = 0U;
  uint8_t cur_sub = 0U;

  if (total > USBH_MAX_SIZE_CONFIGURATION)
  {
    total = USBH_MAX_SIZE_CONFIGURATION;
  }
  n = Uvc_Append(buf, size, n, "%scamera %04x:%04x", "", g_usbh.device.DevDesc.idVendor,
                 g_usbh.device.DevDesc.idProduct);
  n = Uvc_Append(buf, size, n, ", UVC %s%x.%02x\n", "", g_bcd_uvc >> 8, g_bcd_uvc & 0xFFU);

  for (uint16_t pos = 0U; (pos + 2U) <= total;)
  {
    const uint8_t *d = &cfg[pos];
    uint8_t len = d[0];
    uint8_t type = d[1];

    if ((len < 2U) || ((pos + len) > total))
    {
      break;
    }
    if ((type == DESC_TYPE_INTERFACE) && (len >= 9U))
    {
      cur_class = d[5];
      cur_sub = d[6];
    }
    else if ((type == DESC_TYPE_CS_INTERFACE) && (cur_class == UVC_CLASS_CODE) && (len >= 3U))
    {
      uint8_t subtype = d[2];

      if ((cur_sub == UVC_SC_VIDEOCONTROL) && (subtype == 0x02U) && (len >= 15U) &&
          (Le16(&d[4]) == 0x0201U))
      {
        uint8_t cs = d[14];
        if ((15U + cs) <= len)
        {
          n = Uvc_Append(buf, size, n, "%scamera terminal %u controls:\n", "", d[3], 0U);
          n = Uvc_AppendControls(buf, size, n, &d[15], cs, k_ct_names, 19U);
        }
      }
      else if ((cur_sub == UVC_SC_VIDEOCONTROL) && (subtype == 0x05U) && (len >= 8U))
      {
        uint8_t cs = d[7];
        if ((8U + cs) <= len)
        {
          n = Uvc_Append(buf, size, n, "%sprocessing unit %u controls:\n", "", d[3], 0U);
          n = Uvc_AppendControls(buf, size, n, &d[8], cs, k_pu_names, 18U);
        }
      }
      else if ((cur_sub == UVC_SC_VIDEOCONTROL) && (subtype == 0x06U) && (len >= 22U))
      {
        n = Uvc_Append(buf, size, n, "%sextension unit %u (vendor-specific, %u controls)\n",
                       "", d[3], d[20]);
      }
      else if ((cur_sub == UVC_SC_VIDEOSTREAMING) && (subtype == 0x07U) && (len >= 9U))
      {
        n = Uvc_Append(buf, size, n, "%smjpeg frame %ux%u\n", "", Le16(&d[5]), Le16(&d[7]));
      }
    }
    pos = (uint16_t)(pos + len);
  }
  return n;
}

const char *UvcHost_StatusText(UvcStatus_t status)
{
  switch (status)
  {
    case UVC_STATUS_NO_DEVICE:   return "no camera";
    case UVC_STATUS_NOT_UVC:     return "device is not a usable UVC camera";
    case UVC_STATUS_NO_MJPEG:    return "camera has no MJPEG format";
    case UVC_STATUS_NEGOTIATING: return "negotiating";
    case UVC_STATUS_STREAMING:   return "streaming";
    case UVC_STATUS_STILL:       return "taking still";
    case UVC_STATUS_ERROR:
    default:                     return "error";
  }
}
