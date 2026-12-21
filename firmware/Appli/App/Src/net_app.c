/**
  ******************************************************************************
  * @file    net_app.c
  * @brief   USB network + UDP app link (see net_app.h).
  ******************************************************************************
  *
  * lwIP raw API, NO_SYS. fw 3.7.0 (2026-12-14): the HTTP server is gone;
  * the apps talk to the board over UDP port 5005 (live video, pictures,
  * tread feed, commands). Everything is sent from NetApp_Service() (main
  * loop), a few datagrams per call, so the USB and camera paths keep running.
  */

#include "net_app.h"

#include "main.h"

#include "app_main.h"
#include "as5311_encoder.h"
#include "board_io.h"
#include "camera_lens.h"
#include "frame_store.h"
#include "jpeg_assets.h"
#include "tread_sysex.h"
#include "uvc_host.h"

#include "tusb.h"
#include "dhserver.h"
#include "dnserver.h"

#include "lwip/init.h"
#include "lwip/timeouts.h"
#include "lwip/udp.h"
#include "lwip/etharp.h"
#include "netif/ethernet.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define INIT_IP4(a, b, c, d) { PP_HTONL(LWIP_MAKEU32(a, b, c, d)) }

/* Apps only: HELLO must carry this key (same key as the 3.6.x HTTP header).
   It keeps casual clients out; it is not a security boundary (the key
   ships inside the apps). */
#define NET_APP_KEY          "bef241eb9bdc4382b2815fabdd5bd23a"
#define PLACEHOLDER_PERIOD   1000U   /* ms between "NO CAMERA" frames */
#define TREAD_EVENT_PERIOD   50U     /* ms: TREAD events, 20 readings/s */

static struct netif g_netif;
static const ip4_addr_t g_ipaddr  = INIT_IP4(192, 168, 7, 1);
static const ip4_addr_t g_netmask = INIT_IP4(255, 255, 255, 0);
static const ip4_addr_t g_gateway = INIT_IP4(0, 0, 0, 0);

/* lwIP heap (LWIP_RAM_HEAP_POINTER in lwipopts.h), in AHB SRAM. */
unsigned char g_lwip_heap[LWIP_HEAP_BYTES] __attribute__((section(".sramahb_bss"), aligned(4)));

static dhcp_entry_t g_dhcp_entries[] =
{
  { {0}, INIT_IP4(192, 168, 7, 2), 24U * 60U * 60U },
  { {0}, INIT_IP4(192, 168, 7, 3), 24U * 60U * 60U },
  { {0}, INIT_IP4(192, 168, 7, 4), 24U * 60U * 60U },
};

static const dhcp_config_t g_dhcp_config =
{
  .router = INIT_IP4(0, 0, 0, 0),
  .port = 67,
  .dns = INIT_IP4(192, 168, 7, 1),
  "usb",
  TU_ARRAY_SIZE(g_dhcp_entries),
  g_dhcp_entries
};

/*--------------------------------------------------------------------+
 * lwIP <-> TinyUSB NCM
 *--------------------------------------------------------------------*/

/* True while lwIP is inside NetApp_LinkOutput(). The wait loop there runs
   tud_task(), which can deliver a received datagram; feeding it to lwIP
   then would re-enter lwIP (NO_SYS, not re-entrant) in the middle of a
   send. tud_network_recv_cb() refuses datagrams while this is set and
   NetApp_Service() hands them over afterwards. */
static bool g_in_link_output;

static err_t NetApp_LinkOutput(struct netif *netif, struct pbuf *p)
{
  (void)netif;
  err_t result = ERR_TIMEOUT;

  g_in_link_output = true;

  for (uint32_t tries = 0U; tries < 100000U; tries++)
  {
    if (!tud_ready())
    {
      result = ERR_USE;
      break;
    }

    if (tud_network_can_xmit(p->tot_len))
    {
      tud_network_xmit(p, 0);
      result = ERR_OK;
      break;
    }

    tud_task();
  }

  g_in_link_output = false;
  return result;
}

static err_t NetApp_Ip4Output(struct netif *netif, struct pbuf *p,
                              const ip4_addr_t *addr)
{
  return etharp_output(netif, p, addr);
}

static err_t NetApp_NetifInit(struct netif *netif)
{
  netif->mtu = CFG_TUD_NET_MTU;
  netif->flags = NETIF_FLAG_BROADCAST | NETIF_FLAG_ETHARP |
                 NETIF_FLAG_LINK_UP | NETIF_FLAG_UP;
  netif->state = NULL;
  netif->name[0] = 'U';
  netif->name[1] = 'N';
  netif->linkoutput = NetApp_LinkOutput;
  netif->output = NetApp_Ip4Output;
  return ERR_OK;
}

static void NetApp_LinkCallback(struct netif *netif)
{
  tud_network_link_state(BOARD_TUD_RHPORT, netif_is_link_up(netif));
}

bool tud_network_recv_cb(const uint8_t *src, uint16_t size)
{
  if (g_in_link_output)
  {
    return false;  /* not now: NetApp_Service() retries via recv_renew */
  }

  if (size != 0U)
  {
    struct pbuf *p = pbuf_alloc(PBUF_RAW, size, PBUF_POOL);

    if (p == NULL)
    {
      return false;  /* TinyUSB keeps the packet; NetApp_Service() retries */
    }

    pbuf_take(p, src, size);

    if (g_netif.input(p, &g_netif) != ERR_OK)
    {
      pbuf_free(p);
    }

    tud_network_recv_renew();
  }

  return true;
}

uint16_t tud_network_xmit_cb(uint8_t *dst, void *ref, uint16_t arg)
{
  struct pbuf *p = (struct pbuf *)ref;
  (void)arg;
  return pbuf_copy_partial(p, dst, p->tot_len, 0);
}

void tud_network_init_cb(void)
{
  /* Nothing buffered to drop. */
}

static bool NetApp_DnsQuery(const char *name, ip4_addr_t *addr)
{
  if ((strcmp(name, "brakewise.usb") == 0) || (strcmp(name, "brakewise") == 0))
  {
    *addr = g_ipaddr;
    return true;
  }

  return false;
}

sys_prot_t sys_arch_protect(void)
{
  return 0;
}

void sys_arch_unprotect(sys_prot_t pval)
{
  (void)pval;
}

uint32_t sys_now(void)
{
  return HAL_GetTick();
}


/*--------------------------------------------------------------------+
 * JPEG helpers
 *--------------------------------------------------------------------*/

/*
 * Many UVC cameras send MJPEG frames without Huffman tables (DHT) and rely
 * on the decoder's defaults. Returns the offset of the SOS marker if the
 * frame has no DHT before it (so the standard one must be inserted there),
 * or 0 if the frame is fine as it is.
 */
static uint32_t Jpeg_DhtInsertOffset(const uint8_t *d, uint32_t len)
{
  uint32_t i = 2U;

  while ((i + 4U) <= len)
  {
    if (d[i] != 0xFFU)
    {
      return 0U;
    }

    uint8_t marker = d[i + 1U];

    if (marker == 0xFFU)
    {
      i++;
      continue;
    }

    if (marker == 0xC4U)
    {
      return 0U;  /* has its own tables */
    }

    if (marker == 0xDAU)
    {
      return i;   /* SOS reached without DHT */
    }

    i += 2U + (((uint32_t)d[i + 2U] << 8) | d[i + 3U]);
  }

  return 0U;
}


/*--------------------------------------------------------------------+
 * Status and tread JSON (sent in STATUS, TREAD and MEASUREMENT)
 *--------------------------------------------------------------------*/


/* TREAD event body: the tread probe (depth, button press count). */
static uint32_t Net_TreadJson(char *out, uint32_t size)
{
  float cpm = AS5311_Encoder_GetCountsPerMm();
  int32_t full_counts = AS5311_Encoder_GetFullLengthReferenceCounts();
  int32_t um = (int32_t)(AS5311_Encoder_GetPushedInMm() * 1000.0f);  /* 0 rest, full when flush */
  int32_t full_um = (cpm > 0.0f) ? (int32_t)(((float)full_counts / cpm) * 1000.0f + 0.5f) : 0;
  int32_t cpm_x100 = (int32_t)(cpm * 100.0f + 0.5f);
  int32_t um_abs = (um < 0) ? -um : um;

  int n = snprintf(out, size,
      "{\"mm\":%s%ld.%03ld,\"counts\":%ld,\"full_mm\":%ld.%03ld,"
      "\"full_counts\":%ld,\"cpm\":%ld.%02ld,"
      "\"button\":%lu,\"uptime_ms\":%lu}",
      (um < 0) ? "-" : "", (long)(um_abs / 1000), (long)(um_abs % 1000),
      (long)AS5311_Encoder_GetPushedInCounts(),
      (long)(full_um / 1000), (long)(full_um % 1000), (long)full_counts,
      (long)(cpm_x100 / 100), (long)(cpm_x100 % 100),
      (unsigned long)App_GetButtonPressCount(),
      (unsigned long)HAL_GetTick());

  return (n > 0) ? (uint32_t)n : 0U;
}

/* MEASUREMENT reply to BUTTON 3: the measurement just recorded. */
static uint32_t Net_MeasurementJson(char *out, uint32_t size)
{
  TreadSysEx_Measurement_t m;

  if (!App_GetLastMeasurement(&m))
  {
    int n = snprintf(out, size, "{\"ok\":false}");
    return (n > 0) ? (uint32_t)n : 0U;
  }

  int32_t m_abs = (m.depth_cmm < 0) ? -m.depth_cmm : m.depth_cmm;
  int n = snprintf(out, size,
      "{\"ok\":true,\"measurement_id\":%u,\"measurement_mm\":%s%ld.%02ld,"
      "\"measurement_valid\":%s}",
      m.measurement_id, (m.depth_cmm < 0) ? "-" : "", (long)(m_abs / 100), (long)(m_abs % 100),
      (m.status == TREAD_SYSEX_MEAS_VALID) ? "true" : "false");

  return (n > 0) ? (uint32_t)n : 0U;
}

static uint32_t Net_StatusJson(char *out, uint32_t size)
{
  TreadSysEx_Telemetry_t t;
  TreadSysEx_Measurement_t m;
  UvcInfo_t uvc = UvcHost_GetInfo();

  App_GetTelemetry(&t);

  if (!App_GetLastMeasurement(&m))
  {
    m.measurement_id = 0U;
    m.depth_cmm = 0;
    m.status = TREAD_SYSEX_MEAS_VALID;
  }

  int32_t m_abs = (m.depth_cmm < 0) ? -m.depth_cmm : m.depth_cmm;

  int n = snprintf(out, size,
      "{\"camera\":\"%s\",\"lens\":\"%c\",\"sc_mode\":\"%s\",\"lens_switch_ms\":%lu,"
      "\"camera_status\":\"%s\",\"camera_vid\":\"%04X\","
      "\"camera_pid\":\"%04X\",\"width\":%u,\"height\":%u,\"fps\":%lu,"
      "\"frames_ok\":%lu,\"frames_dropped\":%lu,\"frame_seq\":%lu,"
      "\"depth_mm\":%ld.%03ld,\"depth_counts\":%ld,"
      "\"accel\":[%d,%d,%d],\"gyro\":[%d,%d,%d],\"imu_valid\":%s,"
      "\"led1\":%u,\"led2\":%u,\"ext_led\":%s,\"ext_led_pct\":%u,\"vbus_fault\":%s,"
      "\"measurement_id\":%u,\"measurement_mm\":%s%ld.%02ld,\"measurement_valid\":%s,"
      "\"capture_id\":%u,\"capture_seq\":%lu,\"capture_busy\":%s,"
      "\"still_width\":%u,\"still_height\":%u,\"still_max_width\":%u,"
      "\"still_max_height\":%u,\"still_ms\":%lu,\"uptime_ms\":%lu}",
      (BoardIO_GetCamera() == BOARD_CAMERA_SIDE) ? "side" : "front",
      (camera_get_lens() == CAMERA_LENS_B) ? 'B' : 'A',
      (SC_MODE == SC_MODE_BUTTON) ? "button" : (SC_MODE == SC_MODE_PULSE) ? "pulse" : "level",
      (unsigned long)CameraLens_LastSwitchMs(),
      UvcHost_StatusText(uvc.status), uvc.vid, uvc.pid, uvc.width, uvc.height,
      (unsigned long)((uvc.frame_interval_100ns != 0U) ? (10000000UL / uvc.frame_interval_100ns) : 0UL),
      (unsigned long)uvc.frames_ok, (unsigned long)uvc.frames_dropped,
      (unsigned long)FrameStore_LatestSeq(),
      (long)(t.depth_um / 1000), (long)((t.depth_um < 0 ? -t.depth_um : t.depth_um) % 1000),
      (long)t.depth_counts,
      t.accel[0], t.accel[1], t.accel[2], t.gyro[0], t.gyro[1], t.gyro[2],
      ((t.flags & TREAD_SYSEX_FLAG_IMU_VALID) != 0U) ? "true" : "false",
      BoardIO_GetLedPercent(BOARD_LED_PWM_1), BoardIO_GetLedPercent(BOARD_LED_PWM_2),
      BoardIO_GetExtLed() ? "true" : "false", BoardIO_GetExtLedPercent(),
      BoardIO_CameraPowerFault() ? "true" : "false",
      m.measurement_id, (m.depth_cmm < 0) ? "-" : "", (long)(m_abs / 100), (long)(m_abs % 100),
      (m.status == TREAD_SYSEX_MEAS_VALID) ? "true" : "false",
      App_GetCaptureId(), (unsigned long)App_GetCaptureSeq(),
      App_CaptureBusy() ? "true" : "false",
      uvc.still_width, uvc.still_height, uvc.still_max_width, uvc.still_max_height,
      (unsigned long)uvc.still_ms,
      (unsigned long)HAL_GetTick());

  return (n > 0) ? (uint32_t)n : 0U;
}

/*--------------------------------------------------------------------+
 * UDP app link (fw 3.7.0): replaces the HTTP server. One app at a time.
 * See net_app.h for the protocol.
 *--------------------------------------------------------------------*/

#define UDP_LINK_PORT        5005U
#define UDP_HDR_SIZE         24U
#define UDP_CHUNK            1448U   /* 24 + 1448 + 8 UDP + 20 IP = 1500 */
#define UDP_CHUNKS_PER_POLL  8U      /* keep the main loop (USB host, MIDI) running */
#define UDP_IP_ETH_OVERHEAD  42U     /* 14 Ethernet + 20 IP + 8 UDP */
#ifndef UDP_GROUP_DEFAULT_OFF
#define UDP_GROUP_DEFAULT_OFF 1      /* one datagram per USB transfer (user choice 2026-12-14, fw 3.7.8) */
#endif
#define UDP_USB_ROOM_TRIES   500U    /* tud_task() calls before yielding (~0.5 ms) */
#define UDP_CLIENT_TIMEOUT   3000U   /* ms without HELLO: the app is gone */
#define UDP_KIND_LIVE        1U
#define UDP_KIND_STILL       2U
#define UDP_KIND_PLACEHOLDER 3U
#define UDP_STILL_RESENDS    3U      /* resend an unacknowledged still this often */
#define UDP_STILL_RESEND_MS  1000U

/* A JPEG as sent: the stored frame with the standard DHT inserted at the
   SOS marker when the camera left it out (as /stream did). */
typedef struct
{
  const uint8_t *data;
  uint32_t len;
  uint32_t sos;       /* 0 = no DHT to insert */
  uint32_t total;     /* bytes on the wire */
  uint32_t seq;
  uint16_t width;
  uint16_t height;
  uint16_t capture_id;
  uint16_t chunk;
  uint16_t chunks;
  uint8_t kind;
  bool holds_frame;   /* frame below must be released after sending */
  FrameRef_t frame;
} UdpTx_t;

static struct udp_pcb *g_udp_pcb;
static ip_addr_t g_client_addr;
static u16_t g_client_port;
static bool g_client_alive;
static bool g_group_off;                /* GROUP off: one datagram per USB transfer */
static bool g_client_events;            /* app takes the tool button (HELLO ... E) */
static uint32_t g_client_last_hello;
static uint32_t g_last_tread_tick;
static uint32_t g_last_placeholder_tick;
static uint32_t g_live_last_seq;
static UdpTx_t g_live;
static UdpTx_t g_still;
static uint32_t g_still_pushed_seq;     /* capture last pushed */
static uint32_t g_still_acked_seq;      /* capture the app said it got */
static uint32_t g_still_sent_tick;
static uint8_t g_still_resends;
static bool g_still_resend_request;
static char g_txt[1600];                /* text replies; STATUS json ~900 B */

static void Udp_SendText(const char *s, uint32_t n)
{
  if (n == 0U)
  {
    return;
  }

  struct pbuf *q = pbuf_alloc(PBUF_TRANSPORT, (u16_t)n, PBUF_RAM);

  if (q != NULL)
  {
    memcpy(q->payload, s, n);
    (void)udp_sendto(g_udp_pcb, q, &g_client_addr, g_client_port);
    pbuf_free(q);
  }
}

static void Udp_Reply(const char *s)
{
  Udp_SendText(s, (uint32_t)strlen(s));
}

/* DEBUG camlog | DEBUG looptime (what /camlog and /looptime served before
   3.7.0): plain text, sent as "DEBUG <name> <k>/<n>\n" + up to
   UDP_DEBUG_PART bytes per datagram. */
#define UDP_DEBUG_PART 1400U
static char g_debug_body[4096] __attribute__((section(".dtcm_bss")));  /* DTCM freed by LWIP_TCP 0 */

static void Udp_SendDebug(const char *name)
{
  uint32_t len;

  if (strcmp(name, "camlog") == 0)
  {
    len = (uint32_t)CamLog_Format(g_debug_body, sizeof(g_debug_body));
  }
  else if (strcmp(name, "camera") == 0)
  {
    len = UvcHost_FormatCameraInfo(g_debug_body, sizeof(g_debug_body));
  }
  else
  {
    len = App_FormatLoopTime(g_debug_body, sizeof(g_debug_body));
  }
  if (len > sizeof(g_debug_body))
  {
    len = sizeof(g_debug_body);
  }

  uint32_t parts = (len + UDP_DEBUG_PART - 1U) / UDP_DEBUG_PART;

  if (parts == 0U)
  {
    parts = 1U;
  }
  for (uint32_t k = 0U; k < parts; k++)
  {
    uint32_t off = k * UDP_DEBUG_PART;
    uint32_t n = ((len - off) < UDP_DEBUG_PART) ? (len - off) : UDP_DEBUG_PART;
    int h = snprintf(g_txt, sizeof(g_txt), "DEBUG %s %lu/%lu\n", name,
                     (unsigned long)(k + 1U), (unsigned long)parts);

    memcpy(&g_txt[h], &g_debug_body[off], n);
    Udp_SendText(g_txt, (uint32_t)h + n);
  }
}

static void Udp_TxRelease(UdpTx_t *t)
{
  if (t->holds_frame)
  {
    FrameStore_Release(&t->frame);
    t->holds_frame = false;
  }
  t->chunks = 0U;
}

static void Udp_TxSetup(UdpTx_t *t, const uint8_t *data, uint32_t len, uint8_t kind)
{
  t->data = data;
  t->len = len;
  t->sos = Jpeg_DhtInsertOffset(data, len);
  t->total = len + ((t->sos != 0U) ? JPEG_STD_DHT_SIZE : 0U);
  t->kind = kind;
  t->chunk = 0U;
  t->chunks = (uint16_t)((t->total + UDP_CHUNK - 1U) / UDP_CHUNK);
}

/* Copy bytes [off, off+n) of the JPEG as sent (DHT inserted) to dst. */
static void Udp_TxCopy(const UdpTx_t *t, uint8_t *dst, uint32_t off, uint32_t n)
{
  while (n > 0U)
  {
    const uint8_t *src;
    uint32_t avail;

    if ((t->sos == 0U) || (off < t->sos))
    {
      src = &t->data[off];
      avail = ((t->sos == 0U) ? t->len : t->sos) - off;
    }
    else if (off < (t->sos + JPEG_STD_DHT_SIZE))
    {
      src = &g_jpeg_std_dht[off - t->sos];
      avail = (t->sos + JPEG_STD_DHT_SIZE) - off;
    }
    else
    {
      uint32_t o = off - JPEG_STD_DHT_SIZE;
      src = &t->data[o];
      avail = t->len - o;
    }

    uint32_t k = (n < avail) ? n : avail;
    memcpy(dst, src, k);
    dst += k;
    off += k;
    n -= k;
  }
}

static void Put16(uint8_t *b, uint16_t v) { b[0] = (uint8_t)v; b[1] = (uint8_t)(v >> 8); }
static void Put32(uint8_t *b, uint32_t v) { Put16(b, (uint16_t)v); Put16(&b[2], (uint16_t)(v >> 16)); }

/* Send up to max chunks of t. Returns true when the whole image is out. */
/* Room on the USB link for one datagram: keeps the USB stack running for a
   short, bounded time (fw 3.7.4) - long enough to keep the link full, short
   enough that the main loop (camera, MIDI) never stalls. */
static bool Udp_WaitForUsbRoom(uint16_t size)
{
  bool room = false;

  /* Incoming packets wait (TinyUSB keeps them): one handled here could drop
     the app or start a picture while a frame is half sent. */
  g_in_link_output = true;
  for (uint32_t tries = 0U; tries < UDP_USB_ROOM_TRIES; tries++)
  {
    if (tud_network_can_xmit(size))
    {
      room = true;
      break;
    }
    tud_task();
  }
  g_in_link_output = false;
  return room;
}

static bool Udp_TxPump(UdpTx_t *t, uint32_t max)
{
  for (uint32_t k = 0U; (k < max) && (t->chunk < t->chunks); k++)
  {
    uint32_t off = (uint32_t)t->chunk * UDP_CHUNK;
    uint32_t n = t->total - off;

    if (n > UDP_CHUNK)
    {
      n = UDP_CHUNK;
    }

    /* fw 3.7.3: wait for room on the USB link here, not in LinkOutput. A slow
       host (a tablet) used to make LinkOutput give up after its spin, and the
       datagram - so the whole frame - was lost, while the main loop stalled. */
    if (!Udp_WaitForUsbRoom((uint16_t)(UDP_HDR_SIZE + n + UDP_IP_ETH_OVERHEAD)))
    {
      return false;  /* USB still busy: same datagram next poll */
    }

    struct pbuf *q = pbuf_alloc(PBUF_TRANSPORT, (u16_t)(UDP_HDR_SIZE + n), PBUF_RAM);

    if (q == NULL)
    {
      return false;  /* lwIP heap busy: next poll */
    }

    uint8_t *b = (uint8_t *)q->payload;
    b[0] = 'B';
    b[1] = 'W';
    b[2] = t->kind;
    b[3] = 0U;
    Put32(&b[4], t->seq);
    Put16(&b[8], t->chunk);
    Put16(&b[10], t->chunks);
    Put32(&b[12], t->total);
    Put16(&b[16], t->width);
    Put16(&b[18], t->height);
    Put16(&b[20], t->capture_id);
    Put16(&b[22], 0U);
    Udp_TxCopy(t, &b[UDP_HDR_SIZE], off, n);
    err_t sent = udp_sendto(g_udp_pcb, q, &g_client_addr, g_client_port);
    pbuf_free(q);
    if (sent != ERR_OK)
    {
      return false;  /* not sent: the same datagram again next poll */
    }
    t->chunk++;
  }

  return t->chunk >= t->chunks;
}

/* Start sending the held capture (a still, or a preview frame when the
   camera has no larger size). Returns false when there is none. */
static bool Udp_StartStill(void)
{
  Udp_TxRelease(&g_still);

  if (!FrameStore_AcquireCapture(&g_still.frame))
  {
    return false;
  }

  g_still.holds_frame = true;
  g_still.seq = g_still.frame.seq;
  g_still.width = g_still.frame.width;
  g_still.height = g_still.frame.height;
  g_still.capture_id = App_GetCaptureId();
  Udp_TxSetup(&g_still, g_still.frame.data, g_still.frame.length, UDP_KIND_STILL);
  g_still_pushed_seq = g_still.seq;
  g_still_sent_tick = HAL_GetTick();
  return true;
}

static void Udp_DropClient(void)
{
  g_client_alive = false;
  Udp_TxRelease(&g_live);
  Udp_TxRelease(&g_still);
}

static void Udp_OnRecv(void *arg, struct udp_pcb *pcb, struct pbuf *p,
                       const ip_addr_t *addr, u16_t port)
{
  (void)arg;
  (void)pcb;
  char msg[96];
  u16_t n = pbuf_copy_partial(p, msg, sizeof(msg) - 1U, 0);
  pbuf_free(p);
  msg[n] = '\0';

  while ((n > 0U) && ((msg[n - 1U] == '\n') || (msg[n - 1U] == '\r')))
  {
    msg[--n] = '\0';
  }

  if (strncmp(msg, "HELLO ", 6) == 0)
  {
    /* "HELLO <key>" or "HELLO <key> E": E = the app takes the tool button
       (press count in TREAD); without it the button switches the lens. */
    char *flags = strchr(&msg[6], ' ');

    if (flags != NULL)
    {
      *flags++ = '\0';
    }
    if (strcmp(&msg[6], NET_APP_KEY) != 0)
    {
      return;  /* not our app: no reply */
    }
    g_client_events = (flags != NULL) && (strchr(flags, 'E') != NULL);

    bool same = g_client_alive && ip_addr_cmp(&g_client_addr, addr) && (g_client_port == port);

    if (!same)
    {
      Udp_DropClient();
      ip_addr_copy(g_client_addr, *addr);
      g_client_port = port;
      g_client_alive = true;
      g_live_last_seq = 0U;
      g_still_pushed_seq = App_GetCaptureSeq();   /* only new pictures are pushed */
      g_still_acked_seq = g_still_pushed_seq;
    }

    g_client_last_hello = HAL_GetTick();
    int k = snprintf(g_txt, sizeof(g_txt), "OK HELLO %u.%u.%u",
                     TREAD_SYSEX_FW_VERSION_MAJOR, TREAD_SYSEX_FW_VERSION_MINOR,
                     TREAD_SYSEX_FW_VERSION_PATCH);
    Udp_SendText(g_txt, (uint32_t)k);
    return;
  }

  /* Everything else only from the registered app. */
  if (!g_client_alive || !ip_addr_cmp(&g_client_addr, addr) || (g_client_port != port))
  {
    return;
  }

  if (strcmp(msg, "BYE") == 0)
  {
    Udp_DropClient();
  }
  else if (strcmp(msg, "STATUS") == 0)
  {
    memcpy(g_txt, "STATUS ", 7U);
    uint32_t k = 7U + Net_StatusJson(&g_txt[7], sizeof(g_txt) - 7U);
    Udp_SendText(g_txt, k);
  }
  else if (strcmp(msg, "STILL") == 0)
  {
    Udp_Reply(App_RequestStill() ? "OK STILL" : "BUSY STILL");
  }
  else if (strcmp(msg, "CAPTURE") == 0)
  {
    /* Send the held picture again (the app lost part of it). */
    g_still_resend_request = true;
    Udp_Reply("OK CAPTURE");
  }
  else if (strncmp(msg, "GOT ", 4) == 0)
  {
    unsigned long seq = strtoul(&msg[4], NULL, 10);
    g_still_acked_seq = (uint32_t)seq;
    FrameStore_NoteCaptureDelivered((uint32_t)seq);
  }
  else if (strncmp(msg, "CAMERA ", 7) == 0)
  {
    const char *a = &msg[7];

    if (strcmp(a, "toggle") == 0)
    {
      (void)camera_switch_lens();
    }
    else if ((strcmp(a, "b") == 0) || (strcmp(a, "side") == 0))
    {
      App_SelectCamera(BOARD_CAMERA_SIDE);
    }
    else if ((strcmp(a, "a") == 0) || (strcmp(a, "front") == 0))
    {
      App_SelectCamera(BOARD_CAMERA_FRONT);
    }
    else
    {
      Udp_Reply("ERR CAMERA");
      return;
    }
    Udp_Reply("OK CAMERA");
  }
  else if (strncmp(msg, "LED ", 4) == 0)
  {
    char ch[8] = "";
    int v = -1;

    if ((sscanf(&msg[4], "%7s %d", ch, &v) != 2) || (v < 0) || (v > 100))
    {
      Udp_Reply("ERR LED");
      return;
    }
    if (strcmp(ch, "ext") == 0)
    {
      BoardIO_SetExtLedPercent((uint8_t)v);
    }
    else if (strcmp(ch, "2") == 0)
    {
      BoardIO_SetLedPercent(BOARD_LED_PWM_2, (uint8_t)v);
    }
    else
    {
      BoardIO_SetLedPercent(BOARD_LED_PWM_1, (uint8_t)v);
    }
    Udp_Reply("OK LED");
  }
  else if (strncmp(msg, "BUTTON ", 7) == 0)
  {
    int action = atoi(&msg[7]);

    if ((action < 1) || (action > 3))
    {
      Udp_Reply("ERR BUTTON");
    }
    else if (!App_ButtonAction((uint8_t)action))
    {
      Udp_Reply("BUSY BUTTON");
    }
    else if (action == 3)
    {
      memcpy(g_txt, "MEASUREMENT ", 12U);
      uint32_t k = 12U + Net_MeasurementJson(&g_txt[12], sizeof(g_txt) - 12U);
      Udp_SendText(g_txt, k);
    }
    else
    {
      Udp_Reply("OK BUTTON");
    }
  }
  else if ((strcmp(msg, "GROUP on") == 0) || (strcmp(msg, "GROUP off") == 0))
  {
    /* Several datagrams per USB transfer (on, the default) or one (off).
       Until the next restart. */
    bool on = (msg[7] == 'n');

    tud_network_ncm_limit_datagrams(on ? 0U : 1U);
    g_group_off = !on;
    Udp_Reply(on ? "OK GROUP on" : "OK GROUP off");
  }
  else if (strncmp(msg, "STILLSIZE", 9) == 0)
  {
    /* Test: "STILLSIZE <width>" picks the picture size to try first
       (0 = largest); "STILLSIZE" alone reports it. Until the next restart. */
    bool ok = true;

    if (msg[9] == ' ')
    {
      ok = UvcHost_SetStillWidth((uint16_t)strtoul(&msg[10], NULL, 10));
    }
    if (ok)
    {
      int k = snprintf(g_txt, sizeof(g_txt), "OK STILLSIZE %u", (unsigned)UvcHost_StillWidth());
      Udp_SendText(g_txt, (uint32_t)k);
    }
    else
    {
      Udp_Reply("ERR STILLSIZE");
    }
  }
  else if (strcmp(msg, "GROUP") == 0)
  {
    Udp_Reply(g_group_off ? "OK GROUP off" : "OK GROUP on");
  }
  else if ((strcmp(msg, "DEBUG camlog") == 0) || (strcmp(msg, "DEBUG looptime") == 0) ||
           (strcmp(msg, "DEBUG camera") == 0))
  {
    Udp_SendDebug(&msg[6]);
  }
  else
  {
    Udp_Reply("ERR UNKNOWN");
  }
}

static void Udp_Init(void)
{
  g_udp_pcb = udp_new();

  if ((g_udp_pcb != NULL) && (udp_bind(g_udp_pcb, IP_ADDR_ANY, UDP_LINK_PORT) == ERR_OK))
  {
    udp_recv(g_udp_pcb, Udp_OnRecv, NULL);
  }
}

static void Udp_Service(void)
{
  if (!g_client_alive)
  {
    return;
  }

  uint32_t now = HAL_GetTick();

  if ((now - g_client_last_hello) >= UDP_CLIENT_TIMEOUT)
  {
    Udp_DropClient();
    return;
  }

  /* Tread feed, 20 Hz (depth + button press count, as /tread.events). */
  if ((now - g_last_tread_tick) >= TREAD_EVENT_PERIOD)
  {
    g_last_tread_tick = now;
    memcpy(g_txt, "TREAD ", 6U);
    uint32_t k = 6U + Net_TreadJson(&g_txt[6], sizeof(g_txt) - 6U);
    Udp_SendText(g_txt, k);
  }

  /* A picture goes before live frames. */
  if (g_still.chunks == 0U)
  {
    uint32_t cap = App_GetCaptureSeq();

    if (g_still_resend_request ||
        ((cap != 0U) && (cap != g_still_pushed_seq) && !App_CaptureBusy()))
    {
      g_still_resend_request = false;
      g_still_resends = 0U;
      (void)Udp_StartStill();
    }
    else if ((g_still_pushed_seq != 0U) && (g_still_acked_seq != g_still_pushed_seq) &&
             (g_still_resends < UDP_STILL_RESENDS) &&
             ((now - g_still_sent_tick) >= UDP_STILL_RESEND_MS))
    {
      g_still_resends++;
      (void)Udp_StartStill();   /* no GOT yet: send it again */
    }
  }

  if (g_still.chunks != 0U)
  {
    if (Udp_TxPump(&g_still, UDP_CHUNKS_PER_POLL))
    {
      Udp_TxRelease(&g_still);
      g_still_sent_tick = now;
    }
    return;
  }

  /* Live video: the newest frame, never a stale one. */
  if (g_live.chunks == 0U)
  {
    uint32_t seq = FrameStore_LatestSeq();

    if (UvcHost_IsStreaming() && (seq != 0U) && (seq != g_live_last_seq))
    {
      if (FrameStore_AcquireLatest(&g_live.frame))
      {
        g_live.holds_frame = true;
        g_live.seq = g_live.frame.seq;
        g_live.width = g_live.frame.width;
        g_live.height = g_live.frame.height;
        g_live.capture_id = 0U;
        g_live_last_seq = g_live.seq;
        Udp_TxSetup(&g_live, g_live.frame.data, g_live.frame.length, UDP_KIND_LIVE);
      }
    }
    else if (!UvcHost_IsStreaming() && ((now - g_last_placeholder_tick) >= PLACEHOLDER_PERIOD))
    {
      g_last_placeholder_tick = now;
      g_live_last_seq = 0U;
      g_live.holds_frame = false;
      g_live.seq = 0U;
      g_live.width = 0U;
      g_live.height = 0U;
      g_live.capture_id = 0U;
      Udp_TxSetup(&g_live, g_jpeg_no_camera, JPEG_NO_CAMERA_SIZE, UDP_KIND_PLACEHOLDER);
    }
  }

  if ((g_live.chunks != 0U) && Udp_TxPump(&g_live, UDP_CHUNKS_PER_POLL))
  {
    Udp_TxRelease(&g_live);
  }
}

/*--------------------------------------------------------------------+
 * Public API
 *--------------------------------------------------------------------*/

void NetApp_Init(void)
{
  lwip_init();

  g_netif.hwaddr_len = sizeof(tud_network_mac_address);
  memcpy(g_netif.hwaddr, tud_network_mac_address, sizeof(tud_network_mac_address));
  /* The board's own MAC must differ from the host side's. */
  g_netif.hwaddr[5] ^= 0x01U;

  netif_add(&g_netif, &g_ipaddr, &g_netmask, &g_gateway, NULL,
            NetApp_NetifInit, ethernet_input);
  netif_set_default(&g_netif);
  netif_set_link_callback(&g_netif, NetApp_LinkCallback);
  netif_set_link_up(&g_netif);

  (void)dhserv_init(&g_dhcp_config);
  (void)dnserv_init(IP_ADDR_ANY, 53, NetApp_DnsQuery);

  Udp_Init();
#if UDP_GROUP_DEFAULT_OFF
  tud_network_ncm_limit_datagrams(1U);   /* one datagram per USB transfer; GROUP on re-enables grouping */
  g_group_off = true;
#endif
}

void NetApp_Service(void)
{
  /* A datagram refused by tud_network_recv_cb() (no pbuf, or lwIP busy
     sending) stays in TinyUSB's NTB and the OUT endpoint is not re-armed
     until it is taken: nothing else retries it, so without this the link
     stops receiving for good (no ping, no app) while MIDI carries on. */
  if (tud_ready())
  {
    tud_network_recv_renew();
  }

  sys_check_timeouts();
  Udp_Service();
}

bool NetApp_IsLinkUp(void)
{
  return tud_mounted() && netif_is_link_up(&g_netif);
}

/* An app connected over UDP asked for the tool button (HELLO <key> E). */
bool NetApp_HasEventListener(void)
{
  return NetApp_IsLinkUp() && g_client_alive && g_client_events;
}
