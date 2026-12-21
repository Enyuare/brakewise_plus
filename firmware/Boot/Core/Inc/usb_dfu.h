/**
 * Bootloader USB update mode (USB DFU 1.1).
 *
 * Hold the tool button (PC14) while plugging in USB-C: instead of starting the
 * application, the bootloader shows up as "BrakeWise Plus Tool Update"
 * (USB cafe:4003) and takes a new application image with
 *   dfu-util -d cafe:4003 -a 0 -D BrakeWise_Plus_Appli.bin -R
 * The image is written from the start of the external flash (0x90000000),
 * one 4 KB sector per DFU block, each block read back and compared. The
 * internal flash (this bootloader, calibration) is never touched.
 */
#ifndef USB_DFU_H
#define USB_DFU_H

#include <stdbool.h>

/** True if the tool button is held at power-up (checked for about 50 ms). */
bool UsbDfu_Requested(void);

/** Runs update mode; restarts the board when the host resets or detaches it. Never returns. */
void UsbDfu_Run(void);

#endif /* USB_DFU_H */
