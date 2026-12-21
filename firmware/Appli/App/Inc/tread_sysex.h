/**
  ******************************************************************************
  * @file    tread_sysex.h
  * @brief   MIDI System Exclusive transport for identity and calibration
  *          storage.
  ******************************************************************************
  *
  * Control Change messages carry one 7-bit value each, so moving a 2 KB
  * calibration blob through them would mean inventing bespoke chunked
  * framing. SysEx is MIDI 1.0, TinyUSB's MIDI class handles it in both
  * directions, and Android delivers the bytes.
  *
  * It is also safe against the one unit already in the field: that
  * firmware reads 4-byte USB-MIDI packets and skips any code index other
  * than 0x0B, and SysEx uses code indexes 0x04-0x07, so every message here
  * is inert to it. The app's existing parser skips SysEx and cancels
  * running status for the same reason.
  *
  * Framing:
  *
  *     F0 7D 42 <cmd> <args...> F7
  *
  *   7D  the MIDI manufacturer ID reserved for private/non-commercial use.
  *       Legitimate for an in-house tool; a commercial product needs a real
  *       manufacturer ID and a protocol version bump.
  *   42  product sub-ID, so this cannot collide with anything else using 7D.
  *
  * Every byte between F0 and F7 is <= 0x7F, per MIDI. Multi-byte integers
  * are little-endian septets (u14 = 2, u21 = 3, u32 = 5), and binary
  * payloads are packed 7->8: one prefix byte carrying the MSBs of the
  * following up-to-7 bytes, then their low septets.
  */

#ifndef TREAD_SYSEX_H
#define TREAD_SYSEX_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/*--------------------------------------------------------------------+
 * Protocol constants
 *--------------------------------------------------------------------*/

#define TREAD_SYSEX_MANUFACTURER_ID  0x7DU
#define TREAD_SYSEX_PRODUCT_ID       0x42U
#define TREAD_SYSEX_PROTOCOL_VERSION 1U

/* Commands, app -> tool. */
#define TREAD_SYSEX_CMD_IDENTIFY     0x01U
#define TREAD_SYSEX_CMD_GET          0x10U
#define TREAD_SYSEX_CMD_PUT          0x11U

/*
 * Responses, tool -> app.
 *
 * DEVIATION FROM THE WIRE PROTOCOL SPEC, which lists these as 0x81, 0x90,
 * 0x91 and 0x9F. Those four values cannot be sent: every byte between F0
 * and F7 must be <= 0x7F, because a byte with bit 7 set is a MIDI status
 * byte and terminates the SysEx message. The spec states that rule and
 * then its own response table breaks it. TinyUSB would transmit 0x81
 * without complaint, but the host would read it as a Note Off and treat
 * the message as truncated, which is a confusing way to discover this.
 *
 * So the high bit is cleared and bit 6 set instead. That keeps every
 * response distinct from every command (0x01, 0x10, 0x11) and preserves
 * the spec's numbering in the low six bits:
 *
 *   spec 0x81  IDENTIFY_RESP  ->  0x41
 *   spec 0x90  DATA           ->  0x50
 *   spec 0x91  ACK            ->  0x51
 *   spec 0x9F  NACK           ->  0x5F
 *
 * i.e. (spec_value & 0x7F) | 0x40.
 */
#define TREAD_SYSEX_RSP_IDENTIFY     0x41U
#define TREAD_SYSEX_RSP_DATA         0x50U
#define TREAD_SYSEX_RSP_ACK          0x51U
#define TREAD_SYSEX_RSP_NACK         0x5FU

/*
 * NACK error codes. The wire protocol spec defines the NACK message as
 * carrying an error code but does not enumerate the values, so this is the
 * set the firmware uses - mirror it in the ICD.
 */
#define TREAD_SYSEX_ERR_BAD_CRC          0x01U
#define TREAD_SYSEX_ERR_TOO_LONG         0x02U
#define TREAD_SYSEX_ERR_MALFORMED        0x03U
#define TREAD_SYSEX_ERR_UNKNOWN_SLOT     0x04U
#define TREAD_SYSEX_ERR_NO_STORAGE       0x05U
#define TREAD_SYSEX_ERR_WRITE_FAILED     0x06U
#define TREAD_SYSEX_ERR_OUT_OF_RANGE     0x07U
#define TREAD_SYSEX_ERR_UNSUPPORTED      0x08U
#define TREAD_SYSEX_ERR_BUSY             0x09U

/* Identify response capability bitmap (u14). */
#define TREAD_SYSEX_CAP_STORAGE_PRESENT  0x0001U
#define TREAD_SYSEX_CAP_SLOT0_VALID      0x0002U
#define TREAD_SYSEX_CAP_SLOT1_PRESENT    0x0004U
#define TREAD_SYSEX_CAP_ENCODER_FROM_FLASH 0x0008U
/* BrakeWise Plus (bcdDevice 0x0300) additions. */
#define TREAD_SYSEX_CAP_CAMERA_BRIDGE      0x0010U /* UVC host + USB network video */
#define TREAD_SYSEX_CAP_IMU_PRESENT        0x0020U /* ICM-42686-P answered WHO_AM_I */
#define TREAD_SYSEX_CAP_FULL_RES_STILL     0x0040U /* full-resolution still on GET /still
                                                      (BTN1 before 3.3.0) */
#define TREAD_SYSEX_CAP_EXT_LED_DIM        0x0080U /* CC20 1-100 dims EXT_LED */
#define TREAD_SYSEX_CAP_BTN1_MEASUREMENT   0x0100U /* depth measurements (SysEx 0x62):
                                                      BTN1 press in 3.3.x, button menu
                                                      "record tread depth" from 3.5.0 */
#define TREAD_SYSEX_CAP_DUAL_LENS          0x0200U /* dual-lens head on SC (PC13);
                                                      telemetry "camera" = lens
                                                      (0 = A, 1 = B) */
#define TREAD_SYSEX_CAP_BUTTON_MENU        0x0400U /* 3.5.0: BTN2 sends CC16 = 121, the
                                                      app answers with CC23 1-3 */

/*
 * Unsolicited tool -> app events (BrakeWise Plus). Same framing and
 * septet encoding as the responses; never sent in reply to a command.
 */
#define TREAD_SYSEX_EVT_TELEMETRY    0x60U
#define TREAD_SYSEX_EVT_CAPTURE      0x61U
#define TREAD_SYSEX_EVT_MEASUREMENT  0x62U

/* Measurement status (0x62). */
#define TREAD_SYSEX_MEAS_VALID          0x00U
#define TREAD_SYSEX_MEAS_OUT_OF_RANGE   0x01U  /* outside 0.00-25.00 mm */

/* Telemetry/capture flag bits. */
#define TREAD_SYSEX_FLAG_CAMERA_STREAMING 0x01U
#define TREAD_SYSEX_FLAG_VBUS_FAULT       0x02U
#define TREAD_SYSEX_FLAG_IMU_VALID        0x04U
#define TREAD_SYSEX_FLAG_NETWORK_UP       0x08U

typedef struct
{
  uint32_t timestamp_ms;
  int32_t depth_counts;   /* encoder counts from the zero anchor */
  int32_t depth_um;       /* micrometres, from the active calibration */
  int16_t accel[3];       /* raw ICM-42686-P counts, X/Y/Z */
  int16_t gyro[3];        /* raw ICM-42686-P counts, X/Y/Z */
  uint8_t camera;         /* 0 = front (CAM1), 1 = side (CAM2) */
  uint8_t flags;          /* TREAD_SYSEX_FLAG_* */
} TreadSysEx_Telemetry_t;

typedef struct
{
  uint16_t capture_id;    /* increments per still request, wraps at 16384 */
  uint32_t frame_seq;     /* sequence number of the frame frozen as /capture.jpg */
  TreadSysEx_Telemetry_t at_capture;
} TreadSysEx_Capture_t;

typedef struct
{
  uint16_t measurement_id; /* increments per measurement, wraps at 16384 */
  int32_t depth_cmm;       /* depth in 0.01 mm, rounded to nearest */
  uint8_t status;          /* TREAD_SYSEX_MEAS_* */
  uint8_t cc16_value;      /* the CC16 that follows: 0-100 (0.25 mm) or 127 */
  TreadSysEx_Telemetry_t at_press;
} TreadSysEx_Measurement_t;

/*
 * Reported in the identify response. Tracks bcdDevice's major digit: 2.x.y
 * is firmware that knows about on-board calibration storage.
 */
#define TREAD_SYSEX_FW_VERSION_MAJOR 3U
#define TREAD_SYSEX_FW_VERSION_MINOR 7U
#define TREAD_SYSEX_FW_VERSION_PATCH 13U

/*--------------------------------------------------------------------+
 * Septet packing
 *--------------------------------------------------------------------+
 *
 * Exposed rather than kept private so the packing can be exercised
 * directly against known vectors, which the implementation order for this
 * work calls for before it goes anywhere near the wire.
 */

/**
  * @brief Packs @p length bytes into MIDI-safe septets, 7->8.
  *
  * For each group of up to 7 input bytes: one prefix byte whose bit i is
  * the MSB of the i-th following byte, then the low septets of those
  * bytes. A final partial group emits only as many septets as it has
  * bytes. Overhead is 8/7, about 14%.
  *
  * @param output  must have room for TreadSysEx_PackedSize(length) bytes.
  * @retval the number of bytes written.
  */
size_t TreadSysEx_Pack(const uint8_t *input, size_t length, uint8_t *output);

/**
  * @brief Bytes that TreadSysEx_Pack() will emit for @p length input bytes.
  */
size_t TreadSysEx_PackedSize(size_t length);

/**
  * @brief Unpacks septets produced by TreadSysEx_Pack().
  * @retval the number of bytes written, or 0 if @p length is not a valid
  *         packed length or a septet has its high bit set.
  */
size_t TreadSysEx_Unpack(const uint8_t *input, size_t length,
                          uint8_t *output, size_t output_capacity);

/**
  * @brief Input bytes that @p packed_length packed bytes decode to.
  */
size_t TreadSysEx_UnpackedSize(size_t packed_length);

/*--------------------------------------------------------------------+
 * Lifecycle
 *--------------------------------------------------------------------*/

void TreadSysEx_Init(void);

/**
  * @brief Offers one 4-byte USB-MIDI packet to the SysEx receiver.
  * @retval true if the packet was a SysEx packet and has been consumed.
  */
bool TreadSysEx_HandlePacket(const uint8_t packet[4]);

/**
  * @brief Pushes any pending response out. Call every main-loop iteration.
  *
  * Responses are streamed rather than written in one go: TinyUSB accepts
  * only what fits its endpoint FIFO, so a long response drains across
  * several iterations instead of blocking for one.
  */
void TreadSysEx_Service(void);

/**
  * @brief True when no SysEx message is being transmitted or awaiting
  *        transmission. Channel messages (CC) must only be sent then, or
  *        they would land inside a SysEx and terminate it.
  */
bool TreadSysEx_TxIdle(void);

/**
  * @brief Sends one telemetry event if the transmitter is idle.
  * @retval false if busy or not mounted (the sample is simply skipped).
  */
bool TreadSysEx_SendTelemetry(const TreadSysEx_Telemetry_t *telemetry);

/**
  * @brief Sends one capture event if the transmitter is idle.
  * @retval false if busy - the caller retries until it goes out.
  */
bool TreadSysEx_SendCapture(const TreadSysEx_Capture_t *capture);

/**
  * @brief Sends one measurement event if the transmitter is idle.
  * @retval false if busy - the caller retries until it goes out.
  */
bool TreadSysEx_SendMeasurement(const TreadSysEx_Measurement_t *measurement);

/** Extra IDENTIFY capability bits supplied by the application. */
void TreadSysEx_SetExtraCapabilities(uint16_t capabilities);

#ifdef __cplusplus
}
#endif

#endif /* TREAD_SYSEX_H */
