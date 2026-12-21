/**
  ******************************************************************************
  * @file    net_app.h
  * @brief   USB network (CDC-NCM) + lwIP + DHCP/DNS + UDP app link.
  ******************************************************************************
  *
  * The board is 192.168.7.1 (also brakewise.usb). The phone, tablet or
  * computer gets 192.168.7.2-4 from the board's DHCP server.
  *
  * fw 3.7.0: no HTTP. The app talks to UDP port 5005 (one app at a time):
  *
  *   app -> board (text, one command per datagram)
  *     HELLO <key> [E]        register / keep-alive; send every 1 s (the board
  *                            drops the app after 3 s). Reply "OK HELLO <fw>".
  *                            E = the app takes the tool button (presses are
  *                            counted in TREAD); without E, or with no app,
  *                            a press switches the lens as before.
  *     BYE                    stop sending to this app
  *     STATUS                 reply "STATUS {json}" (camera, depth, IMU, LEDs)
  *     STILL                  take a 1280x720 picture: "OK STILL" | "BUSY STILL"
  *     GOT <seq>              picture <seq> received complete
  *     CAPTURE                send the held picture again
  *     CAMERA a|b|toggle      lens (front/side also accepted): "OK CAMERA"
  *     LED 1|2|ext <0-100>    illumination: "OK LED"
  *     BUTTON 1|2|3           button menu answer (1 lens, 2 picture,
  *                            3 depth -> "MEASUREMENT {json}")
  *     GROUP on|off           several datagrams per USB transfer (on) or one
  *                            (off, the default from 3.7.5), until restart:
  *                            "OK GROUP on|off"
  *     DEBUG camlog|looptime|camera  debug text (was GET /camlog, /looptime;
  *                            camera = its adjustable controls, 3.7.7):
  *                            "DEBUG <name> k/n\n<text>" in 1400-byte parts
  *
  *   board -> app
  *     TREAD {json}           20 per second (depth, button press count)
  *     image datagrams        24-byte header, little endian:
  *       'B' 'W' kind(1 live, 2 picture, 3 NO CAMERA) 0 | u32 seq |
  *       u16 chunk | u16 chunks | u32 jpeg_bytes | u16 width | u16 height |
  *       u16 capture_id | u16 0      followed by <= 1448 JPEG bytes.
  *     A new picture is pushed as soon as it is taken (and resent up to 3
  *     times, 1 s apart, until GOT). Live frames: newest only, ~20 fps.
  *     Lost datagram -> drop that live frame; for a picture send CAPTURE.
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
