/**
  ******************************************************************************
  * @file    imu_icm42686.h
  * @brief   Minimal TDK ICM-42686-P driver (SPI6, IMU_CS = PA4).
  ******************************************************************************
  *
  * Configured for +/-4 g and +/-500 dps at 100 Hz output data rate, low-noise
  * mode. Raw counts are reported to the app unchanged:
  *   accel: 8192 LSB/g      gyro: 65.5 LSB/(deg/s)
  */

#ifndef IMU_ICM42686_H
#define IMU_ICM42686_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define IMU_ACCEL_LSB_PER_G     8192.0f
#define IMU_GYRO_LSB_PER_DPS    65.5f

typedef struct
{
  int16_t accel[3];
  int16_t gyro[3];
  bool valid;
} ImuSample_t;

/** Probes WHO_AM_I and configures the sensor. Returns true if it answered. */
bool Imu_Init(void);
bool Imu_IsPresent(void);
uint8_t Imu_GetWhoAmI(void);

/** Reads the latest sample (polls the sensor at most every 10 ms). */
void Imu_Service(void);
ImuSample_t Imu_GetLatest(void);

#ifdef __cplusplus
}
#endif

#endif /* IMU_ICM42686_H */
