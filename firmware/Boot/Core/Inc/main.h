/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * @file           : main.h
  * @brief          : Header for main.c file.
  *                   This file contains the common defines of the application.
  ******************************************************************************
  * @attention
  *
  * Copyright (c) 2026 STMicroelectronics.
  * All rights reserved.
  *
  * This software is licensed under terms that can be found in the LICENSE file
  * in the root directory of this software component.
  * If no LICENSE file comes with this software, it is provided AS-IS.
  *
  ******************************************************************************
  */
/* USER CODE END Header */

/* Define to prevent recursive inclusion -------------------------------------*/
#ifndef __MAIN_H
#define __MAIN_H

#ifdef __cplusplus
extern "C" {
#endif

/* Includes ------------------------------------------------------------------*/
#include "stm32h7rsxx_hal.h"

/* Private includes ----------------------------------------------------------*/
/* USER CODE BEGIN Includes */

/* USER CODE END Includes */

/* Exported types ------------------------------------------------------------*/
/* USER CODE BEGIN ET */

/* USER CODE END ET */

/* Exported constants --------------------------------------------------------*/
/* USER CODE BEGIN EC */

/* USER CODE END EC */

/* Exported macro ------------------------------------------------------------*/
/* USER CODE BEGIN EM */

/* USER CODE END EM */

/* Exported functions prototypes ---------------------------------------------*/
void Error_Handler(void);

/* USER CODE BEGIN EFP */

/* USER CODE END EFP */

/* Private defines -----------------------------------------------------------*/
#define MEAS_BTN1_NOP_Pin GPIO_PIN_13
#define MEAS_BTN1_NOP_GPIO_Port GPIOC
#define MEAS_BTN1_NOP_EXTI_IRQn EXTI13_IRQn
#define MEAS_BTN2_NOP_Pin GPIO_PIN_14
#define MEAS_BTN2_NOP_GPIO_Port GPIOC
#define MEAS_BTN2_NOP_EXTI_IRQn EXTI14_IRQn
#define TREAD_A_Pin GPIO_PIN_0
#define TREAD_A_GPIO_Port GPIOA
#define TREAD_B_Pin GPIO_PIN_1
#define TREAD_B_GPIO_Port GPIOA
#define IMU_INT1_Pin GPIO_PIN_3
#define IMU_INT1_GPIO_Port GPIOA
#define IMU_INT1_EXTI_IRQn EXTI3_IRQn
#define IMU_CS_Pin GPIO_PIN_4
#define IMU_CS_GPIO_Port GPIOA
#define IMU_SCK_Pin GPIO_PIN_5
#define IMU_SCK_GPIO_Port GPIOA
#define IMU_MISO_Pin GPIO_PIN_6
#define IMU_MISO_GPIO_Port GPIOA
#define IMU_MOSI_Pin GPIO_PIN_7
#define IMU_MOSI_GPIO_Port GPIOA
#define XSPI_IO2_Pin GPIO_PIN_2
#define XSPI_IO2_GPIO_Port GPIOP
#define XSPI_IO3_Pin GPIO_PIN_3
#define XSPI_IO3_GPIO_Port GPIOP
#define XSPI_CLK_Pin GPIO_PIN_4
#define XSPI_CLK_GPIO_Port GPIOO
#define XSPI_IO0_Pin GPIO_PIN_0
#define XSPI_IO0_GPIO_Port GPIOP
#define OLED_CS_Pin GPIO_PIN_7
#define OLED_CS_GPIO_Port GPIOP
#define XSPI_IO1_Pin GPIO_PIN_1
#define XSPI_IO1_GPIO_Port GPIOP
#define XSPI_NCS_Pin GPIO_PIN_0
#define XSPI_NCS_GPIO_Port GPIOO
#define LED_PWM_Pin GPIO_PIN_10
#define LED_PWM_GPIO_Port GPIOB
#define LED_PWM_2_Pin GPIO_PIN_11
#define LED_PWM_2_GPIO_Port GPIOB
#define CAM1_PWR_EN_Pin GPIO_PIN_12
#define CAM1_PWR_EN_GPIO_Port GPIOB
#define STATUS_LED_Pin GPIO_PIN_13
#define STATUS_LED_GPIO_Port GPIOB
#define LASER1_EN_Pin GPIO_PIN_8
#define LASER1_EN_GPIO_Port GPIOA
#define LSR_SUPPLY_EN_Pin GPIO_PIN_9
#define LSR_SUPPLY_EN_GPIO_Port GPIOA
#define VBUS_FAULT_Pin GPIO_PIN_10
#define VBUS_FAULT_GPIO_Port GPIOA
#define LASER2_EN_Pin GPIO_PIN_11
#define LASER2_EN_GPIO_Port GPIOA
#define CAM_SEL_Pin GPIO_PIN_12
#define CAM_SEL_GPIO_Port GPIOA
#define LSR_PG_Pin GPIO_PIN_15
#define LSR_PG_GPIO_Port GPIOA
#define CAM_MUX_OE_N_Pin GPIO_PIN_10
#define CAM_MUX_OE_N_GPIO_Port GPIOC
#define LSR_FAULT_Pin GPIO_PIN_11
#define LSR_FAULT_GPIO_Port GPIOC
#define CAM2_PWR_EN_Pin GPIO_PIN_12
#define CAM2_PWR_EN_GPIO_Port GPIOC
#define EXT_LED_EN_Pin GPIO_PIN_0
#define EXT_LED_EN_GPIO_Port GPIOM
#define USB_HS_DM_Pin GPIO_PIN_5
#define USB_HS_DM_GPIO_Port GPIOM
#define USB_HS_DP_Pin GPIO_PIN_6
#define USB_HS_DP_GPIO_Port GPIOM
#define USB_FS_DM_Pin GPIO_PIN_12
#define USB_FS_DM_GPIO_Port GPIOM
#define USB_FS_DP_Pin GPIO_PIN_11
#define USB_FS_DP_GPIO_Port GPIOM
#define OLED_SCK_Pin GPIO_PIN_3
#define OLED_SCK_GPIO_Port GPIOB
#define OLED_MOSI_Pin GPIO_PIN_5
#define OLED_MOSI_GPIO_Port GPIOB
#define OLED_RST_Pin GPIO_PIN_8
#define OLED_RST_GPIO_Port GPIOB
#define OLED_DC_Pin GPIO_PIN_9
#define OLED_DC_GPIO_Port GPIOB

/* USER CODE BEGIN Private defines */

/* USER CODE END Private defines */

#ifdef __cplusplus
}
#endif

#endif /* __MAIN_H */
