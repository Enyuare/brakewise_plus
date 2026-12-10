/**
  ******************************************************************************
  * @file    tread_midi.c
  * @brief   Break Tread Tool MIDI protocol, BrakeWise Plus edition
  *          (see tread_midi.h for the message table).
  ******************************************************************************
  *
  * Every event is a complete 3-byte MIDI 1.0 message in one 4-byte USB-MIDI
  * packet on cable 0, as in the Break Tread Tool firmware. Channel messages
  * are only written while no SysEx is on the wire (TreadSysEx_TxIdle()),
  * since a channel message inside a SysEx would terminate it.
  */

#include "tread_midi.h"

#include "app_main.h"
#include "board_io.h"
#include "tread_sysex.h"
#include "tusb.h"

#define MIDI_CABLE            0U
#define MIDI_CIN_CC           0x0BU
#define MIDI_STATUS_CC_CH1    0xB0U

/* CC16 events waiting for the SysEx transmitter, oldest first. */
#define TOOL_EVENT_QUEUE_SIZE 8U

static uint8_t g_tool_events[TOOL_EVENT_QUEUE_SIZE];
static uint8_t g_tool_event_head;
static uint8_t g_tool_event_count;

static bool TreadMidi_SendCc(uint8_t controller, uint8_t value)
{
  if (!tud_midi_mounted())
  {
    return false;
  }

  uint8_t packet[4] =
  {
    (uint8_t)((MIDI_CABLE << 4) | MIDI_CIN_CC),
    MIDI_STATUS_CC_CH1,
    (uint8_t)(controller & 0x7FU),
    (uint8_t)(value & 0x7FU)
  };

  return tud_midi_packet_write(packet);
}

static void TreadMidi_HandleCc(uint8_t status, uint8_t controller, uint8_t value)
{
  if (status != MIDI_STATUS_CC_CH1)
  {
    return;
  }

  switch (controller)
  {
    case TREAD_MIDI_CC_LED1:
      if (value <= 100U)
      {
        BoardIO_SetLedPercent(BOARD_LED_PWM_1, value);
      }
      break;

    case TREAD_MIDI_CC_LED2:
      if (value <= 100U)
      {
        BoardIO_SetLedPercent(BOARD_LED_PWM_2, value);
      }
      break;

    case TREAD_MIDI_CC_EXT_LED:
      /* 0 off, 1-100 percent, 101-127 full (older apps send 127 for on). */
      BoardIO_SetExtLedPercent((value > 100U) ? 100U : value);
      break;

    case TREAD_MIDI_CC_CAMERA:
      if (value == 0U)
      {
        App_SelectCamera(BOARD_CAMERA_FRONT);
      }
      else if (value == 1U)
      {
        App_SelectCamera(BOARD_CAMERA_SIDE);
      }
      break;

    case TREAD_MIDI_CC_TELEMETRY_HZ:
      if (value <= 50U)
      {
        App_SetTelemetryRateHz(value);
      }
      break;

    case TREAD_MIDI_CC_BUTTON_ACTION:
      (void)App_ButtonAction(value);
      break;

    case TREAD_MIDI_CC_LASERS_OFF:
      /* Lasers are not used on this version and are always off. */
    default:
      break;
  }
}

void TreadMidi_Init(void)
{
  g_tool_event_head = 0U;
  g_tool_event_count = 0U;
  TreadSysEx_Init();
}

void TreadMidi_Service(void)
{
  uint8_t packet[4];

  while (tud_midi_available() != 0U)
  {
    if (!tud_midi_packet_read(packet))
    {
      break;
    }

    if (TreadSysEx_HandlePacket(packet))
    {
      continue;
    }

    if ((packet[0] & 0x0FU) == MIDI_CIN_CC)
    {
      TreadMidi_HandleCc(packet[1], packet[2], packet[3]);
    }
  }

  TreadSysEx_Service();

  if ((g_tool_event_count > 0U) && TreadSysEx_TxIdle())
  {
    if (TreadMidi_SendCc(TREAD_MIDI_CC_TOOL_EVENT, g_tool_events[g_tool_event_head]))
    {
      g_tool_event_head = (uint8_t)((g_tool_event_head + 1U) % TOOL_EVENT_QUEUE_SIZE);
      g_tool_event_count--;
    }
    else if (!tud_midi_mounted())
    {
      g_tool_event_count = 0U;  /* nobody listening */
    }
  }
}

void TreadMidi_QueueToolEvent(uint8_t value)
{
  if (g_tool_event_count < TOOL_EVENT_QUEUE_SIZE)
  {
    uint8_t tail = (uint8_t)((g_tool_event_head + g_tool_event_count) % TOOL_EVENT_QUEUE_SIZE);
    g_tool_events[tail] = (uint8_t)(value & 0x7FU);
    g_tool_event_count++;
  }
}
