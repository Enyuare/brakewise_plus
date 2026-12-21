/**
  ******************************************************************************
  * @file    board_io.c
  * @brief   BrakeWise Plus board I/O (see board_io.h).
  ******************************************************************************
  *
  * Pin map (schematic WIP_V3_new_MCU_2_cameras / BrakeWise_Plus.ioc):
  *
  *   LED_PWM      PB10  TIM2_CH3  illumination LED 1, 20 kHz PWM, active LOW
  *   LED_PWM_2    PB11  TIM2_CH4  illumination LED 2, 20 kHz PWM, active LOW
  *                                 (Q1/Q2 AO3401A P-FET high-side switches from
  *                                 3.3 V, gate pulled up: LED on while the pin
  *                                 is low, so TIM2 CH3/CH4 use OCPolarity LOW)
  *   EXT_LED_EN   PM0   GPIO      external LED (Q3 low-side switch), 20 kHz
  *                                 interrupt-driven PWM off TIM2 (see below)
  *   CAM1_PWR_EN  PB12  GPIO      U17 TPS2553 enable, front camera 5 V
  *   CAM2_PWR_EN  PC12  GPIO      U18 TPS2553 enable, side camera 5 V
  *   CAM_SEL      PA12  GPIO      U11 TS3USB221 S: low = CAM1, high = CAM2
  *   CAM_MUX_OE_N PC10  GPIO      U11 /OE: high = disconnected
  *   VBUS_FAULT   PA10  input     U17/U18 /FAULT (open drain, R16 pull-up)
  *   CAM_SC       PC13  output    BTN1 pad J14: dual-lens SC (camera_lens.c)
  *   CAM_LENS_BTN PC14  input     BTN2 pad J18: lens button (camera_lens.c)
  *
  * Since 3.4.0 the board is fixed on camera 1 (CAM_SEL low, /OE low after
  * the power-on settle, CAM1_PWR_EN high, CAM2_PWR_EN low). The dual-lens
  * head on camera 1 switches lenses over SC instead.
  *   STATUS_LED   PB13  GPIO      D1
  *   LASER1_EN / LASER2_EN / LSR_SUPPLY_EN  held low - lasers unused
  */

#include "board_io.h"

#include "main.h"
#include "tim.h"

/* TIM2: counter at 10 MHz, 500 counts -> 20 kHz PWM. */
#define LED_PWM_COUNTER_HZ   10000000U
#define LED_PWM_PERIOD       500U

/* Illumination LED wiring. Boards with the LED rework (originally a
   per-board fix in 3.5.1): logical LED 1 — what the apps control via CC17
   and /led?ch=1 — drives LED_PWM_2 (PB11, TIM channel 4), and LED 2 drives
   LED_PWM (PB10, channel 3). Boards listed below (by 96-bit chip UID, the
   same digits as the USB serial "BTT-...") do not have the rework: their
   light is on LED_PWM (PB10), so LED 1 drives channel 3 there (fw 3.7.13). */
static const uint32_t k_no_led_rework_uids[][3] = {
  { 0x002D0058U, 0x3233510BU, 0x33333539U },  /* BTT-002D00583233510B33333539 "roadkill" */
};

static bool BoardIO_HasLedRework(void)
{
  volatile uint32_t const *uid = (volatile uint32_t const *)UID_BASE;

  for (size_t i = 0U; i < (sizeof(k_no_led_rework_uids) / sizeof(k_no_led_rework_uids[0])); i++)
  {
    if ((uid[0] == k_no_led_rework_uids[i][0]) && (uid[1] == k_no_led_rework_uids[i][1]) &&
        (uid[2] == k_no_led_rework_uids[i][2]))
    {
      return false;
    }
  }
  return true;
}

/* EXT_LED dimming. PM0 has no timer output, so TIM2 (already running the
   LED PWM at 20 kHz) raises two interrupts per period: update -> pin high,
   CC1 match -> pin low. Channel 1 has no pin; only its compare flag is used.
   0 % and 100 % switch the interrupts off and hold the pin. The handler runs
   at priority 4, above both USB stacks, and at 40k entries/s it stays in the
   I-cache, so the edges land within a fraction of a microsecond. If TIM2's global interrupt is ever
   enabled in CubeMX, delete the generated TIM2_IRQHandler (duplicate symbol). */
#define EXT_LED_IRQ_PRIORITY 4U

/* Brightness curve: percent -> duty as (percent/100)^2, so equal slider
   steps look like equal brightness steps (the eye is far from linear:
   with a linear map, 30-100 % all look nearly the same). 0 is off, 100 is
   fully on, and any non-zero setting gives at least LED_MIN_DUTY_COUNTS. */
#define LED_GAMMA_CORRECTION 1
#define LED_MIN_DUTY_COUNTS  2U

static uint32_t BoardIO_DutyCounts(uint8_t percent)
{
  if (percent == 0U)
  {
    return 0U;
  }
  if (percent >= 100U)
  {
    return LED_PWM_PERIOD;
  }
#if LED_GAMMA_CORRECTION
  uint32_t counts = (LED_PWM_PERIOD * (uint32_t)percent * percent + 5000U) / 10000U;
#else
  uint32_t counts = (LED_PWM_PERIOD * (uint32_t)percent) / 100U;
#endif
  return (counts < LED_MIN_DUTY_COUNTS) ? LED_MIN_DUTY_COUNTS : counts;
}

/* Camera switch timing. */
#define CAM_POWER_OFF_MS     150U  /* let VBUS bleed down so the old camera resets */
#define CAM_POWER_SETTLE_MS  200U  /* new camera boots before D+/D- are connected */

typedef enum
{
  CAM_STATE_IDLE = 0,
  CAM_STATE_POWER_OFF,
  CAM_STATE_POWER_ON
} CamState_t;

static uint8_t g_led_percent[2];
static uint8_t g_ext_led_percent;

static BoardCamera_t g_camera = BOARD_CAMERA_FRONT;
static BoardCamera_t g_camera_target = BOARD_CAMERA_FRONT;
static CamState_t g_cam_state = CAM_STATE_IDLE;
static uint32_t g_cam_state_tick;

static StatusPattern_t g_status_pattern = STATUS_PATTERN_NO_USB;
static uint32_t g_status_flash_until;

static void BoardIO_CameraPower(BoardCamera_t camera, bool on)
{
  if (camera == BOARD_CAMERA_FRONT)
  {
    HAL_GPIO_WritePin(CAM1_PWR_EN_GPIO_Port, CAM1_PWR_EN_Pin,
                      on ? GPIO_PIN_SET : GPIO_PIN_RESET);
  }
  else
  {
    HAL_GPIO_WritePin(CAM2_PWR_EN_GPIO_Port, CAM2_PWR_EN_Pin,
                      on ? GPIO_PIN_SET : GPIO_PIN_RESET);
  }
}

static void BoardIO_MuxEnable(bool enable)
{
  /* /OE is active low. */
  HAL_GPIO_WritePin(CAM_MUX_OE_N_GPIO_Port, CAM_MUX_OE_N_Pin,
                    enable ? GPIO_PIN_RESET : GPIO_PIN_SET);
}

static void BoardIO_MuxSelect(BoardCamera_t camera)
{
  HAL_GPIO_WritePin(CAM_SEL_GPIO_Port, CAM_SEL_Pin,
                    (camera == BOARD_CAMERA_SIDE) ? GPIO_PIN_SET : GPIO_PIN_RESET);
}

static void BoardIO_LasersOff(void)
{
  HAL_GPIO_WritePin(LASER1_EN_GPIO_Port, LASER1_EN_Pin, GPIO_PIN_RESET);
  HAL_GPIO_WritePin(LASER2_EN_GPIO_Port, LASER2_EN_Pin, GPIO_PIN_RESET);
  HAL_GPIO_WritePin(LSR_SUPPLY_EN_GPIO_Port, LSR_SUPPLY_EN_Pin, GPIO_PIN_RESET);
}

static uint32_t BoardIO_Tim2ClockHz(void)
{
  /* APB1 timers run at 2x PCLK1 whenever the APB1 prescaler is not 1. */
  uint32_t pclk1 = HAL_RCC_GetPCLK1Freq();
  uint32_t hclk = HAL_RCC_GetHCLKFreq();

  return (pclk1 == hclk) ? pclk1 : (2U * pclk1);
}

void BoardIO_Init(void)
{
  BoardIO_LasersOff();

  /* Illumination PWM. CubeMX leaves TIM2 free-running at full clock. */
  uint32_t prescaler = (BoardIO_Tim2ClockHz() / LED_PWM_COUNTER_HZ);
  prescaler = (prescaler > 0U) ? (prescaler - 1U) : 0U;

  __HAL_TIM_SET_PRESCALER(&htim2, prescaler);
  __HAL_TIM_SET_AUTORELOAD(&htim2, LED_PWM_PERIOD - 1U);
  __HAL_TIM_SET_COMPARE(&htim2, TIM_CHANNEL_3, 0U);
  __HAL_TIM_SET_COMPARE(&htim2, TIM_CHANNEL_4, 0U);
  HAL_TIM_GenerateEvent(&htim2, TIM_EVENTSOURCE_UPDATE);
  HAL_TIM_PWM_Start(&htim2, TIM_CHANNEL_3);
  HAL_TIM_PWM_Start(&htim2, TIM_CHANNEL_4);

  /* CC1 as a frozen compare with preload, so a new duty takes effect at the
     next period instead of cutting the current one short. */
  htim2.Instance->CCMR1 = (htim2.Instance->CCMR1 & ~(TIM_CCMR1_OC1M | TIM_CCMR1_CC1S)) |
                          TIM_CCMR1_OC1PE;
  htim2.Instance->DIER &= ~(TIM_DIER_UIE | TIM_DIER_CC1IE);
  HAL_NVIC_SetPriority(TIM2_IRQn, EXT_LED_IRQ_PRIORITY, 0U);
  HAL_NVIC_EnableIRQ(TIM2_IRQn);
  BoardIO_SetExtLedPercent(0U);

  /* Start on the front camera: mux off, select, power, then connect once
     the camera has had time to boot. */
  BoardIO_MuxEnable(false);
  BoardIO_CameraPower(BOARD_CAMERA_SIDE, false);
  BoardIO_MuxSelect(BOARD_CAMERA_FRONT);
  BoardIO_CameraPower(BOARD_CAMERA_FRONT, true);
  g_camera = BOARD_CAMERA_FRONT;
  g_camera_target = BOARD_CAMERA_FRONT;
  g_cam_state = CAM_STATE_POWER_ON;
  g_cam_state_tick = HAL_GetTick();
}

static void BoardIO_ServiceCamera(uint32_t now)
{
  switch (g_cam_state)
  {
    case CAM_STATE_POWER_OFF:
      if ((now - g_cam_state_tick) >= CAM_POWER_OFF_MS)
      {
        BoardIO_MuxSelect(g_camera_target);
        BoardIO_CameraPower(g_camera_target, true);
        g_camera = g_camera_target;
        g_cam_state = CAM_STATE_POWER_ON;
        g_cam_state_tick = now;
      }
      break;

    case CAM_STATE_POWER_ON:
      if ((now - g_cam_state_tick) >= CAM_POWER_SETTLE_MS)
      {
        BoardIO_MuxEnable(true);
        g_cam_state = CAM_STATE_IDLE;
      }
      break;

    case CAM_STATE_IDLE:
    default:
      if (g_camera_target != g_camera)
      {
        BoardIO_MuxEnable(false);
        BoardIO_CameraPower(g_camera, false);
        g_cam_state = CAM_STATE_POWER_OFF;
        g_cam_state_tick = now;
      }
      break;
  }
}

static void BoardIO_ServiceStatusLed(uint32_t now)
{
  bool on;

  if ((int32_t)(g_status_flash_until - now) > 0)
  {
    on = ((now / 50U) & 1U) != 0U;
  }
  else
  {
    switch (g_status_pattern)
    {
      case STATUS_PATTERN_OK:
        on = true;
        break;

      case STATUS_PATTERN_NO_CAMERA:
      {
        uint32_t phase = now % 1000U;
        on = (phase < 100U) || ((phase >= 200U) && (phase < 300U));
        break;
      }

      case STATUS_PATTERN_FAULT:
        on = ((now / 100U) & 1U) != 0U;
        break;

      case STATUS_PATTERN_NO_USB:
      default:
        on = ((now / 500U) & 1U) != 0U;
        break;
    }
  }

  HAL_GPIO_WritePin(STATUS_LED_GPIO_Port, STATUS_LED_Pin,
                    on ? GPIO_PIN_SET : GPIO_PIN_RESET);
}

void BoardIO_Service(void)
{
  uint32_t now = HAL_GetTick();

  BoardIO_LasersOff();
  BoardIO_ServiceCamera(now);
  BoardIO_ServiceStatusLed(now);
}

void BoardIO_SetLedPercent(BoardLed_t led, uint8_t percent)
{
  if (percent > 100U)
  {
    return;
  }

  /* Reworked boards: LED 1 drives the LED_PWM_2 pad on TIM channel 4 and
     LED 2 the LED_PWM pad on channel 3. Boards without the rework: LED 1 on
     channel 3 (LED_PWM, PB10), LED 2 on channel 4. */
  static int8_t s_rework = -1;
  if (s_rework < 0)
  {
    s_rework = BoardIO_HasLedRework() ? 1 : 0;
  }
  bool is_led2 = (led == BOARD_LED_PWM_2);
  bool on_ch3 = (s_rework != 0) ? is_led2 : !is_led2;
  uint32_t channel = on_ch3 ? TIM_CHANNEL_3 : TIM_CHANNEL_4;

  g_led_percent[(led == BOARD_LED_PWM_2) ? 1 : 0] = percent;
  __HAL_TIM_SET_COMPARE(&htim2, channel, BoardIO_DutyCounts(percent));
}

uint8_t BoardIO_GetLedPercent(BoardLed_t led)
{
  return g_led_percent[(led == BOARD_LED_PWM_2) ? 1 : 0];
}

void TIM2_IRQHandler(void)
{
  TIM_TypeDef *tim = TIM2;
  uint32_t sr = tim->SR & tim->DIER & (TIM_SR_UIF | TIM_SR_CC1IF);

  tim->SR = ~sr;  /* rc_w0: clear only the flags being handled */

  /* Both flags pending (very low duty or a late entry): the period start
     came first, so the pin ends low. */
  if ((sr & TIM_SR_UIF) != 0U)
  {
    EXT_LED_EN_GPIO_Port->BSRR = EXT_LED_EN_Pin;
  }
  if ((sr & TIM_SR_CC1IF) != 0U)
  {
    EXT_LED_EN_GPIO_Port->BSRR = (uint32_t)EXT_LED_EN_Pin << 16;
  }
}

void BoardIO_SetExtLedPercent(uint8_t percent)
{
  if (percent > 100U)
  {
    percent = 100U;
  }

  TIM_TypeDef *tim = htim2.Instance;
  g_ext_led_percent = percent;

  if ((percent == 0U) || (percent == 100U))
  {
    tim->DIER &= ~(TIM_DIER_UIE | TIM_DIER_CC1IE);
    HAL_GPIO_WritePin(EXT_LED_EN_GPIO_Port, EXT_LED_EN_Pin,
                      (percent != 0U) ? GPIO_PIN_SET : GPIO_PIN_RESET);
    return;
  }

  tim->CCR1 = BoardIO_DutyCounts(percent);

  if ((tim->DIER & TIM_DIER_UIE) == 0U)
  {
    /* Coming from a steady state: start cleanly at the next period. */
    tim->SR = ~(TIM_SR_UIF | TIM_SR_CC1IF);
    tim->DIER |= TIM_DIER_UIE | TIM_DIER_CC1IE;
  }
}

uint8_t BoardIO_GetExtLedPercent(void)
{
  return g_ext_led_percent;
}

void BoardIO_SetExtLed(bool on)
{
  BoardIO_SetExtLedPercent(on ? 100U : 0U);
}

bool BoardIO_GetExtLed(void)
{
  return g_ext_led_percent != 0U;
}

BoardCamera_t BoardIO_GetCamera(void)
{
  return g_camera_target;
}

void BoardIO_RestartCamera(void)
{
  if (g_cam_state == CAM_STATE_IDLE)
  {
    /* Same sequence as a camera switch, back to the same camera. */
    BoardIO_MuxEnable(false);
    BoardIO_CameraPower(g_camera, false);
    g_cam_state = CAM_STATE_POWER_OFF;
    g_cam_state_tick = HAL_GetTick();
  }
}

bool BoardIO_CameraSwitchInProgress(void)
{
  return (g_cam_state != CAM_STATE_IDLE) || (g_camera_target != g_camera);
}

bool BoardIO_CameraPowerFault(void)
{
  return HAL_GPIO_ReadPin(VBUS_FAULT_GPIO_Port, VBUS_FAULT_Pin) == GPIO_PIN_RESET;
}

void BoardIO_SetStatusPattern(StatusPattern_t pattern)
{
  g_status_pattern = pattern;
}

void BoardIO_FlashStatus(void)
{
  g_status_flash_until = HAL_GetTick() + 400U;
}
