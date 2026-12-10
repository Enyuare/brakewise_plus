/**
  ******************************************************************************
  * @file    net_app.c
  * @brief   USB network + HTTP camera server (see net_app.h).
  ******************************************************************************
  *
  * lwIP raw API, NO_SYS. Every HTTP response is pushed from
  * NetApp_Service() (main loop) and from the TCP sent/poll callbacks, as
  * much as the connection's send buffer accepts each time, so a slow
  * client never blocks the USB or camera paths.
  */

#include "net_app.h"

#include "main.h"

#include "app_main.h"
#include "as5311_encoder.h"
#include "board_io.h"
#include "camera_lens.h"
#include "frame_store.h"
#include "jpeg_assets.h"
#include "uvc_host.h"

#include "tusb.h"
#include "dhserver.h"
#include "dnserver.h"

#include "lwip/init.h"
#include "lwip/timeouts.h"
#include "lwip/tcp.h"
#include "lwip/etharp.h"
#include "netif/ethernet.h"

#include <stdio.h>
#include <ctype.h>
#include <string.h>

#define INIT_IP4(a, b, c, d) { PP_HTONL(LWIP_MAKEU32(a, b, c, d)) }

#define HTTP_PORT            80U
#define HTTP_MAX_CONN        8U      /* a page holds 2 (video + tread) plus a poll; leave room for a second tab */
#define HTTP_REQ_MAX         768U    /* request line + all headers (app key check); app requests are ~250-400 B */

/* Apps only (3.6.0): no browser viewer page, and every request must carry
   the app key header. A browser cannot add the header when an address is
   typed in, so the tool cannot be viewed from a browser. This keeps casual
   viewers out; it is not a security boundary (the key ships inside the
   apps). Set HTTP_VIEWER_PAGE to 1 and HTTP_REQUIRE_APP_KEY to 0 to bring
   back the browser page for bench work. */
#define HTTP_VIEWER_PAGE      0
#define HTTP_REQUIRE_APP_KEY  1
#define HTTP_APP_KEY_HEADER   "x-brakewise-key:"
#define HTTP_APP_KEY          "bef241eb9bdc4382b2815fabdd5bd23a"
#define HTTP_HDR_MAX         320U
#define PLACEHOLDER_PERIOD   1000U   /* ms between placeholder frames */
/* A /stream or /tread.events client whose queued data has not been
   acknowledged for this long is gone or frozen (phones leave such
   connections behind): drop it so it neither holds a slot nor counts as
   an app listening for the button. */
#define HTTP_STALL_MS        6000U
#define STREAM_BOUNDARY      "brakewiseframe"
#define TREAD_EVENT_PERIOD   50U     /* ms: /tread.events sends 20 readings/s */

static struct netif g_netif;
static const ip4_addr_t g_ipaddr  = INIT_IP4(192, 168, 7, 1);
static const ip4_addr_t g_netmask = INIT_IP4(255, 255, 255, 0);
static const ip4_addr_t g_gateway = INIT_IP4(0, 0, 0, 0);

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
 * HTTP connection state
 *--------------------------------------------------------------------*/

typedef enum
{
  HTTP_READING = 0,
  HTTP_SENDING,         /* one response, close when done */
  HTTP_STREAM_WAIT,     /* MJPEG: waiting for a newer frame */
  HTTP_STREAM_SENDING,  /* MJPEG: sending one part */
  HTTP_TREAD_WAIT,      /* /tread.events: waiting for the next reading */
  HTTP_TREAD_SENDING,   /* /tread.events: sending one reading */
  HTTP_CLOSING
} HttpState_t;

typedef struct
{
  const uint8_t *data;
  uint32_t length;
} Chunk_t;

typedef struct
{
  bool used;
  struct tcp_pcb *pcb;
  HttpState_t state;
  char req[HTTP_REQ_MAX];
  uint16_t req_len;

  bool streaming;
  bool tread;              /* /tread.events */
  uint32_t client_id;      /* ?id= of the viewer page that opened it, 0 = none */
  uint32_t last_ack_tick;  /* last acknowledged data, or start of a send */
  uint32_t last_seq;
  uint32_t last_placeholder_tick;
  uint32_t last_tread_tick;

  /* Pending output: header + up to 3 body chunks + trailer. */
  char hdr[HTTP_HDR_MAX];
  Chunk_t chunks[5];
  uint8_t chunk_count;
  uint8_t chunk_index;
  uint32_t chunk_offset;

  FrameRef_t frame;
  bool holds_frame;

  bool sends_capture;     /* /capture.jpg: report delivery on a clean close */
  uint32_t capture_seq;
} HttpConn_t;

static HttpConn_t g_conns[HTTP_MAX_CONN];

/* lwIP heap (LWIP_RAM_HEAP_POINTER in lwipopts.h), in AHB SRAM. */
unsigned char g_lwip_heap[LWIP_HEAP_BYTES] __attribute__((section(".sramahb_bss"), aligned(4)));
static char g_body[1536];  /* status.json is ~900 bytes */
static char g_camlog_body[4096];  /* GET /camlog: 64 events, plain text */
static char g_tread_body[192];    /* GET /tread.json (polled with status.json) */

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
 * HTTP output
 *--------------------------------------------------------------------*/

static void Http_ReleaseFrame(HttpConn_t *c)
{
  if (c->holds_frame)
  {
    FrameStore_Release(&c->frame);
    c->holds_frame = false;
  }
}

static void Http_Close(HttpConn_t *c)
{
  Http_ReleaseFrame(c);

  if (c->pcb != NULL)
  {
    tcp_arg(c->pcb, NULL);
    tcp_recv(c->pcb, NULL);
    tcp_sent(c->pcb, NULL);
    tcp_poll(c->pcb, NULL, 0);
    tcp_err(c->pcb, NULL);

    if (tcp_close(c->pcb) != ERR_OK)
    {
      tcp_abort(c->pcb);
    }
  }

  memset(c, 0, sizeof(*c));
}

/* "key=<digits>" from @p query, or -1. */
static int Http_QueryIntEarly(const char *query, const char *key)
{
  const char *p = strstr(query, key);

  if (p == NULL)
  {
    return -1;
  }

  p += strlen(key);
  int v = 0;
  bool any = false;

  while ((*p >= '0') && (*p <= '9') && (v < 100000000))
  {
    v = (v * 10) + (*p - '0');
    p++;
    any = true;
  }

  return any ? v : -1;
}

/* A viewer page reopening its video or event stream: close the copy it
   opened before (same ?id=, same kind), which a phone may leave open. */
static void Http_ClaimClient(HttpConn_t *c, const char *query, bool tread)
{
  int id = Http_QueryIntEarly(query, "id=");

  if (id <= 0)
  {
    return;
  }

  c->client_id = (uint32_t)id;

  for (uint8_t i = 0U; i < HTTP_MAX_CONN; i++)
  {
    HttpConn_t *o = &g_conns[i];

    if ((o != c) && o->used && (o->client_id == c->client_id) &&
        ((tread && o->tread) || (!tread && o->streaming)))
    {
      Http_Close(o);
    }
  }
}

static void Http_SetOutput(HttpConn_t *c, uint32_t hdr_len)
{
  /* Nothing in flight: the stall clock starts with this send. */
  if ((c->pcb != NULL) && (c->pcb->unacked == NULL) && (c->pcb->unsent == NULL))
  {
    c->last_ack_tick = HAL_GetTick();
  }

  c->chunks[0].data = (const uint8_t *)c->hdr;
  c->chunks[0].length = hdr_len;
  c->chunk_count = 1U;
  c->chunk_index = 0U;
  c->chunk_offset = 0U;
}

static void Http_AddChunk(HttpConn_t *c, const void *data, uint32_t length)
{
  if ((length > 0U) && (c->chunk_count < TU_ARRAY_SIZE(c->chunks)))
  {
    c->chunks[c->chunk_count].data = (const uint8_t *)data;
    c->chunks[c->chunk_count].length = length;
    c->chunk_count++;
  }
}

/* Pushes as much pending output as the send buffer takes. True when done. */
static bool Http_Pump(HttpConn_t *c)
{
  bool wrote = false;

  while (c->chunk_index < c->chunk_count)
  {
    const Chunk_t *ch = &c->chunks[c->chunk_index];
    uint32_t remaining = ch->length - c->chunk_offset;
    uint32_t space = tcp_sndbuf(c->pcb);

    if (space == 0U)
    {
      break;
    }

    uint32_t n = (remaining < space) ? remaining : space;

    if (n > 0xFFFFU)
    {
      n = 0xFFFFU;
    }

    if (tcp_write(c->pcb, &ch->data[c->chunk_offset], (u16_t)n,
                  TCP_WRITE_FLAG_COPY) != ERR_OK)
    {
      break;  /* out of memory for now; retry on the next poll/sent */
    }

    wrote = true;
    c->chunk_offset += n;

    if (c->chunk_offset >= ch->length)
    {
      c->chunk_index++;
      c->chunk_offset = 0U;
    }
  }

  if (wrote)
  {
    tcp_output(c->pcb);
  }

  return c->chunk_index >= c->chunk_count;
}

static void Http_SendSimple(HttpConn_t *c, const char *status,
                            const char *type, const char *body, uint32_t body_len)
{
  int n = snprintf(c->hdr, sizeof(c->hdr),
                   "HTTP/1.1 %s\r\nContent-Type: %s\r\nContent-Length: %lu\r\n"
                   "Cache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\n"
                   "Connection: close\r\n\r\n",
                   status, type, (unsigned long)body_len);

  Http_SetOutput(c, (uint32_t)n);
  Http_AddChunk(c, body, body_len);
  c->state = HTTP_SENDING;
}

/* Queues one JPEG (with DHT inserted if needed). @p part selects the MJPEG
   multipart framing instead of a standalone HTTP response. */
static void Http_QueueJpeg(HttpConn_t *c, const uint8_t *jpeg, uint32_t len,
                           bool part, const char *extra_headers)
{
  uint32_t sos = Jpeg_DhtInsertOffset(jpeg, len);
  uint32_t total = len + ((sos != 0U) ? JPEG_STD_DHT_SIZE : 0U);
  int n;

  if (part)
  {
    n = snprintf(c->hdr, sizeof(c->hdr),
                 "--" STREAM_BOUNDARY "\r\nContent-Type: image/jpeg\r\n"
                 "Content-Length: %lu\r\n\r\n", (unsigned long)total);
  }
  else
  {
    n = snprintf(c->hdr, sizeof(c->hdr),
                 "HTTP/1.1 200 OK\r\nContent-Type: image/jpeg\r\n"
                 "Content-Length: %lu\r\nCache-Control: no-store\r\n"
                 "Access-Control-Allow-Origin: *\r\n%sConnection: close\r\n\r\n",
                 (unsigned long)total, (extra_headers != NULL) ? extra_headers : "");
  }

  Http_SetOutput(c, (uint32_t)n);

  if (sos != 0U)
  {
    Http_AddChunk(c, jpeg, sos);
    Http_AddChunk(c, g_jpeg_std_dht, JPEG_STD_DHT_SIZE);
    Http_AddChunk(c, &jpeg[sos], len - sos);
  }
  else
  {
    Http_AddChunk(c, jpeg, len);
  }

  if (part)
  {
    Http_AddChunk(c, "\r\n", 2U);
  }
}

/*--------------------------------------------------------------------+
 * Routes
 *--------------------------------------------------------------------*/

#if HTTP_VIEWER_PAGE
static const char g_index_html[] =
  "<!doctype html><html><head><meta charset=utf-8>"
  "<meta name=viewport content='width=device-width,initial-scale=1'>"
  "<title>BrakeWise Plus</title><style>"
  "body{margin:0;font-family:system-ui,sans-serif;background:#16181d;color:#e6e6e6}"
  "main{max-width:720px;margin:auto;padding:12px}"
  "img{width:100%;background:#000;border-radius:6px}"
  "button{font-size:16px;padding:10px 14px;margin:4px;border-radius:6px;border:0}"
  "pre{background:#22252c;padding:8px;border-radius:6px;overflow:auto}"
  ".card{background:#22252c;border-radius:6px;padding:10px;margin:8px 0}"
  "#tm{font-size:56px;font-weight:600;font-variant-numeric:tabular-nums}"
  ".bar{background:#16181d;height:24px;border-radius:6px;overflow:hidden}"
  "#tb{height:100%;width:0;background:#4caf50}"
  ".chk{display:inline-block;padding:4px 10px;margin:6px 6px 0 0;border-radius:12px;background:#3a3d45}"
  ".on{background:#2e7d32}"
  /* Button menu prompt (3.5.0) */
  "#bm{display:none;position:fixed;inset:0;background:rgba(0,0,0,.65);align-items:center;justify-content:center}"
  "#bm div{background:#22252c;border-radius:10px;padding:18px;width:min(92%,360px);text-align:center}"
  "#bm button{display:block;width:100%;margin:8px 0;font-size:18px;padding:14px;background:#2e7d32;color:#fff}"
  "#bm .x{background:#3a3d45}"
  "</style></head><body><main><h3>BrakeWise Plus</h3>"
  "<img id=cam alt='camera' onerror='vr()' onclick='vn()' title='tap to restart video'>"
  "<div><button onclick=\"cs('/camera?a')\">Lens A</button>"
  "<button onclick=\"cs('/camera?b')\">Lens B</button>"
  "<button onclick=\"cs('/camera?toggle')\">Switch lens</button>"
  "<button onclick='tk()'>Take still</button>"
  "<a href='/capture.jpg'><button>Last capture</button></a></div>"
  "<div class=card id=pc style='display:none'><b>Last picture</b> <span id=pn></span>"
  "<a id=pa download><img id=pv style='margin-top:6px'></a></div>"
  "<div class=card><b>Lights</b><br>"
  "LEDs <input type=range min=0 max=100 value=0 oninput=\"lv('1',this.value)\"> <span id=v1>0</span>%</div>"
  "<div class=card><b>Tread probe test</b>"
  "<div id=tm>--.-- mm</div>"
  "<div class=bar><div id=tb></div></div>"
  "<div id=ti style='margin-top:6px;opacity:.8'></div>"
  "<span id=cr class=chk>rest (0.00)</span><span id=cf class=chk>flush (full length)</span>"
  "<div><button onclick='rs()'>Reset min/max</button>"
  "<button onclick='mk()'>Mark reading</button>"
  "<button onclick='ml.length=0;sm()'>Clear marks</button></div>"
  "<div id=tl style='font-variant-numeric:tabular-nums'></div></div>"
  "<div class=card><b>Tool button</b><div id=ba>Press the tool's button: a prompt opens here.</div>"
  "<div id=br style='font-variant-numeric:tabular-nums'></div></div>"
  "<pre id=s></pre></main>"
  "<div id=bm><div><b>Tool button</b><p>What do you want to do?</p>"
  "<button onclick='ba(1)'>Switch camera</button>"
  "<button onclick='ba(2)'>Take picture</button>"
  "<button onclick='ba(3)'>Record tread depth</button>"
  "<button class=x onclick='bx()'>Cancel</button></div></div><script>"
  "const PID=1+Math.floor(Math.random()*99999999);"
  "function go(u){fetch(u)}"
  "let lt={};function lv(c,v){document.getElementById('v'+c).textContent=v;clearTimeout(lt[c]);"
  "lt[c]=setTimeout(()=>go('/led?ch='+c+'&v='+v),60)}"
  "let mn=1e9,mx=-1e9,cur=null,ml=[];"
  "function $(i){return document.getElementById(i)}"
  "function rs(){mn=1e9;mx=-1e9;$('cr').className=$('cf').className='chk'}"
  "function mk(){if(cur!==null){ml.push(cur.mm.toFixed(2));sm()}}"
  "function sm(){$('tl').textContent=ml.length?'Marks (mm): '+ml.join('  '):''}"
  "function sh(d){cur=d;"
  "mn=Math.min(mn,d.mm);mx=Math.max(mx,d.mm);"
  "$('tm').textContent=d.mm.toFixed(2)+' mm';"
  "$('tb').style.width=Math.max(0,Math.min(100,100*d.mm/d.full_mm))+'%';"
  "$('ti').textContent='counts '+d.counts+' / '+d.full_counts+'  |  min '+mn.toFixed(2)+'  max '+mx.toFixed(2)+"
  "'  range '+(mx-mn).toFixed(2)+' mm  |  pin '+d.full_mm.toFixed(2)+' mm, '+d.cpm.toFixed(2)+' counts/mm';"
  "if(d.mm<=0.1)$('cr').className='chk on';if(d.mm>=d.full_mm-0.1)$('cf').className='chk on';"
  "if(d.button!==undefined){if(bc!==null&&d.button>bc)bo(d.button);bc=d.button}}"
  /* Button menu: the "button" count in /tread.events goes up per press. */
  "let bc=null,rl=[];"
  "function bt(){return new Date().toLocaleTimeString()}"
  "function bo(n){$('bm').style.display='flex';$('ba').textContent=bt()+'  press #'+n+': choose an action'}"
  "function bx(){$('bm').style.display='none';$('ba').textContent=bt()+'  prompt cancelled'}"
  "async function ba(a){$('bm').style.display='none';"
  "const nm=['','Switch camera','Take picture','Record tread depth'][a];"
  "let p0=a==2?await ci():-1;"
  "try{let r=await fetch('/button?action='+a);let t=r.ok?'OK':'FAILED ('+r.status+')';"
  "if(a==3&&r.ok){let j=await r.json();"
  "t=j.ok?(j.measurement_valid?j.measurement_mm.toFixed(2)+' mm':'INVALID ('+j.measurement_mm.toFixed(2)+' mm)'):'no measurement';"
  "rl.unshift('#'+j.measurement_id+'  '+t);$('br').textContent='Recorded: '+rl.slice(0,8).join('   ')}"
  "if(a==2&&r.ok){t+=' - saving to Downloads';wp(p0)}"
  "if(a==1&&r.ok)vs(900);"
  "$('ba').textContent=bt()+'  '+nm+': '+t}catch(e){$('ba').textContent=bt()+'  '+nm+': no answer'}}"
  /* Pictures: wait for the still, then save it to the browser's Downloads
     and show it (the tool keeps only the last one, in RAM). */
  "async function ci(){try{let j=await (await fetch('/status.json')).json();return j.capture_id}catch(e){return -1}}"
  "function sl(m){$('ba').textContent=bt()+'  '+m}"
  "async function tk(){let p0=await ci();let r=await fetch('/still');"
  "if(r.status==202){sl('Taking picture...');wp(p0)}else sl('Picture: busy, try again')}"
  "async function wp(p0){let t0=Date.now();"
  "while(Date.now()-t0<12000){await new Promise(z=>setTimeout(z,300));"
  "let j;try{j=await (await fetch('/status.json')).json()}catch(e){continue}"
  "if(j.capture_id!==p0&&!j.capture_busy)return dl(j.capture_id)}"
  "sl('Picture: timed out')}"
  "async function dl(id){for(let i=0;i<10;i++){let r=await fetch('/capture.jpg?'+id);"
  "if(r.ok){let b=await r.blob(),u=URL.createObjectURL(b),d=new Date(),"
  "p=x=>String(x).padStart(2,'0'),"
  "n='brakewise_'+d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+'_'+p(d.getHours())+p(d.getMinutes())+p(d.getSeconds())+'.jpg';"
  "let a=$('pa');a.href=u;a.download=n;$('pv').src=u;$('pn').textContent=n+' ('+r.headers.get('X-Image-Width')+'x'+r.headers.get('X-Image-Height')+')';"
  "$('pc').style.display='block';let k=document.createElement('a');k.href=u;k.download=n;document.body.appendChild(k);k.click();k.remove();"
  "sl('Picture saved to Downloads: '+n);vs(1500);return}"
  "await new Promise(z=>setTimeout(z,400))}sl('Picture: download failed')}"
  /* Depth + button feed: reopen it when it goes quiet for 3 s (phones
     can stall it without an error). */
  "let es=null,lm=Date.now();"
  "function ts(){if(es)es.close();lm=Date.now();es=new EventSource('/tread.events?id='+PID);"
  "es.onmessage=e=>{lm=Date.now();sh(JSON.parse(e.data))};"
  "es.onerror=()=>{$('tm').textContent='reconnecting';es.close();es=null;setTimeout(ts,1000)}}"
  "setInterval(()=>{if(es&&Date.now()-lm>3000)ts()},1000);"
  "ts();"
  /* Video: an <img> MJPEG stream never retries on its own, so reopen it
     after an error, and restart it if no frame arrived for 5 s. */
  "let ct=null;function vr(){clearTimeout(ct);ct=setTimeout(vn,1000)}"
  /* Phones (Safari) can freeze the MJPEG <img> after a download prompt or
     a pause and never resume, while the tool keeps sending: reopen it
     after pictures, lens switches, returning to the page, or a tap.
     Seamless: the new stream loads in a hidden <img> while the old one
     keeps showing its last frame (the ?id= claim closes the old
     connection on the tool), and they swap when the first new frame has
     arrived, or after 5 s. No black gap. */
  "let vq=null;"
  "function vn(){let o=$('cam');if(vq){vq.onload=vq.onerror=null;vq.src='';vq.remove()}"
  "let n=new Image(),t0=Date.now(),k;vq=n;n.alt='camera';n.title=o.title;n.onclick=vn;n.style.display='none';"
  "let sw=()=>{clearInterval(k);if(vq!==n)return;vq=null;n.onload=null;n.onerror=vr;"
  "o.removeAttribute('id');n.id='cam';n.style.display='';o.remove();o.src=''};"
  "n.onload=sw;n.onerror=()=>{sw();vr()};"
  "k=setInterval(()=>{if(n.naturalWidth>0||Date.now()-t0>5000)sw()},100);"
  "o.onerror=null;o.after(n);n.src='/stream?id='+PID+'&t='+Date.now()}"
  "function vs(d){clearTimeout(ct);ct=setTimeout(vn,d)}"
  "function cs(u){fetch(u).then(()=>vs(900))}"
  "document.addEventListener('visibilitychange',()=>{if(!document.hidden){vs(300);ts()}});"
  "vn();"
  "addEventListener('pageshow',()=>vs(300));addEventListener('focus',()=>vs(300));"
  "let lf=-1,lc=Date.now();"
  "function cw(f){if(f!==lf){lf=f;lc=Date.now()}else if(Date.now()-lc>5000){lc=Date.now();vr()}}"
  "async function st(){try{let r=await fetch('/status.json');"
  "let j=await r.json();cw(j.frame_seq);"
  "document.getElementById('s').textContent=JSON.stringify(j,null,1)}catch(e){}}"
  "setInterval(st,1000);st();</script></body></html>";
#endif /* HTTP_VIEWER_PAGE */

/* GET /tread.json: the tread probe alone, small enough to poll at 5 Hz
   next to the video stream. */
static uint32_t Http_TreadJson(char *out, uint32_t size)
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

/* GET /button?action=3 reply: the measurement just recorded. */
static uint32_t Http_MeasurementJson(char *out, uint32_t size)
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

static uint32_t Http_StatusJson(char *out, uint32_t size)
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

static int Http_QueryInt(const char *query, const char *key, int fallback)
{
  const char *p = strstr(query, key);

  if (p == NULL)
  {
    return fallback;
  }

  p += strlen(key);
  int v = 0;
  bool any = false;

  while ((*p >= '0') && (*p <= '9'))
  {
    v = (v * 10) + (*p - '0');
    p++;
    any = true;
  }

  return any ? v : fallback;
}

#if HTTP_REQUIRE_APP_KEY
/* True if a header line "X-BrakeWise-Key: <HTTP_APP_KEY>" follows the
   request line (header name case-insensitive, value exact). */
static bool Http_HasAppKey(const char *req)
{
  static const char name[] = HTTP_APP_KEY_HEADER;
  const uint32_t name_len = sizeof(name) - 1U;
  const uint32_t key_len = sizeof(HTTP_APP_KEY) - 1U;
  const char *line = strstr(req, "\r\n");

  while (line != NULL)
  {
    line += 2;
    if ((line[0] == '\r') || (line[0] == '\0'))
    {
      break;  /* end of headers */
    }

    uint32_t i = 0U;
    while ((i < name_len) && (line[i] != '\0') &&
           ((char)tolower((unsigned char)line[i]) == name[i]))
    {
      i++;
    }

    if (i == name_len)
    {
      const char *v = &line[name_len];
      while ((*v == ' ') || (*v == '\t'))
      {
        v++;
      }
      return (strncmp(v, HTTP_APP_KEY, key_len) == 0) &&
             ((v[key_len] == '\r') || (v[key_len] == ' ') || (v[key_len] == '\t'));
    }

    line = strstr(line, "\r\n");
  }

  return false;
}
#endif

static void Http_Route(HttpConn_t *c)
{
#if HTTP_REQUIRE_APP_KEY
  if (!Http_HasAppKey(c->req))
  {
    static const char denied[] = "BrakeWise app required\n";
    Http_SendSimple(c, "403 Forbidden", "text/plain", denied, sizeof(denied) - 1U);
    return;
  }
#endif

  char *path = &c->req[4];  /* after "GET " */
  char *end = strchr(path, ' ');

  if (end != NULL)
  {
    *end = '\0';
  }

  char *query = strchr(path, '?');

  if (query != NULL)
  {
    *query++ = '\0';
  }
  else
  {
    query = "";
  }

#if HTTP_VIEWER_PAGE
  if ((strcmp(path, "/") == 0) || (strcmp(path, "/index.html") == 0))
  {
    Http_SendSimple(c, "200 OK", "text/html; charset=utf-8", g_index_html,
                    sizeof(g_index_html) - 1U);
  }
  else
#endif
  if (strcmp(path, "/stream") == 0)
  {
    int n = snprintf(c->hdr, sizeof(c->hdr),
                     "HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; "
                     "boundary=" STREAM_BOUNDARY "\r\nCache-Control: no-store\r\n"
                     "Access-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n");
    Http_SetOutput(c, (uint32_t)n);
    Http_ClaimClient(c, query, false);
    c->streaming = true;
    c->last_seq = 0U;
    c->state = HTTP_STREAM_SENDING;
  }
  else if (strcmp(path, "/snapshot.jpg") == 0)
  {
    if (FrameStore_AcquireLatest(&c->frame))
    {
      c->holds_frame = true;
      Http_QueueJpeg(c, c->frame.data, c->frame.length, false, NULL);
    }
    else
    {
      Http_QueueJpeg(c, g_jpeg_no_camera, JPEG_NO_CAMERA_SIZE, false, NULL);
    }
    c->state = HTTP_SENDING;
  }
  else if (strcmp(path, "/capture.jpg") == 0)
  {
    if (App_CaptureBusy())
    {
      static const char msg[] = "capture in progress\n";
      Http_SendSimple(c, "503 Service Unavailable", "text/plain", msg, sizeof(msg) - 1U);
    }
    else if (FrameStore_AcquireCapture(&c->frame))
    {
      static char extra[192];
      snprintf(extra, sizeof(extra),
               "X-Capture-Id: %u\r\nX-Frame-Seq: %lu\r\nX-Capture-Kind: %s\r\n"
               "X-Image-Width: %u\r\nX-Image-Height: %u\r\n",
               App_GetCaptureId(), (unsigned long)c->frame.seq,
               (c->frame.index == FRAME_STORE_STILL) ? "still" : "preview",
               c->frame.width, c->frame.height);
      c->holds_frame = true;
      c->sends_capture = true;
      c->capture_seq = c->frame.seq;
      Http_QueueJpeg(c, c->frame.data, c->frame.length, false, extra);
      c->state = HTTP_SENDING;
    }
    else
    {
      static const char msg[] = "no capture yet\n";
      Http_SendSimple(c, "404 Not Found", "text/plain", msg, sizeof(msg) - 1U);
    }
  }
  else if (strcmp(path, "/still") == 0)
  {
    if (App_RequestStill())
    {
      static const char ok[] = "taking still\n";
      Http_SendSimple(c, "202 Accepted", "text/plain", ok, sizeof(ok) - 1U);
    }
    else
    {
      static const char busy[] = "still in progress\n";
      Http_SendSimple(c, "503 Service Unavailable", "text/plain", busy, sizeof(busy) - 1U);
    }
  }
  else if (strcmp(path, "/button") == 0)
  {
    /* Button menu answer (3.5.0): action=1 switch lens, 2 take a picture,
       3 record the tread depth (replies with the measurement). */
    int action = Http_QueryInt(query, "action=", -1);

    if ((action < 1) || (action > 3))
    {
      static const char bad[] = "action must be 1, 2 or 3\n";
      Http_SendSimple(c, "400 Bad Request", "text/plain", bad, sizeof(bad) - 1U);
    }
    else if (!App_ButtonAction((uint8_t)action))
    {
      static const char busy[] = "busy\n";
      Http_SendSimple(c, "503 Service Unavailable", "text/plain", busy, sizeof(busy) - 1U);
    }
    else if (action == 3)
    {
      uint32_t n = Http_MeasurementJson(g_body, sizeof(g_body));
      Http_SendSimple(c, "200 OK", "application/json", g_body, n);
    }
    else
    {
      static const char ok[] = "ok\n";
      Http_SendSimple(c, "200 OK", "text/plain", ok, sizeof(ok) - 1U);
    }
  }
  else if (strcmp(path, "/status.json") == 0)
  {
    uint32_t n = Http_StatusJson(g_body, sizeof(g_body));
    Http_SendSimple(c, "200 OK", "application/json", g_body, n);
  }
  else if (strcmp(path, "/tread.events") == 0)
  {
    /* Server-sent events: one connection, a reading every 50 ms. */
    int n = snprintf(c->hdr, sizeof(c->hdr),
                     "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n"
                     "Cache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\n"
                     "Connection: close\r\n\r\n");
    Http_SetOutput(c, (uint32_t)n);
    Http_ClaimClient(c, query, true);
    c->tread = true;
    c->last_tread_tick = HAL_GetTick() - TREAD_EVENT_PERIOD;
    c->state = HTTP_TREAD_SENDING;
  }
  else if (strcmp(path, "/tread.json") == 0)
  {
    uint32_t n = Http_TreadJson(g_tread_body, sizeof(g_tread_body));
    Http_SendSimple(c, "200 OK", "application/json", g_tread_body, n);
  }
  else if (strcmp(path, "/looptime") == 0)
  {
    uint32_t n = App_FormatLoopTime(g_camlog_body, sizeof(g_camlog_body));
    Http_SendSimple(c, "200 OK", "text/plain", g_camlog_body, n);
  }
  else if (strcmp(path, "/camlog") == 0)
  {
    size_t n = CamLog_Format(g_camlog_body, sizeof(g_camlog_body));
    Http_SendSimple(c, "200 OK", "text/plain", g_camlog_body, (uint32_t)n);
  }
  else if (strcmp(path, "/camera") == 0)
  {
    /* Dual-lens head (3.4.0): ?a / ?front = lens A, ?b / ?side = lens B,
       ?toggle = the other lens. */
    if (strstr(query, "toggle") != NULL)
    {
      (void)camera_switch_lens();
    }
    else if ((strstr(query, "side") != NULL) || (strcmp(query, "b") == 0))
    {
      App_SelectCamera(BOARD_CAMERA_SIDE);
    }
    else if ((strstr(query, "front") != NULL) || (strcmp(query, "a") == 0))
    {
      App_SelectCamera(BOARD_CAMERA_FRONT);
    }

    static const char ok[] = "ok\n";
    Http_SendSimple(c, "200 OK", "text/plain", ok, sizeof(ok) - 1U);
  }
  else if (strcmp(path, "/led") == 0)
  {
    int v = Http_QueryInt(query, "v=", -1);

    if ((v >= 0) && (v <= 100))
    {
      if (strstr(query, "ch=ext") != NULL)
      {
        BoardIO_SetExtLedPercent((uint8_t)v);
      }
      else if (strstr(query, "ch=2") != NULL)
      {
        BoardIO_SetLedPercent(BOARD_LED_PWM_2, (uint8_t)v);
      }
      else
      {
        BoardIO_SetLedPercent(BOARD_LED_PWM_1, (uint8_t)v);
      }
    }

    static const char ok[] = "ok\n";
    Http_SendSimple(c, "200 OK", "text/plain", ok, sizeof(ok) - 1U);
  }
  else
  {
    static const char nf[] = "not found\n";
    Http_SendSimple(c, "404 Not Found", "text/plain", nf, sizeof(nf) - 1U);
  }
}

/*--------------------------------------------------------------------+
 * Per-connection progress
 *--------------------------------------------------------------------*/

static void Http_Progress(HttpConn_t *c)
{
  if (!c->used || (c->pcb == NULL))
  {
    return;
  }

  switch (c->state)
  {
    case HTTP_SENDING:
      if (Http_Pump(c))
      {
        Http_ReleaseFrame(c);
        c->state = HTTP_CLOSING;
      }
      break;

    case HTTP_STREAM_SENDING:
      if (Http_Pump(c))
      {
        Http_ReleaseFrame(c);
        c->state = HTTP_STREAM_WAIT;
      }
      break;

    case HTTP_STREAM_WAIT:
    {
      uint32_t now = HAL_GetTick();
      uint32_t seq = FrameStore_LatestSeq();

      if (UvcHost_IsStreaming() && (seq != 0U) && (seq != c->last_seq))
      {
        if (FrameStore_AcquireLatest(&c->frame))
        {
          c->holds_frame = true;
          c->last_seq = c->frame.seq;
          Http_QueueJpeg(c, c->frame.data, c->frame.length, true, NULL);
          c->state = HTTP_STREAM_SENDING;
        }
      }
      else if (!UvcHost_IsStreaming() &&
               ((now - c->last_placeholder_tick) >= PLACEHOLDER_PERIOD))
      {
        c->last_placeholder_tick = now;
        c->last_seq = 0U;
        Http_QueueJpeg(c, g_jpeg_no_camera, JPEG_NO_CAMERA_SIZE, true, NULL);
        c->state = HTTP_STREAM_SENDING;
      }
      break;
    }

    case HTTP_TREAD_SENDING:
      if (Http_Pump(c))
      {
        c->state = HTTP_TREAD_WAIT;
      }
      break;

    case HTTP_TREAD_WAIT:
    {
      uint32_t now = HAL_GetTick();

      if ((now - c->last_tread_tick) >= TREAD_EVENT_PERIOD)
      {
        c->last_tread_tick = now;
        memcpy(c->hdr, "data: ", 6U);
        uint32_t n = 6U + Http_TreadJson(&c->hdr[6], sizeof(c->hdr) - 8U);
        c->hdr[n++] = '\n';
        c->hdr[n++] = '\n';
        Http_SetOutput(c, n);
        c->state = HTTP_TREAD_SENDING;
      }
      break;
    }

    case HTTP_CLOSING:
      /* Close once everything queued has been acknowledged. */
      if (c->pcb->unacked == NULL && c->pcb->unsent == NULL)
      {
        if (c->sends_capture)
        {
          FrameStore_NoteCaptureDelivered(c->capture_seq);
        }
        Http_Close(c);
      }
      break;

    case HTTP_READING:
    default:
      break;
  }
}

/*--------------------------------------------------------------------+
 * lwIP callbacks
 *--------------------------------------------------------------------*/

static err_t Http_OnRecv(void *arg, struct tcp_pcb *pcb, struct pbuf *p, err_t err)
{
  HttpConn_t *c = (HttpConn_t *)arg;
  (void)err;

  if (c == NULL)
  {
    if (p != NULL)
    {
      pbuf_free(p);
    }
    return ERR_OK;
  }

  if (p == NULL)
  {
    /* Client closed. */
    Http_Close(c);
    return ERR_OK;
  }

  tcp_recved(pcb, p->tot_len);

  if (c->state == HTTP_READING)
  {
    uint16_t room = (uint16_t)(sizeof(c->req) - 1U - c->req_len);
    uint16_t n = pbuf_copy_partial(p, &c->req[c->req_len],
                                   (p->tot_len < room) ? p->tot_len : room, 0);
    c->req_len = (uint16_t)(c->req_len + n);
    c->req[c->req_len] = '\0';

    /* Wait for the whole header block: the app key is a header. */
    if ((strstr(c->req, "\r\n\r\n") != NULL) || (c->req_len >= (sizeof(c->req) - 1U)))
    {
      if (strncmp(c->req, "GET ", 4) == 0)
      {
        Http_Route(c);
      }
      else
      {
        static const char bad[] = "only GET\n";
        Http_SendSimple(c, "405 Method Not Allowed", "text/plain", bad, sizeof(bad) - 1U);
      }

      Http_Progress(c);
    }
  }

  pbuf_free(p);
  return ERR_OK;
}

static err_t Http_OnSent(void *arg, struct tcp_pcb *pcb, u16_t len)
{
  HttpConn_t *c = (HttpConn_t *)arg;
  (void)pcb;
  (void)len;

  if (c != NULL)
  {
    c->last_ack_tick = HAL_GetTick();
  }

  Http_Progress(c);
  return ERR_OK;
}

static err_t Http_OnPoll(void *arg, struct tcp_pcb *pcb)
{
  HttpConn_t *c = (HttpConn_t *)arg;

  if ((c != NULL) && c->used && (c->streaming || c->tread) &&
      ((pcb->unacked != NULL) || (pcb->unsent != NULL) || (c->chunk_index < c->chunk_count)) &&
      ((HAL_GetTick() - c->last_ack_tick) >= HTTP_STALL_MS))
  {
    /* Frozen client: abort (tcp_close would wait for it forever). */
    Http_ReleaseFrame(c);
    tcp_arg(pcb, NULL);
    tcp_recv(pcb, NULL);
    tcp_sent(pcb, NULL);
    tcp_poll(pcb, NULL, 0);
    tcp_err(pcb, NULL);
    memset(c, 0, sizeof(*c));
    tcp_abort(pcb);
    return ERR_ABRT;
  }

  Http_Progress(c);
  return ERR_OK;
}

static void Http_OnErr(void *arg, err_t err)
{
  HttpConn_t *c = (HttpConn_t *)arg;
  (void)err;

  if (c != NULL)
  {
    /* The pcb is already gone. */
    c->pcb = NULL;
    Http_ReleaseFrame(c);
    memset(c, 0, sizeof(*c));
  }
}

static err_t Http_OnAccept(void *arg, struct tcp_pcb *pcb, err_t err)
{
  (void)arg;

  if ((err != ERR_OK) || (pcb == NULL))
  {
    return ERR_VAL;
  }

  HttpConn_t *c = NULL;

  for (uint8_t i = 0U; i < HTTP_MAX_CONN; i++)
  {
    if (!g_conns[i].used)
    {
      c = &g_conns[i];
      break;
    }
  }

  if (c == NULL)
  {
    tcp_abort(pcb);
    return ERR_ABRT;
  }

  memset(c, 0, sizeof(*c));
  c->used = true;
  c->pcb = pcb;
  c->state = HTTP_READING;
  c->last_ack_tick = HAL_GetTick();

  tcp_setprio(pcb, TCP_PRIO_MIN);
  tcp_nagle_disable(pcb);
  tcp_arg(pcb, c);
  tcp_recv(pcb, Http_OnRecv);
  tcp_sent(pcb, Http_OnSent);
  tcp_poll(pcb, Http_OnPoll, 2);
  tcp_err(pcb, Http_OnErr);
  return ERR_OK;
}

/*--------------------------------------------------------------------+
 * Public interface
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

  struct tcp_pcb *listen = tcp_new();

  if (listen != NULL)
  {
    if (tcp_bind(listen, IP_ADDR_ANY, HTTP_PORT) == ERR_OK)
    {
      listen = tcp_listen(listen);
      tcp_accept(listen, Http_OnAccept);
    }
  }
}

void NetApp_Service(void)
{
  /* A datagram refused by tud_network_recv_cb() (no pbuf, or lwIP busy
     sending) stays in TinyUSB's NTB and the OUT endpoint is not re-armed
     until it is taken: nothing else retries it, so without this the link
     stops receiving for good (no ping, no HTTP) while MIDI carries on. */
  if (tud_ready())
  {
    tud_network_recv_renew();
  }

  sys_check_timeouts();

  for (uint8_t i = 0U; i < HTTP_MAX_CONN; i++)
  {
    Http_Progress(&g_conns[i]);
  }
}

bool NetApp_IsLinkUp(void)
{
  return tud_mounted() && netif_is_link_up(&g_netif);
}

bool NetApp_HasEventListener(void)
{
  if (!NetApp_IsLinkUp())
  {
    return false;
  }

  for (uint8_t i = 0U; i < HTTP_MAX_CONN; i++)
  {
    if (g_conns[i].used &&
        ((g_conns[i].state == HTTP_TREAD_WAIT) || (g_conns[i].state == HTTP_TREAD_SENDING)))
    {
      return true;
    }
  }

  return false;
}
