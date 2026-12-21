/**
  ******************************************************************************
  * @file    usb_descriptors.c
  * @brief   USB descriptors for the BrakeWise Plus USB_FS port.
  ******************************************************************************
  *
  * One composite device:
  *
  *   Interfaces 0-1  CDC-NCM network adapter. The board is 192.168.7.1 and
  *                   serves the camera as MJPEG over HTTP (net_app.c).
  *   Interfaces 2-3  Class-compliant USB MIDI 1.0 - the Break Tread Tool
  *                   protocol (tread_midi.c / tread_sysex.c).
  *
  * Identity is kept from the Break Tread Tool so the existing app finds it:
  * VID:PID 0xCAFE:0x4001, iProduct "BrakeWise Plus Tool" (was "Break Tread Tool" before fw 3.6.2), iManufacturer
  * (none since fw 3.6.3), serial "BTT-" + 96-bit UID. bcdDevice 0x0300 marks the
  * camera-capable BrakeWise Plus (0x0100 legacy, 0x0200 Break Tread Tool
  * with calibration storage).
  */

#include "tusb.h"
#include "main.h"

#include <string.h>

#define USB_VID   0xCAFEU
#define USB_PID   0x4001U
#define USB_BCD_DEVICE 0x0300U

enum
{
  STRID_LANGID = 0,
  STRID_MANUFACTURER,
  STRID_PRODUCT,
  STRID_SERIAL,
  STRID_NET_INTERFACE,
  STRID_MAC,
  STRID_MIDI_INTERFACE,
  STRID_COUNT
};

enum
{
  ITF_NUM_NET = 0,
  ITF_NUM_NET_DATA,
  ITF_NUM_MIDI,
  ITF_NUM_MIDI_STREAMING,
  ITF_NUM_TOTAL
};

#define EPNUM_NET_NOTIF  0x81
#define EPNUM_NET_OUT    0x02
#define EPNUM_NET_IN     0x82
#define EPNUM_MIDI_OUT   0x03
#define EPNUM_MIDI_IN    0x83

/*--------------------------------------------------------------------+
 * Device descriptor
 *--------------------------------------------------------------------*/

static tusb_desc_device_t const g_device_descriptor =
{
  .bLength            = sizeof(tusb_desc_device_t),
  .bDescriptorType    = TUSB_DESC_DEVICE,
  .bcdUSB             = 0x0200,
  /* IAD composite */
  .bDeviceClass       = TUSB_CLASS_MISC,
  .bDeviceSubClass    = MISC_SUBCLASS_COMMON,
  .bDeviceProtocol    = MISC_PROTOCOL_IAD,
  .bMaxPacketSize0    = CFG_TUD_ENDPOINT0_SIZE,
  .idVendor           = USB_VID,
  .idProduct          = USB_PID,
  .bcdDevice          = USB_BCD_DEVICE,
  .iManufacturer      = 0x00,  /* fw 3.6.3: no manufacturer string (user) */
  .iProduct           = STRID_PRODUCT,
  .iSerialNumber      = STRID_SERIAL,
  .bNumConfigurations = 1
};

uint8_t const *tud_descriptor_device_cb(void)
{
  return (uint8_t const *)&g_device_descriptor;
}

/*--------------------------------------------------------------------+
 * Configuration descriptor
 *--------------------------------------------------------------------*/

/* IAD in front of the MIDI pair so Windows groups AC + MS as one function. */
#define MIDI_IAD_LEN 8
#define MIDI_IAD(_itf) \
  MIDI_IAD_LEN, TUSB_DESC_INTERFACE_ASSOCIATION, _itf, 2, TUSB_CLASS_AUDIO, \
  AUDIO_SUBCLASS_CONTROL, AUDIO_FUNC_PROTOCOL_CODE_UNDEF, 0

#define CONFIG_TOTAL_LEN \
  (TUD_CONFIG_DESC_LEN + TUD_CDC_NCM_DESC_LEN + MIDI_IAD_LEN + TUD_MIDI_DESC_LEN)

static uint8_t const g_configuration_descriptor[] =
{
  TUD_CONFIG_DESCRIPTOR(1, ITF_NUM_TOTAL, 0, CONFIG_TOTAL_LEN, 0, 500),

  TUD_CDC_NCM_DESCRIPTOR(ITF_NUM_NET, STRID_NET_INTERFACE, STRID_MAC,
                         EPNUM_NET_NOTIF, 64, EPNUM_NET_OUT, EPNUM_NET_IN,
                         64, CFG_TUD_NET_MTU, 50,
                         (uint8_t)((uint8_t)NCM_NETWORK_CAPS_ETH_FILTER |
                                   (uint8_t)NCM_NETWORK_CAPS_NTB_INPUT_SIZE)),

  MIDI_IAD(ITF_NUM_MIDI),
  TUD_MIDI_DESCRIPTOR(ITF_NUM_MIDI, STRID_MIDI_INTERFACE, EPNUM_MIDI_OUT,
                      EPNUM_MIDI_IN, 64)
};

_Static_assert(sizeof(g_configuration_descriptor) == CONFIG_TOTAL_LEN,
               "configuration descriptor length mismatch");

uint8_t const *tud_descriptor_configuration_cb(uint8_t index)
{
  (void)index;
  return g_configuration_descriptor;
}

/*--------------------------------------------------------------------+
 * Strings
 *--------------------------------------------------------------------*/

static char const *const g_string_descriptors[STRID_COUNT] =
{
  (const char[]){ 0x09, 0x04 },  /* English (0x0409) */
  "",                            /* unused: iManufacturer = 0 */
  /* The Android app matches on this product string (fw 3.6.2: renamed
   * from "Break Tread Tool"; app accepts both). */
  "BrakeWise Plus Tool",
  NULL,                          /* serial, built from the UID */
  "BrakeWise Plus Tool Camera Network",
  NULL,                          /* MAC, built from tud_network_mac_address */
  "BrakeWise Plus Tool"
};

/* "BTT-" + 24 hex characters + NUL. */
static char g_serial_string[4U + 24U + 1U];
/* 12 hex characters + NUL. */
static char g_mac_string[12U + 1U];

/*
 * Network MAC (the host side of the link), derived from the UID so two
 * boards on one computer never collide. Filled in by UsbDescriptors_Init()
 * before tusb_init().
 *
 * Deliberately NOT locally administered (first byte bit 1 clear): Linux's
 * usbnet names a locally administered point-to-point link "usb0" but any
 * other "eth0". Android only manages eth* as ordinary Ethernet; a usb0 NCM
 * link is offered as a restricted TRANSPORT_USB network that apps cannot
 * request (seen on an onn Android 14 tablet), so it never got DHCP. iOS,
 * macOS and Windows ignore the bit. The link is point-to-point, so the
 * address never meets another device.
 */
uint8_t tud_network_mac_address[6] = {0x00, 0x42, 0x57, 0x4D, 0x00, 0x00};

void UsbDescriptors_Init(void)
{
  static char const hex_digits[] = "0123456789ABCDEF";
  volatile uint32_t const *uid = (volatile uint32_t const *)UID_BASE;
  uint32_t mix = uid[0] ^ (uid[1] * 2654435761U) ^ (uid[2] * 40503U);
  size_t position = 0U;

  tud_network_mac_address[2] = (uint8_t)(mix >> 24);
  tud_network_mac_address[3] = (uint8_t)(mix >> 16);
  tud_network_mac_address[4] = (uint8_t)(mix >> 8);
  tud_network_mac_address[5] = (uint8_t)(mix & 0xFEU); /* even; lwIP uses +1 */

  g_serial_string[position++] = 'B';
  g_serial_string[position++] = 'T';
  g_serial_string[position++] = 'T';
  g_serial_string[position++] = '-';

  for (size_t word = 0U; word < 3U; word++)
  {
    uint32_t value = uid[word];

    for (size_t nibble = 0U; nibble < 8U; nibble++)
    {
      g_serial_string[position++] = hex_digits[(value >> ((7U - nibble) * 4U)) & 0x0FU];
    }
  }

  g_serial_string[position] = '\0';

  for (size_t i = 0U; i < 6U; i++)
  {
    g_mac_string[2U * i] = hex_digits[tud_network_mac_address[i] >> 4];
    g_mac_string[2U * i + 1U] = hex_digits[tud_network_mac_address[i] & 0x0FU];
  }

  g_mac_string[12] = '\0';
}

/* Header word + up to 32 UTF-16 characters. */
static uint16_t g_string_descriptor_buffer[33];

uint16_t const *tud_descriptor_string_cb(uint8_t index, uint16_t language_id)
{
  size_t character_count;
  (void)language_id;

  if (index == STRID_LANGID)
  {
    memcpy(&g_string_descriptor_buffer[1], g_string_descriptors[STRID_LANGID], 2U);
    character_count = 1U;
  }
  else
  {
    if (index >= STRID_COUNT)
    {
      return NULL;
    }

    char const *ascii_string;

    if (index == STRID_SERIAL)
    {
      ascii_string = g_serial_string;
    }
    else if (index == STRID_MAC)
    {
      ascii_string = g_mac_string;
    }
    else
    {
      ascii_string = g_string_descriptors[index];
    }

    if (ascii_string == NULL)
    {
      return NULL;
    }

    character_count = strlen(ascii_string);

    if (character_count > 32U)
    {
      character_count = 32U;
    }

    for (size_t i = 0U; i < character_count; i++)
    {
      g_string_descriptor_buffer[1U + i] = (uint16_t)(uint8_t)ascii_string[i];
    }
  }

  g_string_descriptor_buffer[0] =
      (uint16_t)((TUSB_DESC_STRING << 8) | (2U * character_count + 2U));

  return g_string_descriptor_buffer;
}
