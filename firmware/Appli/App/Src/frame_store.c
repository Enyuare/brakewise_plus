/**
  ******************************************************************************
  * @file    frame_store.c
  * @brief   JPEG frame buffers (see frame_store.h).
  ******************************************************************************
  */

#include "frame_store.h"

#include "main.h"

#define SLOT_COUNT        (FRAME_STORE_COUNT + 1U)   /* live buffers + still */
#define LIVE_BASE         (FRAME_POOL_SIZE - (FRAME_STORE_COUNT * FRAME_STORE_CAPACITY))

#if (FRAME_POOL_SIZE < (FRAME_STORE_COUNT * FRAME_STORE_CAPACITY))
#error "FRAME_POOL_SIZE must hold the live buffers"
#endif

typedef struct
{
  uint32_t length;
  uint32_t seq;
  uint32_t timestamp_ms;
  uint16_t width;
  uint16_t height;
  uint16_t refs;
} FrameMeta_t;

/* AXI SRAM. 32-byte aligned for cache maintenance. */
static uint8_t g_pool[FRAME_POOL_SIZE] __attribute__((aligned(32)));
static FrameMeta_t g_meta[SLOT_COUNT];

static volatile uint8_t g_writing = FRAME_STORE_NONE;
static volatile uint8_t g_latest = FRAME_STORE_NONE;
static volatile uint8_t g_capture = FRAME_STORE_NONE;
static volatile bool g_capture_delivered;
static uint32_t g_next_seq = 1U;

static uint32_t FrameStore_Lock(void)
{
  uint32_t primask = __get_PRIMASK();
  __disable_irq();
  return primask;
}

static void FrameStore_Unlock(uint32_t primask)
{
  __set_PRIMASK(primask);
}

static uint32_t FrameStore_Offset(uint8_t index)
{
  return (index == FRAME_STORE_STILL) ? 0U : (LIVE_BASE + (uint32_t)index * FRAME_STORE_CAPACITY);
}

/* Live buffer @p index is under the held still. Call with the lock held. */
static bool FrameStore_UnderStill(uint8_t index)
{
  return (g_capture == FRAME_STORE_STILL) &&
         (FrameStore_Offset(index) < g_meta[FRAME_STORE_STILL].length);
}

static void FrameStore_SetCapture(uint8_t index)
{
  g_capture = index;
  g_capture_delivered = false;
}

void FrameStore_Init(void)
{
  for (uint8_t i = 0U; i < SLOT_COUNT; i++)
  {
    g_meta[i].length = 0U;
    g_meta[i].seq = 0U;
    g_meta[i].refs = 0U;
  }

  g_writing = FRAME_STORE_NONE;
  g_latest = FRAME_STORE_NONE;
  g_capture = FRAME_STORE_NONE;
  g_capture_delivered = false;
}

/*--------------------------------------------------------------------+
 * Live producer
 *--------------------------------------------------------------------*/

uint8_t *FrameStore_BeginWrite(uint32_t *capacity)
{
  uint32_t key = FrameStore_Lock();
  uint8_t chosen = FRAME_STORE_NONE;

  for (uint8_t i = 0U; i < FRAME_STORE_COUNT; i++)
  {
    if ((i != g_latest) && (i != g_capture) && (g_meta[i].refs == 0U) &&
        !FrameStore_UnderStill(i))
    {
      chosen = i;
      break;
    }
  }

  g_writing = chosen;
  FrameStore_Unlock(key);

  if (chosen == FRAME_STORE_NONE)
  {
    return NULL;
  }

  *capacity = FRAME_STORE_CAPACITY;
  return &g_pool[FrameStore_Offset(chosen)];
}

void FrameStore_CommitWrite(uint32_t length, uint16_t width, uint16_t height)
{
  uint32_t key = FrameStore_Lock();
  uint8_t index = g_writing;

  if ((index != FRAME_STORE_NONE) && (index != FRAME_STORE_STILL))
  {
    g_meta[index].length = length;
    g_meta[index].seq = g_next_seq++;
    g_meta[index].timestamp_ms = HAL_GetTick();
    g_meta[index].width = width;
    g_meta[index].height = height;
    g_latest = index;
    g_writing = FRAME_STORE_NONE;
  }

  FrameStore_Unlock(key);

  /* The CPU wrote the buffer; nothing else (no DMA) reads it, so no cache
     clean is needed. */
}

void FrameStore_AbortWrite(void)
{
  g_writing = FRAME_STORE_NONE;
}

/*--------------------------------------------------------------------+
 * Still producer
 *--------------------------------------------------------------------*/

uint8_t *FrameStore_BeginStill(uint32_t *capacity)
{
  uint32_t key = FrameStore_Lock();

  for (uint8_t i = 0U; i < SLOT_COUNT; i++)
  {
    if (g_meta[i].refs != 0U)
    {
      FrameStore_Unlock(key);
      return NULL;
    }
  }

  /* The still may cover every buffer: nothing in the pool survives. */
  g_latest = FRAME_STORE_NONE;
  g_capture = FRAME_STORE_NONE;
  g_capture_delivered = false;
  g_meta[FRAME_STORE_STILL].length = 0U;
  g_writing = FRAME_STORE_STILL;
  FrameStore_Unlock(key);

  *capacity = FRAME_POOL_SIZE;
  return g_pool;
}

uint32_t FrameStore_CommitStill(uint32_t length, uint16_t width, uint16_t height)
{
  uint32_t key = FrameStore_Lock();
  uint32_t seq = 0U;

  if (g_writing == FRAME_STORE_STILL)
  {
    FrameMeta_t *m = &g_meta[FRAME_STORE_STILL];

    m->length = length;
    m->seq = g_next_seq++;
    m->timestamp_ms = HAL_GetTick();
    m->width = width;
    m->height = height;
    seq = m->seq;
    FrameStore_SetCapture(FRAME_STORE_STILL);
    g_writing = FRAME_STORE_NONE;
  }

  FrameStore_Unlock(key);
  return seq;
}

void FrameStore_AbortStill(void)
{
  uint32_t key = FrameStore_Lock();

  if (g_writing == FRAME_STORE_STILL)
  {
    g_writing = FRAME_STORE_NONE;
  }

  FrameStore_Unlock(key);
}

/*--------------------------------------------------------------------+
 * Consumers
 *--------------------------------------------------------------------*/

static bool FrameStore_Acquire(uint8_t index, FrameRef_t *ref)
{
  if (index == FRAME_STORE_NONE)
  {
    return false;
  }

  g_meta[index].refs++;
  ref->index = index;
  ref->data = &g_pool[FrameStore_Offset(index)];
  ref->length = g_meta[index].length;
  ref->seq = g_meta[index].seq;
  ref->timestamp_ms = g_meta[index].timestamp_ms;
  ref->width = g_meta[index].width;
  ref->height = g_meta[index].height;
  return true;
}

bool FrameStore_AcquireLatest(FrameRef_t *ref)
{
  uint32_t key = FrameStore_Lock();
  bool ok = FrameStore_Acquire(g_latest, ref);
  FrameStore_Unlock(key);
  return ok;
}

bool FrameStore_AcquireCapture(FrameRef_t *ref)
{
  uint32_t key = FrameStore_Lock();
  bool ok = FrameStore_Acquire(g_capture, ref);
  FrameStore_Unlock(key);
  return ok;
}

void FrameStore_Release(const FrameRef_t *ref)
{
  if ((ref == NULL) || (ref->index >= SLOT_COUNT))
  {
    return;
  }

  uint32_t key = FrameStore_Lock();

  if (g_meta[ref->index].refs > 0U)
  {
    g_meta[ref->index].refs--;
  }

  FrameStore_Unlock(key);
}

uint32_t FrameStore_Capture(void)
{
  uint32_t key = FrameStore_Lock();
  uint32_t seq = 0U;

  if (g_latest != FRAME_STORE_NONE)
  {
    FrameStore_SetCapture(g_latest);
    seq = g_meta[g_capture].seq;
  }

  FrameStore_Unlock(key);
  return seq;
}

void FrameStore_PrepareStill(void)
{
  FrameStore_InvalidateLatest();
}

bool FrameStore_StillBlocksLive(void)
{
  uint32_t key = FrameStore_Lock();
  uint8_t usable = 0U;

  for (uint8_t i = 0U; i < FRAME_STORE_COUNT; i++)
  {
    if (!FrameStore_UnderStill(i))
    {
      usable++;
    }
  }

  FrameStore_Unlock(key);
  return usable < 2U;
}

bool FrameStore_DropCapture(void)
{
  uint32_t key = FrameStore_Lock();
  bool dropped = false;

  if ((g_capture != FRAME_STORE_NONE) && (g_meta[g_capture].refs == 0U))
  {
    g_capture = FRAME_STORE_NONE;
    dropped = true;
  }

  FrameStore_Unlock(key);
  return dropped;
}

void FrameStore_NoteCaptureDelivered(uint32_t seq)
{
  uint32_t key = FrameStore_Lock();

  if ((g_capture != FRAME_STORE_NONE) && (g_meta[g_capture].seq == seq))
  {
    g_capture_delivered = true;
  }

  FrameStore_Unlock(key);
}

bool FrameStore_CaptureDelivered(void)
{
  return g_capture_delivered;
}

uint32_t FrameStore_LatestSeq(void)
{
  uint8_t index = g_latest;
  return (index == FRAME_STORE_NONE) ? 0U : g_meta[index].seq;
}

uint32_t FrameStore_LatestAgeMs(void)
{
  uint8_t index = g_latest;

  if (index == FRAME_STORE_NONE)
  {
    return UINT32_MAX;
  }

  return HAL_GetTick() - g_meta[index].timestamp_ms;
}

void FrameStore_InvalidateLatest(void)
{
  uint32_t key = FrameStore_Lock();
  g_latest = FRAME_STORE_NONE;
  FrameStore_Unlock(key);
}
