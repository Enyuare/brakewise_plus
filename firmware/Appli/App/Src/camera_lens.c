/**
  ******************************************************************************
  * @file    camera_lens.c
  * @brief   Dual-lens camera head: SC lens select, button, event log
  *          (see camera_lens.h).
  ******************************************************************************
  */

#include "camera_lens.h"

#include "frame_store.h"
#include "main.h"
#include "uvc_host.h"

#include <stdio.h>

#if (SC_MODE != SC_MODE_LEVEL) && (SC_MODE != SC_MODE_PULSE) && (SC_MODE != SC_MODE_BUTTON)
#error "SC_MODE must be SC_MODE_LEVEL, SC_MODE_PULSE or SC_MODE_BUTTON"
#endif

/* SC levels for the pulsed modes: idle, and active during a switch. */
#if SC_MODE == SC_MODE_BUTTON
#define SC_IDLE_HIGH    true    /* released */
#else
#define SC_IDLE_HIGH    false
#endif

#if (SC_MODE == SC_MODE_PULSE) && (SC_PULSE_MS >= SC_SWITCH_LOCKOUT_MS)
#error "SC_PULSE_MS must be shorter than SC_SWITCH_LOCKOUT_MS"
#endif

#define CAMLOG_SIZE  64U   /* power of two */

typedef struct
{
  uint32_t tick;
  uint32_t arg;
  uint8_t event;
} CamLogEntry_t;

static CamLogEntry_t g_log[CAMLOG_SIZE];
static volatile uint32_t g_log_count;   /* total ever written */

static CameraLens_t g_lens = CAMERA_LENS_A;
static bool g_have_switched;
static uint32_t g_last_switch_tick;
static volatile bool g_switch_waiting_frame;
static volatile uint32_t g_last_switch_ms;

/* Button debounce (PC14, pressed = low) */
static bool g_btn_raw_pressed;
static bool g_btn_stable_pressed;
static uint32_t g_btn_raw_since;
static bool g_btn_press_pending;  /* taken by CameraLens_TakeButtonPress() */

#if SC_MODE != SC_MODE_LEVEL
static bool g_pulse_active;
static uint32_t g_pulse_start;
#endif

static const char *const g_event_names[] = {
  "button press",
  "switch request",
  "switch ignored (lockout)",
  "SC high",
  "SC low",
  "USB disconnect",
  "USB connect",
  "USB enumerated",
  "USB error",
  "stream start",
  "first frame",
};

static bool CameraLens_ButtonDown(void)
{
  return HAL_GPIO_ReadPin(CAM_LENS_BTN_GPIO_Port, CAM_LENS_BTN_Pin) == GPIO_PIN_RESET;
}

static void CameraLens_SetSc(bool high)
{
  HAL_GPIO_WritePin(CAM_SC_GPIO_Port, CAM_SC_Pin, high ? GPIO_PIN_SET : GPIO_PIN_RESET);
  CamLog_Event(high ? CAMLOG_SC_HIGH : CAMLOG_SC_LOW, (uint32_t)g_lens);
}

void CamLog_Event(CamLogEvent_t event, uint32_t arg)
{
  uint32_t primask = __get_PRIMASK();
  __disable_irq();

  uint32_t now = HAL_GetTick();
  CamLogEntry_t *e = &g_log[g_log_count & (CAMLOG_SIZE - 1U)];
  e->tick = now;
  e->arg = arg;
  e->event = (uint8_t)event;
  g_log_count++;

  if ((event == CAMLOG_FIRST_FRAME) && g_switch_waiting_frame)
  {
    g_switch_waiting_frame = false;
    g_last_switch_ms = now - g_last_switch_tick;
  }

  __set_PRIMASK(primask);
}

void CameraLens_Init(void)
{
  g_lens = CAMERA_LENS_A;
#if SC_MODE == SC_MODE_LEVEL
  HAL_GPIO_WritePin(CAM_SC_GPIO_Port, CAM_SC_Pin, GPIO_PIN_RESET);
#else
  HAL_GPIO_WritePin(CAM_SC_GPIO_Port, CAM_SC_Pin,
                    SC_IDLE_HIGH ? GPIO_PIN_SET : GPIO_PIN_RESET);
#endif

  /* A button held at boot is not a press. */
  g_btn_raw_pressed = CameraLens_ButtonDown();
  g_btn_stable_pressed = g_btn_raw_pressed;
  g_btn_raw_since = HAL_GetTick();
}

static bool CameraLens_DoSwitch(bool from_button)
{
  uint32_t now = HAL_GetTick();
  bool busy = (g_have_switched && ((now - g_last_switch_tick) < SC_SWITCH_LOCKOUT_MS));

#if SC_MODE != SC_MODE_LEVEL
  busy = busy || g_pulse_active;   /* the previous "press" is still going */
#endif

  if (busy)
  {
    CamLog_Event(CAMLOG_SWITCH_LOCKED_OUT, now - g_last_switch_tick);
    return false;
  }

  g_have_switched = true;
  g_last_switch_tick = now;
  g_last_switch_ms = 0U;
  g_switch_waiting_frame = true;
  g_lens = (g_lens == CAMERA_LENS_A) ? CAMERA_LENS_B : CAMERA_LENS_A;

  /* The old lens's last frame must not be served as the new one. */
  FrameStore_InvalidateLatest();
  /* If the camera stays attached, time the next frame; if it re-enumerates
     instead, the disconnect clears this and stream start re-arms it. */
  UvcHost_MarkNextFrame();

#if SC_MODE == SC_MODE_LEVEL
  CameraLens_SetSc(g_lens == CAMERA_LENS_B);
#else
  CameraLens_SetSc(!SC_IDLE_HIGH);
  g_pulse_active = true;
  g_pulse_start = now;
#endif
  (void)from_button;

  return true;
}

bool CameraLens_TakeButtonPress(void)
{
  bool pressed = g_btn_press_pending;

  g_btn_press_pending = false;
  return pressed;
}

bool camera_switch_lens(void)
{
  CamLog_Event(CAMLOG_SWITCH_REQUEST, (uint32_t)g_lens);
  return CameraLens_DoSwitch(false);
}

bool camera_select_lens(CameraLens_t lens)
{
  if (lens == g_lens)
  {
    return true;
  }

  return camera_switch_lens();
}

CameraLens_t camera_get_lens(void)
{
  return g_lens;
}

uint32_t CameraLens_LastSwitchMs(void)
{
  return g_last_switch_ms;
}

void CameraLens_Service(void)
{
  uint32_t now = HAL_GetTick();

#if SC_MODE != SC_MODE_LEVEL
  /* End the pulse after SC_PULSE_MS. */
  if (g_pulse_active && ((now - g_pulse_start) >= SC_PULSE_MS))
  {
    g_pulse_active = false;
    CameraLens_SetSc(SC_IDLE_HIGH);
  }
#endif

  /* Debounce: the level must hold for SC_BUTTON_DEBOUNCE_MS. A press is a
     stable high -> low change (falling edge). */
  bool raw = CameraLens_ButtonDown();

  if (raw != g_btn_raw_pressed)
  {
    g_btn_raw_pressed = raw;
    g_btn_raw_since = now;
  }
  else if ((raw != g_btn_stable_pressed) &&
           ((now - g_btn_raw_since) >= SC_BUTTON_DEBOUNCE_MS))
  {
    g_btn_stable_pressed = raw;

    if (raw)
    {
      /* Since 3.5.0 the press does not switch lenses by itself: the app
         asks the user what to do (app_main.c, CC16 = 121). */
      CamLog_Event(CAMLOG_BUTTON_PRESS, (uint32_t)g_lens);
      g_btn_press_pending = true;
    }
  }
}

size_t CamLog_Format(char *out, size_t size)
{
  if (size == 0U)
  {
    return 0U;
  }

  size_t len = 0U;
  int n;

#define CAMLOG_APPEND(...)                                              \
  do {                                                                  \
    n = snprintf(&out[len], size - len, __VA_ARGS__);                   \
    if (n < 0) { out[len] = '\0'; return len; }                         \
    len += ((size_t)n < (size - len)) ? (size_t)n : (size - len - 1U);  \
  } while (0)

  CAMLOG_APPEND("lens=%c sc_mode=%s sc_pin=%u now_ms=%lu last_switch_to_first_frame_ms=%lu\n",
                (g_lens == CAMERA_LENS_B) ? 'B' : 'A',
                (SC_MODE == SC_MODE_BUTTON) ? "button" :
                (SC_MODE == SC_MODE_PULSE) ? "pulse" : "level",
                (HAL_GPIO_ReadPin(CAM_SC_GPIO_Port, CAM_SC_Pin) == GPIO_PIN_SET) ? 1U : 0U,
                (unsigned long)HAL_GetTick(), (unsigned long)g_last_switch_ms);
  CAMLOG_APPEND("    t_ms  +ms_since_press  event\n");

  /* Snapshot the indices; an interrupt may add entries while formatting. */
  uint32_t count = g_log_count;
  uint32_t first = (count > CAMLOG_SIZE) ? (count - CAMLOG_SIZE) : 0U;
  uint32_t ref_tick = 0U;
  bool have_ref = false;

  for (uint32_t i = first; i < count; i++)
  {
    CamLogEntry_t e;
    uint32_t primask = __get_PRIMASK();
    __disable_irq();
    e = g_log[i & (CAMLOG_SIZE - 1U)];
    __set_PRIMASK(primask);

    if ((e.event == CAMLOG_BUTTON_PRESS) || (e.event == CAMLOG_SWITCH_REQUEST))
    {
      ref_tick = e.tick;
      have_ref = true;
    }

    const char *name = (e.event < (sizeof(g_event_names) / sizeof(g_event_names[0])))
                       ? g_event_names[e.event] : "?";

    if (have_ref)
    {
      CAMLOG_APPEND("%8lu  %15lu  %s", (unsigned long)e.tick,
                    (unsigned long)(e.tick - ref_tick), name);
    }
    else
    {
      CAMLOG_APPEND("%8lu  %15s  %s", (unsigned long)e.tick, "-", name);
    }

    switch (e.event)
    {
      case CAMLOG_BUTTON_PRESS:
      case CAMLOG_SWITCH_REQUEST:
        CAMLOG_APPEND(" (from lens %c)\n", (e.arg == (uint32_t)CAMERA_LENS_B) ? 'B' : 'A');
        break;
      case CAMLOG_SC_HIGH:
      case CAMLOG_SC_LOW:
        CAMLOG_APPEND(" (lens %c)\n", (e.arg == (uint32_t)CAMERA_LENS_B) ? 'B' : 'A');
        break;
      case CAMLOG_SWITCH_LOCKED_OUT:
        CAMLOG_APPEND(" (%lu ms after last switch)\n", (unsigned long)e.arg);
        break;
      case CAMLOG_USB_ERROR:
        if (e.arg > 100U)
        {
          CAMLOG_APPEND(" (stuck: camera power-cycle %lu)\n", (unsigned long)(e.arg - 100U));
        }
        else
        {
          CAMLOG_APPEND(" (%s)\n", (e.arg == 1U) ? "enumeration failed" : "not a usable UVC camera");
        }
        break;
      case CAMLOG_USB_ENUMERATED:
        CAMLOG_APPEND(" (%04lX:%04lX)\n", (unsigned long)(e.arg >> 16),
                      (unsigned long)(e.arg & 0xFFFFU));
        break;
      case CAMLOG_STREAM_START:
      case CAMLOG_FIRST_FRAME:
        CAMLOG_APPEND(" (%lux%lu)\n", (unsigned long)(e.arg >> 16),
                      (unsigned long)(e.arg & 0xFFFFU));
        break;
      default:
        CAMLOG_APPEND("\n");
        break;
    }
  }

#undef CAMLOG_APPEND
  return len;
}
