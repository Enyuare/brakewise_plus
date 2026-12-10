# BrakeWise Plus V3 — STM32H7S3V8T6 pinout

Source: `BrakeWise_Plus.ioc` (Appli context) and schematic
`WIP_V3_new_MCU_2_cameras`. Firmware 3.4.2.

## Dual-lens camera head (3.4.0)

| Pin  | Label          | Mode                                   | Pad            | Function |
|------|----------------|----------------------------------------|----------------|----------|
| PC13 | `CAM_SC`       | Output push-pull, low speed, boots HIGH | BTN1 pad (J14) | SC to the camera head (1k series + 100 nF to GND on the board). The head reads SC as its own lens push-button, active low (measured 2026-12-07). Button mode (default): idle HIGH, LOW while BTN2 is held (at least 500 ms) = one lens switch. Level and pulse modes are compile-time options (`camera_lens.h`). |
| PC14 | `CAM_LENS_BTN` | Input, internal pull-up                | BTN2 pad (J18) | Lens switch button. The button shorts the pad to GND, so pressed = LOW (1k series + 100 nF to GND on the board). 25 ms debounce, 300 ms lockout between switches. |

PC13 and PC14 are backup-domain pins (PC14 = OSC32_IN). There is no LSE
crystal: LSE is disabled in the .ioc, and `main.c` (USER CODE SysInit) turns
it off at boot if it is still set in the backup domain. Both pins stay at
low speed.

Before 3.4.0 these pads were `MEAS_BTN1` (PC13, depth measurement) and
`MEAS_BTN2` (PC14, unused), both EXTI inputs.

## Camera USB path (fixed on camera 1)

| Pin  | Label          | Level  | Function |
|------|----------------|--------|----------|
| PA12 | `CAM_SEL`      | LOW    | U11 TS3USB221 select: LOW = CAM1 |
| PC10 | `CAM_MUX_OE_N` | LOW    | U11 /OE: LOW = connected. Held HIGH for ~350 ms at power-on while the camera boots. |
| PB12 | `CAM1_PWR_EN`  | HIGH   | U17 TPS2553, CAM1 5 V |
| PC12 | `CAM2_PWR_EN`  | LOW    | U18 TPS2553, CAM2 5 V (unused) |
| PA10 | `VBUS_FAULT`   | input  | U17/U18 /FAULT (open drain, R16 pull-up) |
| PM5 / PM6 | `USB_HS_DM` / `USB_HS_DP` | OTG_HS | Camera (UVC host, internal PHY) |

## Everything else

| Pin  | Label           | Mode / peripheral   | Function |
|------|-----------------|---------------------|----------|
| PA0  | `TREAD_A`       | TIM5_CH1 encoder    | AS5311 A |
| PA1  | `TREAD_B`       | TIM5_CH2 encoder    | AS5311 B |
| PA3  | `IMU_INT1`      | EXTI3 rising        | ICM-42686-P INT1 |
| PA4  | `IMU_CS`        | Output              | IMU chip select |
| PA5  | `IMU_SCK`       | SPI6_SCK            | IMU |
| PA6  | `IMU_MISO`      | SPI6_MISO           | IMU |
| PA7  | `IMU_MOSI`      | SPI6_MOSI           | IMU |
| PA8  | `LASER1_EN`     | Output, held LOW    | Lasers unused |
| PA9  | `LSR_SUPPLY_EN` | Output, held LOW    | Lasers unused |
| PA11 | `LASER2_EN`     | Output, held LOW    | Lasers unused |
| PA13 | SWDIO           | Serial wire         | Debug (J1 Tag-Connect pin 2) |
| PA14 | SWCLK           | Serial wire         | Debug (J1 Tag-Connect pin 4) |
| PA15 | `LSR_PG`        | Input               | Laser supply power-good |
| PB3  | `OLED_SCK`      | SPI1_SCK            | OLED |
| PB5  | `OLED_MOSI`     | SPI1_MOSI           | OLED |
| PB8  | `OLED_RST`      | Output              | OLED |
| PB9  | `OLED_DC`       | Output              | OLED |
| PB10 | `LED_PWM`       | TIM2_CH3, 20 kHz    | Illumination LED 1 |
| PB11 | `LED_PWM_2`     | TIM2_CH4, 20 kHz    | Illumination LED 2 |
| PB13 | `STATUS_LED`    | Output              | D1 status LED |
| PC11 | `LSR_FAULT`     | Input               | Laser supply fault |
| PH0  | OSC_IN          | HSE digital bypass  | External clock |
| PM0  | `EXT_LED_EN`    | Output, IRQ PWM     | External LED (Q3) |
| PM11 / PM12 | `USB_FS_DP` / `USB_FS_DM` | OTG_FS device | Phone/computer (TinyUSB: CDC-NCM + MIDI) |
| PO0  | `XSPI_NCS`      | XSPI1 NCS1          | MX25L3233F |
| PO4  | `XSPI_CLK`      | XSPI1 CLK           | MX25L3233F |
| PP0–PP3 | `XSPI_IO0`–`XSPI_IO3` | XSPI1 IO0–3 | MX25L3233F (1-line mode in firmware) |
| PP7  | `OLED_CS`       | Output              | OLED |
