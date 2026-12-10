/**
  ******************************************************************************
  * @file    net_app.h
  * @brief   USB network (CDC-NCM) + lwIP + DHCP/DNS + HTTP camera server.
  ******************************************************************************
  *
  * The board is 192.168.7.1 (also http://brakewise.usb). The phone, tablet
  * or computer gets 192.168.7.2-4 from the board's DHCP server.
  *
  *   GET /              viewer page (live stream + status + controls)
  *   GET /stream        live MJPEG (multipart/x-mixed-replace)
  *   GET /snapshot.jpg  latest frame
  *   GET /still         take a full-resolution still (202; 503 while busy)
  *   GET /capture.jpg   the last still (headers X-Capture-Id, X-Frame-Seq)
  *   GET /status.json   camera, depth, IMU, LEDs
  *   GET /camera?front | /camera?side          select camera
  *   GET /led?ch=1&v=0..100 | ch=2 | ch=ext    illumination
  *
  * A "NO CAMERA" placeholder is served whenever no camera is streaming.
  */

#ifndef NET_APP_H
#define NET_APP_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

void NetApp_Init(void);
void NetApp_Service(void);
bool NetApp_IsLinkUp(void);
/** True while a client holds /tread.events open (e.g. the iPhone app). */
bool NetApp_HasEventListener(void);

#ifdef __cplusplus
}
#endif

#endif /* NET_APP_H */
