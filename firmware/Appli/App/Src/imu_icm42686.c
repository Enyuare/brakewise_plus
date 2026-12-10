/**
  ******************************************************************************
  * @file    imu_icm42686.c
  * @brief   Minimal TDK ICM-42686-P driver (see imu_icm42686.h).
  ******************************************************************************
  *
  * Register map: ICM-42686-P datasheet DS-000347, user bank 0.
  * SPI mode 3, MSB first; bit 7 of the first byte = 1 for a read.
  */

#include "imu_icm42686.h"

#include "main.h"
#include "spi.h"

#define REG_DEVICE_CONFIG   0x11U
#define REG_ACCEL_DATA_X1   0x1FU  /* X1 X0 Y1 Y0 Z1 Z0, then gyro the same */
#define REG_PWR_MGMT0       0x4EU
#define REG_GYRO_CONFIG0    0x4FU
#define REG_ACCEL_CONFIG0   0x50U
#define REG_WHO_AM_I        0x75U
#define REG_BANK_SEL        0x76U

#define WHO_AM_I_ICM42686   0x44U

/* FS_SEL 011 (+/-4 g, +/-500 dps), ODR 1000 (100 Hz). */
#define GYRO_CONFIG0_VALUE  0x68U
#define ACCEL_CONFIG0_VALUE 0x68U
/* Gyro + accel in low-noise mode, temperature sensor on. */
#define PWR_MGMT0_VALUE     0x0FU

#define IMU_POLL_MS         10U
#define SPI_TIMEOUT_MS      5U

static bool g_present;
static uint8_t g_who_am_i;
static ImuSample_t g_latest;
static uint32_t g_last_poll;

static void Imu_Select(bool select)
{
  HAL_GPIO_WritePin(IMU_CS_GPIO_Port, IMU_CS_Pin,
                    select ? GPIO_PIN_RESET : GPIO_PIN_SET);
}

static bool Imu_Read(uint8_t reg, uint8_t *data, uint16_t length)
{
  uint8_t address = (uint8_t)(reg | 0x80U);
  bool ok;

  Imu_Select(true);
  ok = (HAL_SPI_Transmit(&hspi6, &address, 1U, SPI_TIMEOUT_MS) == HAL_OK) &&
       (HAL_SPI_Receive(&hspi6, data, length, SPI_TIMEOUT_MS) == HAL_OK);
  Imu_Select(false);

  return ok;
}

static bool Imu_Write(uint8_t reg, uint8_t value)
{
  uint8_t frame[2] = { (uint8_t)(reg & 0x7FU), value };
  bool ok;

  Imu_Select(true);
  ok = (HAL_SPI_Transmit(&hspi6, frame, 2U, SPI_TIMEOUT_MS) == HAL_OK);
  Imu_Select(false);

  return ok;
}

bool Imu_Init(void)
{
  g_present = false;
  g_latest.valid = false;

  Imu_Select(false);
  HAL_Delay(2U);

  /* Soft reset, then wait the datasheet's 1 ms. */
  (void)Imu_Write(REG_BANK_SEL, 0x00U);
  (void)Imu_Write(REG_DEVICE_CONFIG, 0x01U);
  HAL_Delay(2U);

  if (!Imu_Read(REG_WHO_AM_I, &g_who_am_i, 1U))
  {
    return false;
  }

  /*
   * Accept the ICM-42686-P ID. Any other non-blank answer is still treated
   * as present (pin-compatible ICM-426xx parts share this register map), so
   * the app gets data and can see the reported ID.
   */
  if ((g_who_am_i == 0x00U) || (g_who_am_i == 0xFFU))
  {
    return false;
  }

  (void)Imu_Write(REG_BANK_SEL, 0x00U);
  (void)Imu_Write(REG_GYRO_CONFIG0, GYRO_CONFIG0_VALUE);
  (void)Imu_Write(REG_ACCEL_CONFIG0, ACCEL_CONFIG0_VALUE);
  (void)Imu_Write(REG_PWR_MGMT0, PWR_MGMT0_VALUE);

  /* Gyro start-up time before the first valid sample. */
  HAL_Delay(50U);

  g_present = true;
  return true;
}

bool Imu_IsPresent(void)
{
  return g_present;
}

uint8_t Imu_GetWhoAmI(void)
{
  return g_who_am_i;
}

void Imu_Service(void)
{
  if (!g_present)
  {
    return;
  }

  uint32_t now = HAL_GetTick();

  if ((now - g_last_poll) < IMU_POLL_MS)
  {
    return;
  }

  g_last_poll = now;

  uint8_t raw[12];

  if (!Imu_Read(REG_ACCEL_DATA_X1, raw, sizeof(raw)))
  {
    g_latest.valid = false;
    return;
  }

  for (uint8_t i = 0U; i < 3U; i++)
  {
    g_latest.accel[i] = (int16_t)(((uint16_t)raw[2U * i] << 8) | raw[2U * i + 1U]);
    g_latest.gyro[i] = (int16_t)(((uint16_t)raw[6U + 2U * i] << 8) | raw[6U + 2U * i + 1U]);
  }

  /* -32768 on every axis means "no data yet" on the 426xx family. */
  g_latest.valid = (g_latest.accel[0] != INT16_MIN);
}

ImuSample_t Imu_GetLatest(void)
{
  return g_latest;
}
