/**
  ******************************************************************************
  * @file    frame_store.h
  * @brief   JPEG frame buffers shared by the UVC host (producer, interrupt
  *          context) and the HTTP server (consumer, main loop).
  ******************************************************************************
  *
  * One pool in AXI SRAM, used two ways:
  *
  *   offset 0                                                   FRAME_POOL_SIZE
  *   |<------------------ full-resolution still ------------------>|
  *   |               |<- live 0 ->|<- live 1 ->|<- live 2 ->|<- live 3 ->|
  *
  * Live frames (the 640x480 preview) use four fixed buffers at the top of
  * the pool. At any time one may be being written by the camera, one is the
  * latest complete frame, one may be pinned as the still capture, and any
  * number may be referenced by HTTP clients still sending them. The writer
  * only ever takes a buffer nobody references, so a frame is never
  * overwritten while it is on the wire.
  *
  * A still is written from offset 0 and may use the whole pool. The
  * camera is out of preview mode while a still is taken, so no live frame is
  * being written; the still only starts once no buffer is referenced. After
  * that, the live buffers the still overlaps stay unused for as long as the
  * still is held as the capture.
  */

#ifndef FRAME_STORE_H
#define FRAME_STORE_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define FRAME_STORE_COUNT      3U    /* EXPERIMENT 2026-12-09 720p live: was 4 */
#define FRAME_STORE_CAPACITY   (128U * 1024U)  /* 3.6.4: was 136 KB (720p live); 640x480 live ~50 KB; 3 x 128 = 384 KB <= pool */
#define FRAME_POOL_SIZE        (400U * 1024U)  /* 3.6.4: was 416 KB; 16 KB given to NCM IN NTBs */
#define FRAME_STORE_STILL      FRAME_STORE_COUNT   /* index of the still */
#define FRAME_STORE_NONE       0xFFU

typedef struct
{
  const uint8_t *data;
  uint32_t length;
  uint32_t seq;
  uint32_t timestamp_ms;
  uint16_t width;
  uint16_t height;
  uint8_t index;
} FrameRef_t;

void FrameStore_Init(void);

/* Live producer (interrupt context) --------------------------------------*/
/** Returns a free live buffer, or NULL if none is free. */
uint8_t *FrameStore_BeginWrite(uint32_t *capacity);
/** Publishes the buffer from BeginWrite as the latest frame. */
void FrameStore_CommitWrite(uint32_t length, uint16_t width, uint16_t height);
void FrameStore_AbortWrite(void);

/* Still producer (interrupt context) -------------------------------------*/
/**
 * Returns the whole pool for a still, or NULL while any buffer is still
 * referenced (try again on the next frame). Drops the previous capture and
 * the latest live frame.
 */
uint8_t *FrameStore_BeginStill(uint32_t *capacity);
/** Pins the still as the capture. Returns its seq. */
uint32_t FrameStore_CommitStill(uint32_t length, uint16_t width, uint16_t height);
void FrameStore_AbortStill(void);

/* Consumers (main loop) --------------------------------------------------*/
/** Takes a reference on the latest frame. False if there is none. */
bool FrameStore_AcquireLatest(FrameRef_t *ref);
/** Takes a reference on the frame pinned by the last capture. */
bool FrameStore_AcquireCapture(FrameRef_t *ref);
void FrameStore_Release(const FrameRef_t *ref);

/** Pins the latest live frame as the capture. Returns its seq, or 0. */
uint32_t FrameStore_Capture(void);

/** Stops handing out the latest live frame so references drain before a
    still is taken. */
void FrameStore_PrepareStill(void);

/** True when the held still leaves fewer than two live buffers. */
bool FrameStore_StillBlocksLive(void);
/** Drops the capture if nobody is sending it. True if it was dropped. */
bool FrameStore_DropCapture(void);
/** The HTTP server sent capture @p seq completely. */
void FrameStore_NoteCaptureDelivered(uint32_t seq);
bool FrameStore_CaptureDelivered(void);

uint32_t FrameStore_LatestSeq(void);
uint32_t FrameStore_LatestAgeMs(void);
/** Drops the latest frame (e.g. on camera disconnect). */
void FrameStore_InvalidateLatest(void);

#ifdef __cplusplus
}
#endif

#endif /* FRAME_STORE_H */
