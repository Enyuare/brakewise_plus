/**
  * @file    arch/cc.h
  * @brief   lwIP compiler/platform definitions (GCC, bare metal).
  *          From the TinyUSB net_lwip_webserver example.
  */
#ifndef CC_H__
#define CC_H__

typedef int sys_prot_t;

#define PACK_STRUCT_BEGIN
#define PACK_STRUCT_STRUCT __attribute__ ((__packed__))
#define PACK_STRUCT_END
#define PACK_STRUCT_FIELD(x) x

#define LWIP_PLATFORM_DIAG(x) do { } while (0)
#define LWIP_PLATFORM_ASSERT(x) do { } while (0)

/* lwIP's own rand() for TCP ISNs and DHCP xids. */
#include <stdlib.h>
#define LWIP_RAND() ((u32_t)rand())

#endif /* CC_H__ */
