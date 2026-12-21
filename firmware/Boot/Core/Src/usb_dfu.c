/**
 * Bootloader USB update mode (USB DFU 1.1), see usb_dfu.h.
 *
 * Runs before the external flash is memory-mapped, so the ExtMem manager
 * still talks to the MX25L3233F in indirect mode (erase, write, read).
 */
#include "usb_dfu.h"

#include "main.h"
#include "stm32_extmem.h"
#include "stm32_extmem_conf.h"
#include "tusb.h"

#include <string.h>

#define DFU_VID              0xCAFEU
#define DFU_PID              0x4003U      /* the application is cafe:4001 */
#define DFU_SECTOR_SIZE      4096U        /* MX25L3233F erase sector */
#define DFU_IMAGE_MAX        0x00400000U  /* whole 4 MB external flash */
#define DFU_BUTTON_PORT      GPIOC
#define DFU_BUTTON_PIN       GPIO_PIN_14  /* tool button, pressed = low */
#define DFU_RESTART_DELAY_MS 300U

static volatile bool g_restart;
static uint32_t g_restart_at;
static uint8_t g_verify[256];

/*------------------------------------------------------------------------
 * Entry
 *----------------------------------------------------------------------*/
bool UsbDfu_Requested(void)
{
  GPIO_InitTypeDef gpio = {0};

  __HAL_RCC_GPIOC_CLK_ENABLE();
  gpio.Pin = DFU_BUTTON_PIN;
  gpio.Mode = GPIO_MODE_INPUT;
  gpio.Pull = GPIO_PULLUP;
  HAL_GPIO_Init(DFU_BUTTON_PORT, &gpio);
  HAL_Delay(5U);  /* let the pull-up settle */

  for (uint32_t ms = 0U; ms < 50U; ms++)
  {
    if (HAL_GPIO_ReadPin(DFU_BUTTON_PORT, DFU_BUTTON_PIN) != GPIO_PIN_RESET)
    {
      return false;
    }
    HAL_Delay(1U);
  }
  return true;
}

static void UsbDfu_InitPort(void)
{
  RCC_PeriphCLKInitTypeDef clk = {0};
  GPIO_InitTypeDef gpio = {0};

  clk.PeriphClockSelection = RCC_PERIPHCLK_USBOTGFS;
  clk.UsbOtgFsClockSelection = RCC_USBOTGFSCLKSOURCE_HSI48;
  if (HAL_RCCEx_PeriphCLKConfig(&clk) != HAL_OK)
  {
    Error_Handler();
  }
  /* Same USB supplies as the application (PWR CSR2 = USBHSREGEN +
     USB33DEN). These bits survive a software reset but not a power-up, so
     update mode must turn them on itself or USB never answers after a
     real plug-in. */
  HAL_PWREx_EnableUSBHSregulator();
  (void)HAL_PWREx_EnableUSBVoltageDetector();
  __HAL_RCC_USB_OTG_FS_CLK_ENABLE();
  __HAL_RCC_USBPHYC_CLK_ENABLE();

  /* PM11/PM12 = OTG_FS D+/D- (AF10), as in the application. */
  __HAL_RCC_GPIOM_CLK_ENABLE();
  gpio.Pin = GPIO_PIN_11 | GPIO_PIN_12;
  gpio.Mode = GPIO_MODE_AF_PP;
  gpio.Pull = GPIO_NOPULL;
  gpio.Speed = GPIO_SPEED_FREQ_HIGH;
  gpio.Alternate = GPIO_AF10_OTG_FS;
  HAL_GPIO_Init(GPIOM, &gpio);

  HAL_NVIC_SetPriority(OTG_FS_IRQn, 6U, 0U);
}

void UsbDfu_Run(void)
{
  UsbDfu_InitPort();

  /* VBUS sensing off: PA9 is not VBUS on this board. */
  tud_configure_param_t dwc2_cfg = { .dwc2 = { .bm_double_buffered = 0U, .vbus_sensing = false } };
  (void)tud_configure(BOARD_TUD_RHPORT, TUD_CFGID_DWC2, &dwc2_cfg);

  tusb_rhport_init_t dev_init = { .role = TUSB_ROLE_DEVICE, .speed = TUSB_SPEED_FULL };
  (void)tusb_init(BOARD_TUD_RHPORT, &dev_init);

  for (;;)
  {
    tud_task();
    if (g_restart && ((HAL_GetTick() - g_restart_at) >= DFU_RESTART_DELAY_MS))
    {
      tud_disconnect();
      HAL_Delay(20U);
      NVIC_SystemReset();
    }
  }
}

void OTG_FS_IRQHandler(void)
{
  tusb_int_handler(0, true);
}

uint32_t tusb_time_millis_api(void)
{
  return HAL_GetTick();
}

static void UsbDfu_RestartSoon(void)
{
  g_restart_at = HAL_GetTick();
  g_restart = true;
}

/*------------------------------------------------------------------------
 * DFU callbacks
 *----------------------------------------------------------------------*/
uint32_t tud_dfu_get_timeout_cb(uint8_t alt, uint8_t state)
{
  (void)alt;
  /* Host waits this long before asking for status: sector erase + program. */
  return (state == DFU_DNBUSY) ? 60U : 0U;
}

void tud_dfu_download_cb(uint8_t alt, uint16_t block_num, uint8_t const *data, uint16_t length)
{
  (void)alt;
  uint32_t address = (uint32_t)block_num * CFG_TUD_DFU_XFER_BUFSIZE;

  if ((length == 0U) || ((address + length) > DFU_IMAGE_MAX))
  {
    tud_dfu_finish_flashing(DFU_STATUS_ERR_ADDRESS);
    return;
  }

  for (uint32_t s = address; s < (address + length); s += DFU_SECTOR_SIZE)
  {
    if (EXTMEM_EraseSector(EXTMEMORY_1, s, DFU_SECTOR_SIZE) != EXTMEM_OK)
    {
      tud_dfu_finish_flashing(DFU_STATUS_ERR_ERASE);
      return;
    }
  }

  if (EXTMEM_Write(EXTMEMORY_1, address, data, length) != EXTMEM_OK)
  {
    tud_dfu_finish_flashing(DFU_STATUS_ERR_PROG);
    return;
  }

  /* Read back and compare, so a bad write fails the update instead of
     leaving a corrupt application. */
  for (uint32_t off = 0U; off < length; off += sizeof(g_verify))
  {
    uint32_t n = ((length - off) < sizeof(g_verify)) ? (length - off) : sizeof(g_verify);

    if ((EXTMEM_Read(EXTMEMORY_1, address + off, g_verify, n) != EXTMEM_OK) ||
        (memcmp(g_verify, &data[off], n) != 0))
    {
      tud_dfu_finish_flashing(DFU_STATUS_ERR_VERIFY);
      return;
    }
  }

  tud_dfu_finish_flashing(DFU_STATUS_OK);
}

void tud_dfu_manifest_cb(uint8_t alt)
{
  (void)alt;
  tud_dfu_finish_flashing(DFU_STATUS_OK);
  UsbDfu_RestartSoon();  /* start the new application */
}

void tud_dfu_detach_cb(void)
{
  UsbDfu_RestartSoon();
}

/*------------------------------------------------------------------------
 * Descriptors
 *----------------------------------------------------------------------*/
static tusb_desc_device_t const k_device = {
  .bLength = sizeof(tusb_desc_device_t),
  .bDescriptorType = TUSB_DESC_DEVICE,
  .bcdUSB = 0x0200,
  .bDeviceClass = 0x00,
  .bDeviceSubClass = 0x00,
  .bDeviceProtocol = 0x00,
  .bMaxPacketSize0 = CFG_TUD_ENDPOINT0_SIZE,
  .idVendor = DFU_VID,
  .idProduct = DFU_PID,
  .bcdDevice = 0x0100,
  .iManufacturer = 0x00,
  .iProduct = 0x01,
  .iSerialNumber = 0x00,
  .bNumConfigurations = 0x01
};

#define DFU_CONFIG_LEN (TUD_CONFIG_DESC_LEN + TUD_DFU_DESC_LEN(1))

static uint8_t const k_config[] = {
  TUD_CONFIG_DESCRIPTOR(1, 1, 0, DFU_CONFIG_LEN, 0x00, 100),
  TUD_DFU_DESCRIPTOR(0, 1, 2, DFU_ATTR_CAN_DOWNLOAD | DFU_ATTR_MANIFESTATION_TOLERANT,
                     1000, CFG_TUD_DFU_XFER_BUFSIZE),
};

static char const *const k_strings[] = {
  NULL,                                /* 0: language (handled below) */
  "BrakeWise Plus Tool Update",        /* 1: product */
  "Application (external flash)",      /* 2: DFU alternate setting 0 */
};

uint8_t const *tud_descriptor_device_cb(void)
{
  return (uint8_t const *)&k_device;
}

uint8_t const *tud_descriptor_configuration_cb(uint8_t index)
{
  (void)index;
  return k_config;
}

static uint16_t g_string[32];

uint16_t const *tud_descriptor_string_cb(uint8_t index, uint16_t langid)
{
  (void)langid;
  uint8_t count;

  if (index == 0U)
  {
    g_string[1] = 0x0409;  /* English (US) */
    count = 1U;
  }
  else
  {
    if (index >= (sizeof(k_strings) / sizeof(k_strings[0])))
    {
      return NULL;
    }
    char const *s = k_strings[index];
    count = (uint8_t)strlen(s);
    if (count > 31U)
    {
      count = 31U;
    }
    for (uint8_t i = 0U; i < count; i++)
    {
      g_string[1U + i] = (uint8_t)s[i];
    }
  }
  g_string[0] = (uint16_t)((TUSB_DESC_STRING << 8) | (2U * count + 2U));
  return g_string;
}
