/**
 * TinyUSB configuration for the bootloader's USB update mode (USB DFU on the
 * external USB-C port, USB_OTG_FS). Only the DFU class is built.
 */
#ifndef TUSB_CONFIG_H
#define TUSB_CONFIG_H

#define CFG_TUSB_MCU               OPT_MCU_STM32H7RS
#define CFG_TUSB_OS                OPT_OS_NONE
#define CFG_TUSB_DEBUG             0

#define BOARD_TUD_RHPORT           0
#define CFG_TUSB_RHPORT0_MODE      (OPT_MODE_DEVICE | OPT_MODE_FULL_SPEED)
#define CFG_TUD_ENABLED            1
#define CFG_TUD_MAX_SPEED          OPT_MODE_FULL_SPEED

#define CFG_TUSB_MEM_SECTION
#define CFG_TUSB_MEM_ALIGN         __attribute__((aligned(4)))

#define CFG_TUD_ENDPOINT0_SIZE     64

#define CFG_TUD_DFU                1
/* One external-flash sector (MX25L3233F: 4 KB) per DFU block. */
#define CFG_TUD_DFU_XFER_BUFSIZE   4096

#define CFG_TUD_CDC                0
#define CFG_TUD_MSC                0
#define CFG_TUD_HID                0
#define CFG_TUD_MIDI               0
#define CFG_TUD_VENDOR             0
#define CFG_TUD_NCM                0

#endif /* TUSB_CONFIG_H */
