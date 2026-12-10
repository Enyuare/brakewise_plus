/**
  * @file    lwipopts.h
  * @brief   lwIP options for the BrakeWise Plus USB network (CDC-NCM).
  *
  * Bare metal (NO_SYS), IPv4 only, one netif (the USB link), TCP for the
  * HTTP/MJPEG server, UDP for the DHCP and DNS servers.
  */
#ifndef LWIPOPTS_H__
#define LWIPOPTS_H__

#define NO_SYS                          1
#define SYS_LIGHTWEIGHT_PROT            0
#define MEM_ALIGNMENT                   4

/*
 * RAM placement: AXI SRAM is kept for the camera frame pool, so the lwIP
 * heap lives in the 32 KB AHB SRAM (net_app.c, section .sramahb_bss) and
 * the memp pools in DTCM (section .dtcm_bss). Neither is touched by DMA.
 * app_main.c zeroes both sections at start-up.
 */
#define LWIP_HEAP_BYTES                 (32 * 1024)
#define MEM_SIZE                        (LWIP_HEAP_BYTES - 64)
extern unsigned char g_lwip_heap[];
#define LWIP_RAM_HEAP_POINTER           g_lwip_heap
#define LWIP_DECLARE_MEMORY_ALIGNED(variable_name, size) \
  u8_t variable_name[LWIP_MEM_ALIGN_BUFFER(size)] __attribute__((section(".dtcm_bss"), aligned(4)))

#define LWIP_RAW                        0
#define LWIP_NETCONN                    0
#define LWIP_SOCKET                     0
#define LWIP_DHCP                       0
#define LWIP_AUTOIP                     0
#define LWIP_ACD                        0
#define LWIP_ICMP                       1
#define LWIP_UDP                        1
#define LWIP_TCP                        1
#define LWIP_IPV4                       1
#define LWIP_IPV6                       0
#define LWIP_DNS                        0
#define LWIP_IGMP                       0
#define ETH_PAD_SIZE                    0
#define LWIP_IP_ACCEPT_UDP_PORT(p)      ((p) == PP_NTOHS(67))

#define TCP_MSS                         (1500 - 20 - 20)
#define TCP_SND_BUF                     (6 * TCP_MSS)
#define TCP_SND_QUEUELEN                (4 * TCP_SND_BUF / TCP_MSS)
#define TCP_WND                         (4 * TCP_MSS)
#define MEMP_NUM_TCP_PCB                12  /* 8 HTTP + TIME_WAIT headroom */
#define MEMP_NUM_TCP_PCB_LISTEN         2
#define MEMP_NUM_TCP_SEG                64  /* each stream may queue TCP_SND_QUEUELEN (24) */
#define MEMP_NUM_UDP_PCB                4
#define PBUF_POOL_SIZE                  12

#define ETHARP_SUPPORT_STATIC_ENTRIES   1
#define LWIP_SINGLE_NETIF               1
#define LWIP_NETIF_LINK_CALLBACK        1
#define LWIP_MULTICAST_PING             1
#define LWIP_BROADCAST_PING             1

#define LWIP_STATS                      0
#define LWIP_STATS_DISPLAY              0
#define LWIP_CHECKSUM_ON_COPY           1

#endif /* LWIPOPTS_H__ */
