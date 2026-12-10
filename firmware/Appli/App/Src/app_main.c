/**
  ******************************************************************************
  * @file    app_main.c
  * @brief   BrakeWise Plus application.
  ******************************************************************************
  *
  * Data path:
  *
  *   CAM1: dual-lens head, lens A/B on SC (PC13, camera_lens.c)
  *        +-- TS3USB221 (CAM_SEL fixed low) -- USB_OTG_HS -- uvc_host.c
  *                                                             |
  *                                                        frame_store.c
  *                                                             |
  *   phone / tablet / computer -- USB_OTG_FS (TinyUSB) --------+
  *       CDC-NCM network: http://192.168.7.1/stream  (net_app.c)
  *       USB MIDI "Break Tread Tool": buttons, depth, IMU, LEDs, camera
  *                                    select (tread_midi.c, tread_sysex.c)
  *
  * Everything runs from the main loop except the USB interrupt handlers;
  * the camera's isochronous data is assembled in the OTG_HS interrupt.
  */

#include "app_main.h"

#include "main.h"
#include "usb_otg.h"

#include "as5311_encoder.h"
#include "camera_lens.h"
#include "device_record.h"
#include "flash_store.h"
#include "frame_store.h"
#include "imu_icm42686.h"
#include "net_app.h"
#include "nvm_flash.h"
#include "tread_midi.h"
#include "tread_sysex.h"
#include "uvc_host.h"

#include "tusb.h"

#include <stdio.h>

#include <string.h>

/* From usb_descriptors.c */
void UsbDescriptors_Init(void);

/* Storage boot scan (as in the Break Tread Tool firmware). */
#define FLASH_BOOT_SCAN_TIMEOUT_MS            500U

/* Auto-recalibration, ported unchanged from the Break Tread Tool. */
#define AUTO_RECAL_STABLE_MS                  300U
#define AUTO_RECAL_FORCE_STABLE_MS          10000U
#define AUTO_RECAL_STABLE_NOISE_COUNTS          5L
#define AS5311_FULL_LENGTH_TOLERANCE_MM      (1.5f)
#define AS5311_FULL_LENGTH_EXCEEDS_MARGIN_COUNTS  4L   /* ~0.10 mm at 38.69 counts/mm (was 15 at 257.01) */

#define TELEMETRY_DEFAULT_HZ                   20U

static int32_t g_last_seen_counts;
static uint32_t g_position_stable_since_tick;
static uint8_t g_auto_recal_armed = 1U;

static uint8_t g_telemetry_hz = TELEMETRY_DEFAULT_HZ;
static uint32_t g_last_telemetry_tick;

/* Still capture (GET /still): full-resolution still, preview frame as the
   fallback. */
#define CAPTURE_STILL_TIMEOUT_MS            10000U
#define CAPTURE_FALLBACK_WAIT_MS             1500U
/* A still that leaves the preview fewer than two buffers is dropped once
   the app has downloaded it, or after this long. */
#define CAPTURE_BLOCKING_HOLD_MS            15000U
/* MIDI events (SysEx 0x61/0x62 + CC16) that cannot go out this long are
   dropped: a host that mounts MIDI but never reads it (Linux with only a
   browser on the network side) would otherwise block every later still
   or measurement. HTTP clients get the result anyway. */
#define MIDI_EVENT_TIMEOUT_MS                2000U

typedef enum
{
  CAPTURE_IDLE = 0,
  CAPTURE_STILL,      /* camera taking the full-resolution still */
  CAPTURE_FALLBACK,   /* still failed: waiting for a preview frame */
  CAPTURE_SEND        /* SysEx 0x61 + CC16 = 120 waiting for the MIDI link */
} CaptureState_t;

static uint16_t g_capture_id;
static uint32_t g_capture_seq;
static bool g_still_requested;
static CaptureState_t g_capture_state;
static uint32_t g_capture_tick;
static bool g_capture_is_still;
static uint32_t g_still_ready_tick;
static TreadSysEx_Capture_t g_capture_event;

static bool g_camera_change_pending;
static CameraLens_t g_pending_lens;

/* Button menu (3.5.0): a BTN2 press samples depth/IMU/lens and sends
   CC16 = 121; the app asks the user and answers with CC23
   (1 switch lens, 2 take a picture, 3 record the tread depth). */
#define MEASUREMENT_QUEUE_SIZE                  4U
#define MEASUREMENT_MAX_CMM                  2500L   /* 25.00 mm, CC16 = 100 */
/* "Record tread depth" uses the depth at the press if it came this soon. */
#define BUTTON_PRESS_HOLD_MS                60000U

static bool g_press_valid;
static uint32_t g_press_count;   /* menu presses since boot (/tread.events "button") */
static uint32_t g_press_tick;
static float g_press_depth_mm;
static TreadSysEx_Telemetry_t g_press_telemetry;

static TreadSysEx_Measurement_t g_measurements[MEASUREMENT_QUEUE_SIZE];
static uint8_t g_measurement_head;
static uint8_t g_measurement_count;
static uint32_t g_measurement_wait_tick;   /* head of the queue waiting since */
static uint16_t g_measurement_id;
static TreadSysEx_Measurement_t g_last_measurement;
static bool g_have_measurement;

/*--------------------------------------------------------------------+
 * Interrupt handlers (not generated: OTG NVIC is enabled here, not in
 * CubeMX, so neither USB stack fights the generated code).
 *--------------------------------------------------------------------*/

/* Diagnostic (GET /looptime): CPU cycles and calls in each USB IRQ. */
static volatile uint32_t g_lt_fs_cyc, g_lt_fs_n, g_lt_hs_cyc, g_lt_hs_n;

void OTG_FS_IRQHandler(void)
{
  uint32_t t0 = DWT->CYCCNT;
  tusb_int_handler(0, true);
  g_lt_fs_cyc += DWT->CYCCNT - t0;
  g_lt_fs_n++;
}

void OTG_HS_IRQHandler(void)
{
  uint32_t t0 = DWT->CYCCNT;
  HAL_HCD_IRQHandler(&hhcd_USB_OTG_HS);
  g_lt_hs_cyc += DWT->CYCCNT - t0;
  g_lt_hs_n++;
}

uint32_t tusb_time_millis_api(void)
{
  return HAL_GetTick();
}

/*--------------------------------------------------------------------+
 * Encoder auto-recalibration (Break Tread Tool behaviour)
 *--------------------------------------------------------------------*/

static void AutoRecalibrate_Service(void)
{
  uint32_t now = HAL_GetTick();
  int32_t counts = AS5311_Encoder_GetCounts();
  int32_t moved = counts - g_last_seen_counts;

  if ((moved > AUTO_RECAL_STABLE_NOISE_COUNTS) || (moved < -AUTO_RECAL_STABLE_NOISE_COUNTS))
  {
    g_last_seen_counts = counts;
    g_position_stable_since_tick = now;
    g_auto_recal_armed = 1U;
    return;
  }

  if ((now - g_position_stable_since_tick) < AUTO_RECAL_STABLE_MS)
  {
    return;
  }

  int32_t reference = AS5311_Encoder_GetFullLengthReferenceCounts();
  int32_t tolerance = (int32_t)(AS5311_FULL_LENGTH_TOLERANCE_MM * AS5311_Encoder_GetCountsPerMm());
  int32_t offset = counts - reference;

  /* Reading past full length proves the anchor is too low. */
  if (offset > AS5311_FULL_LENGTH_EXCEEDS_MARGIN_COUNTS)
  {
    AS5311_Encoder_CalibrateToReference(reference);
    g_auto_recal_armed = 0U;
    return;
  }

  if (!g_auto_recal_armed)
  {
    return;
  }

  if ((offset >= -tolerance) && (offset <= tolerance))
  {
    AS5311_Encoder_CalibrateToReference(reference);
    g_auto_recal_armed = 0U;
    return;
  }

  if ((now - g_position_stable_since_tick) >= AUTO_RECAL_FORCE_STABLE_MS)
  {
    AS5311_Encoder_CalibrateToReference(reference);
    g_auto_recal_armed = 0U;
  }
}

/*--------------------------------------------------------------------+
 * Telemetry and capture
 *--------------------------------------------------------------------*/

void App_GetTelemetry(TreadSysEx_Telemetry_t *t)
{
  ImuSample_t imu = Imu_GetLatest();

  t->timestamp_ms = HAL_GetTick();
  /* Reported as push-in distance: 0 at rest, 13.31 mm flush (3.4.4). */
  t->depth_counts = AS5311_Encoder_GetPushedInCounts();
  t->depth_um = (int32_t)(AS5311_Encoder_GetPushedInMm() * 1000.0f);

  for (uint8_t i = 0U; i < 3U; i++)
  {
    t->accel[i] = imu.accel[i];
    t->gyro[i] = imu.gyro[i];
  }

  t->camera = (uint8_t)camera_get_lens();  /* 0 = lens A, 1 = lens B */
  t->flags = 0U;

  if (UvcHost_IsStreaming())
  {
    t->flags |= TREAD_SYSEX_FLAG_CAMERA_STREAMING;
  }

  if (BoardIO_CameraPowerFault())
  {
    t->flags |= TREAD_SYSEX_FLAG_VBUS_FAULT;
  }

  if (imu.valid)
  {
    t->flags |= TREAD_SYSEX_FLAG_IMU_VALID;
  }

  if (NetApp_IsLinkUp())
  {
    t->flags |= TREAD_SYSEX_FLAG_NETWORK_UP;
  }
}

static void App_ServiceTelemetry(void)
{
  if (g_telemetry_hz == 0U)
  {
    return;
  }

  uint32_t now = HAL_GetTick();

  if ((now - g_last_telemetry_tick) < (1000U / g_telemetry_hz))
  {
    return;
  }

  TreadSysEx_Telemetry_t t;
  App_GetTelemetry(&t);

  /* A busy transmitter just skips this sample. */
  if (TreadSysEx_SendTelemetry(&t))
  {
    g_last_telemetry_tick = now;
  }
}

/* "Camera" commands from the app (MIDI CC21, GET /camera) pick a lens of
   the dual-lens head: front/0 = lens A, side/1 = lens B. */
static void App_ApplyLens(CameraLens_t lens)
{
  (void)camera_select_lens(lens);
}

static void App_CaptureReady(uint32_t seq, bool is_still)
{
  g_capture_seq = seq;
  g_capture_event.frame_seq = seq;
  g_capture_is_still = is_still && (seq != 0U);
  g_still_ready_tick = HAL_GetTick();
  g_capture_state = CAPTURE_SEND;
}

static void App_ServiceCapture(void)
{
  uint32_t now = HAL_GetTick();
  bool requested = g_still_requested;

  g_still_requested = false;

  switch (g_capture_state)
  {
    case CAPTURE_IDLE:
      if (requested)
      {
        /* IMU, depth and camera are tagged at the request, not when the
           still arrives. */
        g_capture_id = (uint16_t)((g_capture_id + 1U) & 0x3FFFU);
        g_capture_event.capture_id = g_capture_id;
        App_GetTelemetry(&g_capture_event.at_capture);
        g_capture_tick = now;
        BoardIO_FlashStatus();

        if (UvcHost_RequestStill())
        {
          g_capture_state = CAPTURE_STILL;
        }
        else
        {
          /* No camera, or nothing larger than the preview. */
          App_CaptureReady(FrameStore_Capture(), false);
        }
      }
      else if (g_capture_is_still && FrameStore_StillBlocksLive() &&
               (FrameStore_CaptureDelivered() ||
                ((now - g_still_ready_tick) >= CAPTURE_BLOCKING_HOLD_MS)))
      {
        if (FrameStore_DropCapture())
        {
          g_capture_is_still = false;
        }
      }
      break;

    case CAPTURE_STILL:
    {
      UvcStillState_t st = UvcHost_StillState();

      if (st == UVC_STILL_DONE)
      {
        App_CaptureReady(UvcHost_StillSeq(), true);
      }
      else if ((st == UVC_STILL_FAILED) || ((now - g_capture_tick) >= CAPTURE_STILL_TIMEOUT_MS))
      {
        g_capture_tick = now;
        g_capture_state = CAPTURE_FALLBACK;
      }
      break;
    }

    case CAPTURE_FALLBACK:
      /* The preview restarts after a failed still; pin its first frame. */
      if (FrameStore_LatestSeq() != 0U)
      {
        App_CaptureReady(FrameStore_Capture(), false);
      }
      else if ((now - g_capture_tick) >= CAPTURE_FALLBACK_WAIT_MS)
      {
        App_CaptureReady(0U, false);
      }
      break;

    case CAPTURE_SEND:
    default:
      if (!tud_midi_mounted() ||
          ((now - g_still_ready_tick) >= MIDI_EVENT_TIMEOUT_MS))
      {
        /* Nobody listening, or MIDI mounted but not read: the image is
           still served as /capture.jpg. */
        g_capture_state = CAPTURE_IDLE;
      }
      else if (TreadSysEx_SendCapture(&g_capture_event))
      {
        /* Capture metadata first, then the CC16 command the app reacts to. */
        TreadMidi_QueueToolEvent(TREAD_MIDI_VALUE_CAPTURE_IMAGE);
        g_capture_state = CAPTURE_IDLE;
      }
      break;
  }

  /* Camera changes wait until the capture is done, so the image always
     comes from the camera the telemetry names. */
  if ((g_capture_state == CAPTURE_IDLE) && g_camera_change_pending)
  {
    g_camera_change_pending = false;
    App_ApplyLens(g_pending_lens);
  }
}

/* Rounds to the nearest integer, halves away from zero. */
static int32_t App_RoundToInt(float value)
{
  return (value >= 0.0f) ? (int32_t)(value + 0.5f) : (int32_t)(value - 0.5f);
}

/* BTN2: remember depth/IMU/lens at the press and ask the app for the
   action (MIDI CC16 = 121, and the "button" count in /tread.events).
   With no app listening on either, the button switches lenses, as it did
   in 3.4.x. */
static void App_ServiceButton(void)
{
  if (!CameraLens_TakeButtonPress())
  {
    return;
  }

  BoardIO_FlashStatus();

  bool midi = tud_midi_mounted();

  if (!midi && !NetApp_HasEventListener())
  {
    (void)camera_switch_lens();
    return;
  }

  App_GetTelemetry(&g_press_telemetry);
  g_press_depth_mm = AS5311_Encoder_GetPushedInMm();
  g_press_tick = HAL_GetTick();
  g_press_valid = true;
  g_press_count++;   /* HTTP apps (iPhone) watch this in /tread.events */

  if (midi)
  {
    TreadMidi_QueueToolEvent(TREAD_MIDI_VALUE_BUTTON_MENU);
  }
}

/* Records one measurement: SysEx 0x62 in 0.01 mm, then CC16 in the Break
   Tread Tool's 0.25 mm units. Uses the depth at the last button press if
   it is recent, otherwise the depth now. */
static void App_RecordMeasurement(void)
{
  TreadSysEx_Measurement_t m;
  float depth_mm;

  if (g_press_valid && ((HAL_GetTick() - g_press_tick) < BUTTON_PRESS_HOLD_MS))
  {
    m.at_press = g_press_telemetry;
    depth_mm = g_press_depth_mm;
  }
  else
  {
    App_GetTelemetry(&m.at_press);
    depth_mm = AS5311_Encoder_GetPushedInMm();
  }

  g_press_valid = false;   /* one measurement per press */

  g_measurement_id = (uint16_t)((g_measurement_id + 1U) & 0x3FFFU);
  m.measurement_id = g_measurement_id;
  m.depth_cmm = App_RoundToInt(depth_mm * 100.0f);

  if ((m.depth_cmm >= 0) && (m.depth_cmm <= MEASUREMENT_MAX_CMM))
  {
    m.status = TREAD_SYSEX_MEAS_VALID;
    m.cc16_value = (uint8_t)((m.depth_cmm + 12) / 25);  /* nearest 0.25 mm */
  }
  else
  {
    m.status = TREAD_SYSEX_MEAS_OUT_OF_RANGE;
    m.cc16_value = TREAD_MIDI_VALUE_INVALID;
  }

  g_last_measurement = m;
  g_have_measurement = true;
  BoardIO_FlashStatus();

  if (tud_midi_mounted() && (g_measurement_count < MEASUREMENT_QUEUE_SIZE))
  {
    uint8_t tail = (uint8_t)((g_measurement_head + g_measurement_count) %
                             MEASUREMENT_QUEUE_SIZE);
    g_measurements[tail] = m;

    if (g_measurement_count == 0U)
    {
      g_measurement_wait_tick = HAL_GetTick();
    }

    g_measurement_count++;
  }
}

static void App_ServiceMeasurement(void)
{
  if (g_measurement_count == 0U)
  {
    return;
  }

  if (!tud_midi_mounted())
  {
    g_measurement_count = 0U;  /* nobody listening */
  }
  else if (TreadSysEx_SendMeasurement(&g_measurements[g_measurement_head]))
  {
    TreadMidi_QueueToolEvent(g_measurements[g_measurement_head].cc16_value);
    g_measurement_head = (uint8_t)((g_measurement_head + 1U) % MEASUREMENT_QUEUE_SIZE);
    g_measurement_count--;
    g_measurement_wait_tick = HAL_GetTick();
  }
  else if ((HAL_GetTick() - g_measurement_wait_tick) >= MIDI_EVENT_TIMEOUT_MS)
  {
    g_measurement_count = 0U;  /* MIDI mounted but not read: give up */
  }
}

static void App_ServiceStatus(void)
{
  if (BoardIO_CameraPowerFault())
  {
    BoardIO_SetStatusPattern(STATUS_PATTERN_FAULT);
  }
  else if (!tud_mounted())
  {
    BoardIO_SetStatusPattern(STATUS_PATTERN_NO_USB);
  }
  else if (!UvcHost_IsStreaming())
  {
    BoardIO_SetStatusPattern(STATUS_PATTERN_NO_CAMERA);
  }
  else
  {
    BoardIO_SetStatusPattern(STATUS_PATTERN_OK);
  }
}

/*--------------------------------------------------------------------+
 * Public interface
 *--------------------------------------------------------------------*/

void App_SelectCamera(BoardCamera_t camera)
{
  CameraLens_t lens = (camera == BOARD_CAMERA_SIDE) ? CAMERA_LENS_B : CAMERA_LENS_A;

  if ((g_capture_state == CAPTURE_STILL) || (g_capture_state == CAPTURE_FALLBACK))
  {
    g_pending_lens = lens;
    g_camera_change_pending = true;
    return;
  }

  g_camera_change_pending = false;
  App_ApplyLens(lens);
}

void App_SetTelemetryRateHz(uint8_t hz)
{
  g_telemetry_hz = (hz > 50U) ? 50U : hz;
}

uint16_t App_GetCaptureId(void)
{
  return g_capture_id;
}

uint32_t App_GetCaptureSeq(void)
{
  return g_capture_seq;
}

bool App_CaptureBusy(void)
{
  return (g_capture_state == CAPTURE_STILL) || (g_capture_state == CAPTURE_FALLBACK);
}

bool App_RequestStill(void)
{
  if ((g_capture_state != CAPTURE_IDLE) || g_still_requested)
  {
    return false;
  }

  g_still_requested = true;
  return true;
}

bool App_GetLastMeasurement(TreadSysEx_Measurement_t *measurement)
{
  if (g_have_measurement)
  {
    *measurement = g_last_measurement;
  }

  return g_have_measurement;
}

uint32_t App_GetButtonPressCount(void)
{
  return g_press_count;
}

bool App_ButtonAction(uint8_t action)
{
  switch (action)
  {
    case TREAD_MIDI_ACTION_SWITCH_LENS:
    {
      /* The other lens from the one active (or about to be, if a still is
         being taken). */
      CameraLens_t current = g_camera_change_pending ? g_pending_lens : camera_get_lens();

      App_SelectCamera((current == CAMERA_LENS_A) ? BOARD_CAMERA_SIDE : BOARD_CAMERA_FRONT);
      g_press_valid = false;
      return true;
    }

    case TREAD_MIDI_ACTION_TAKE_PICTURE:
      g_press_valid = false;
      return App_RequestStill();

    case TREAD_MIDI_ACTION_RECORD_DEPTH:
      App_RecordMeasurement();
      return true;

    default:
      return false;
  }
}

/* Linker script: NOLOAD sections outside AXI SRAM (see lwipopts.h). */
extern uint8_t __dtcm_bss_start[];
extern uint8_t __dtcm_bss_end[];
extern uint8_t __sramahb_bss_start[];
extern uint8_t __sramahb_bss_end[];

static void App_ZeroExtraRam(void)
{
  __HAL_RCC_SRAM1_CLK_ENABLE();
  __HAL_RCC_SRAM2_CLK_ENABLE();

  memset(__dtcm_bss_start, 0, (size_t)(__dtcm_bss_end - __dtcm_bss_start));
  memset(__sramahb_bss_start, 0, (size_t)(__sramahb_bss_end - __sramahb_bss_start));
}

void App_Init(void)
{
  App_ZeroExtraRam();
  BoardIO_Init();
  CameraLens_Init();

  /* Calibration storage, then the encoder constants it may hold. */
  NVM_Init();
  FlashStore_Init();

  uint32_t start = HAL_GetTick();

  while (!FlashStore_IsReady() && ((HAL_GetTick() - start) < FLASH_BOOT_SCAN_TIMEOUT_MS))
  {
    FlashStore_Service();
  }

  DeviceRecord_Apply();
  AS5311_Encoder_Init();
  g_last_seen_counts = AS5311_Encoder_GetCounts();
  g_position_stable_since_tick = HAL_GetTick();

  bool imu_ok = Imu_Init();

  FrameStore_Init();

  /* Phone/computer side: TinyUSB on USB_OTG_FS. */
  UsbDescriptors_Init();
  TreadMidi_Init();
  TreadSysEx_SetExtraCapabilities((uint16_t)(TREAD_SYSEX_CAP_CAMERA_BRIDGE |
                                             TREAD_SYSEX_CAP_FULL_RES_STILL |
                                             TREAD_SYSEX_CAP_EXT_LED_DIM |
                                             TREAD_SYSEX_CAP_DUAL_LENS |
                                             TREAD_SYSEX_CAP_BTN1_MEASUREMENT |
                                             TREAD_SYSEX_CAP_BUTTON_MENU |
                                             (imu_ok ? TREAD_SYSEX_CAP_IMU_PRESENT : 0U)));

  /* PM11/PM12 to OTG_FS (AF10). CubeMX's PCD MSP only enables the clock;
     TinyUSB, not HAL PCD, drives this port. VBUS sensing is off (PA9 is
     LSR_SUPPLY_EN on this board). */
  GPIO_InitTypeDef gpio = {0};
  gpio.Pin = USB_FS_DP_Pin | USB_FS_DM_Pin;
  gpio.Mode = GPIO_MODE_AF_PP;
  gpio.Pull = GPIO_NOPULL;
  gpio.Speed = GPIO_SPEED_FREQ_HIGH;
  gpio.Alternate = GPIO_AF10_OTG_FS;
  HAL_GPIO_Init(USB_FS_DP_GPIO_Port, &gpio);

  HAL_NVIC_SetPriority(OTG_FS_IRQn, 6U, 0U);

  /* Double-buffer the NCM bulk IN endpoint (EP2) TX FIFO: with a single
     64-byte packet in the FIFO every packet waited on its own TXFE
     interrupt, which capped the video link at about 4000 packets/s. */
  tud_configure_param_t dwc2_cfg = { .dwc2 = { .bm_double_buffered = (uint16_t)(1U << 2), .vbus_sensing = false } };
  (void)tud_configure(BOARD_TUD_RHPORT, TUD_CFGID_DWC2, &dwc2_cfg);

  tusb_rhport_init_t dev_init = { .role = TUSB_ROLE_DEVICE, .speed = TUSB_SPEED_FULL };
  (void)tusb_init(BOARD_TUD_RHPORT, &dev_init);

  NetApp_Init();

  /* Camera side: ST USB Host Library on USB_OTG_HS. */
  UvcHost_Init();
}

/*--------------------------------------------------------------------+
 * Main-loop timing (diagnostic, GET /looptime): worst-case time of each
 * service and of the whole loop since the last read, in microseconds.
 *--------------------------------------------------------------------*/
#define LT_N 15U
static const char *const g_lt_names[LT_N] = {
  "tud_task",
  "TreadMidi_Service",
  "NetApp_Service",
  "UvcHost_Service",
  "AS5311_Encoder_Update",
  "AutoRecalibrate_Service",
  "Imu_Service",
  "FlashStore_Service",
  "BoardIO_Service",
  "CameraLens_Service",
  "App_ServiceButton",
  "App_ServiceMeasurement",
  "App_ServiceCapture",
  "App_ServiceTelemetry",
  "App_ServiceStatus",
};
static uint32_t g_lt_max[LT_N];
static uint32_t g_lt_loop_max;
static uint64_t g_lt_loop_sum;
static uint32_t g_lt_loops;
static bool g_lt_on;

#define LT_RUN(i, call) do { uint32_t t0_ = DWT->CYCCNT; call; \
    uint32_t d_ = DWT->CYCCNT - t0_; if (d_ > g_lt_max[i]) g_lt_max[i] = d_; } while (0)

uint32_t App_FormatLoopTime(char *buf, uint32_t size)
{
  uint32_t mhz = SystemCoreClock / 1000000U;
  int n = snprintf(buf, size, "loops %lu  loop_avg_us %lu  loop_max_us %lu\n",
                   (unsigned long)g_lt_loops,
                   (unsigned long)(g_lt_loops ? (uint32_t)(g_lt_loop_sum / g_lt_loops) / mhz : 0U),
                   (unsigned long)(g_lt_loop_max / mhz));

  for (uint32_t i = 0U; (i < LT_N) && (n > 0) && ((uint32_t)n < size); i++)
  {
    n += snprintf(&buf[n], size - (uint32_t)n, "%-24s max_us %lu\n", g_lt_names[i],
                  (unsigned long)(g_lt_max[i] / mhz));
    g_lt_max[i] = 0U;
  }

  {
    static uint32_t last_cyc;
    uint32_t now = DWT->CYCCNT;
    uint32_t window = now - last_cyc;  /* < 7 s at 600 MHz */
    last_cyc = now;
    __disable_irq();
    uint32_t fs = g_lt_fs_cyc, fsn = g_lt_fs_n, hs = g_lt_hs_cyc, hsn = g_lt_hs_n;
    g_lt_fs_cyc = g_lt_fs_n = g_lt_hs_cyc = g_lt_hs_n = 0U;
    __enable_irq();
    if ((n > 0) && ((uint32_t)n < size))
    {
      n += snprintf(&buf[n], size - (uint32_t)n,
                    "window_ms %lu  fs_irq %lu calls %lu.%lu%% cpu  hs_irq %lu calls %lu.%lu%% cpu\n",
                    (unsigned long)(window / (mhz * 1000U)),
                    (unsigned long)fsn, (unsigned long)((uint64_t)fs * 100U / window),
                    (unsigned long)(((uint64_t)fs * 1000U / window) % 10U),
                    (unsigned long)hsn, (unsigned long)((uint64_t)hs * 100U / window),
                    (unsigned long)(((uint64_t)hs * 1000U / window) % 10U));
    }
  }

  g_lt_loop_max = 0U;
  g_lt_loop_sum = 0U;
  g_lt_loops = 0U;
  return ((n > 0) && ((uint32_t)n < size)) ? (uint32_t)n : 0U;
}

void App_Loop(void)
{
  if (!g_lt_on)
  {
    CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
    DWT->CYCCNT = 0U;
    DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
    g_lt_on = true;
  }

  uint32_t loop_t0 = DWT->CYCCNT;

  LT_RUN(0, tud_task());
  LT_RUN(1, TreadMidi_Service());
  LT_RUN(2, NetApp_Service());
  LT_RUN(3, UvcHost_Service());
  LT_RUN(4, AS5311_Encoder_Update());
  LT_RUN(5, AutoRecalibrate_Service());
  LT_RUN(6, Imu_Service());
  LT_RUN(7, FlashStore_Service());
  LT_RUN(8, BoardIO_Service());
  LT_RUN(9, CameraLens_Service());
  LT_RUN(10, App_ServiceButton());
  LT_RUN(11, App_ServiceMeasurement());
  LT_RUN(12, App_ServiceCapture());
  LT_RUN(13, App_ServiceTelemetry());
  LT_RUN(14, App_ServiceStatus());

  uint32_t loop_d = DWT->CYCCNT - loop_t0;
  if (loop_d > g_lt_loop_max) g_lt_loop_max = loop_d;
  g_lt_loop_sum += loop_d;
  g_lt_loops++;
}
