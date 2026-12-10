/**
  ******************************************************************************
  * @file    usbh_conf.c
  * @brief   ST USB Host Library <-> HAL HCD glue for USB_OTG_HS.
  ******************************************************************************
  *
  * Adapted from the STM32H7S78-DK USB_Host example. Differences:
  *   - uses the hhcd_USB_OTG_HS handle CubeMX initialises in usb_otg.c
  *     (MX_USB_OTG_HS_HCD_Init) instead of creating its own;
  *   - camera VBUS is switched by board_io.c (TPS2553 per camera), so
  *     USBH_LL_DriverVBUS does nothing;
  *   - URB completions on the UVC isochronous pipe are forwarded to
  *     uvc_host.c from interrupt context so no microframe is missed.
  */

#include "usbh_core.h"
#include "usb_otg.h"
#include "uvc_host.h"

static USBH_StatusTypeDef USBH_Get_USB_Status(HAL_StatusTypeDef hal_status)
{
  switch (hal_status)
  {
    case HAL_OK:      return USBH_OK;
    case HAL_BUSY:    return USBH_BUSY;
    case HAL_ERROR:
    case HAL_TIMEOUT:
    default:          return USBH_FAIL;
  }
}

/*--------------------------------------------------------------------+
 * HCD -> USB Host Library callbacks (interrupt context)
 *--------------------------------------------------------------------*/

void HAL_HCD_SOF_Callback(HCD_HandleTypeDef *hhcd)
{
  USBH_LL_IncTimer(hhcd->pData);
}

void HAL_HCD_Connect_Callback(HCD_HandleTypeDef *hhcd)
{
  USBH_LL_Connect(hhcd->pData);
}

void HAL_HCD_Disconnect_Callback(HCD_HandleTypeDef *hhcd)
{
  UvcHost_OnDisconnectIsr();
  USBH_LL_Disconnect(hhcd->pData);
}

void HAL_HCD_HC_NotifyURBChange_Callback(HCD_HandleTypeDef *hhcd, uint8_t chnum,
                                         HCD_URBStateTypeDef urb_state)
{
  /* Bare-metal host library: control/bulk URB states are polled from
     USBH_Process(); only the UVC isochronous pipe needs the interrupt. */
  (void)hhcd;
  (void)UvcHost_OnUrbIsr(chnum, (uint32_t)urb_state);
}

void HAL_HCD_PortEnabled_Callback(HCD_HandleTypeDef *hhcd)
{
  USBH_LL_PortEnabled(hhcd->pData);
}

void HAL_HCD_PortDisabled_Callback(HCD_HandleTypeDef *hhcd)
{
  USBH_LL_PortDisabled(hhcd->pData);
}

/*--------------------------------------------------------------------+
 * USB Host Library -> HCD
 *--------------------------------------------------------------------*/

USBH_StatusTypeDef USBH_LL_Init(USBH_HandleTypeDef *phost)
{
  if (phost->id != HOST_HS)
  {
    return USBH_FAIL;
  }

  /* MX_USB_OTG_HS_HCD_Init() has already run HAL_HCD_Init(). */
  hhcd_USB_OTG_HS.pData = phost;
  phost->pData = &hhcd_USB_OTG_HS;

  HAL_NVIC_SetPriority(OTG_HS_IRQn, 5U, 0U);
  HAL_NVIC_EnableIRQ(OTG_HS_IRQn);

  USBH_LL_SetTimer(phost, HAL_HCD_GetCurrentFrame(&hhcd_USB_OTG_HS));
  return USBH_OK;
}

USBH_StatusTypeDef USBH_LL_DeInit(USBH_HandleTypeDef *phost)
{
  return USBH_Get_USB_Status(HAL_HCD_DeInit(phost->pData));
}

USBH_StatusTypeDef USBH_LL_Start(USBH_HandleTypeDef *phost)
{
  return USBH_Get_USB_Status(HAL_HCD_Start(phost->pData));
}

USBH_StatusTypeDef USBH_LL_Stop(USBH_HandleTypeDef *phost)
{
  return USBH_Get_USB_Status(HAL_HCD_Stop(phost->pData));
}

USBH_SpeedTypeDef USBH_LL_GetSpeed(USBH_HandleTypeDef *phost)
{
  switch (HAL_HCD_GetCurrentSpeed(phost->pData))
  {
    case 0:  return USBH_SPEED_HIGH;
    case 1:  return USBH_SPEED_FULL;
    case 2:  return USBH_SPEED_LOW;
    default: return USBH_SPEED_FULL;
  }
}

USBH_StatusTypeDef USBH_LL_ResetPort(USBH_HandleTypeDef *phost)
{
  return USBH_Get_USB_Status(HAL_HCD_ResetPort(phost->pData));
}

uint32_t USBH_LL_GetLastXferSize(USBH_HandleTypeDef *phost, uint8_t pipe)
{
  return HAL_HCD_HC_GetXferCount(phost->pData, pipe);
}

USBH_StatusTypeDef USBH_LL_OpenPipe(USBH_HandleTypeDef *phost, uint8_t pipe_num,
                                    uint8_t epnum, uint8_t dev_address,
                                    uint8_t speed, uint8_t ep_type, uint16_t mps)
{
  return USBH_Get_USB_Status(HAL_HCD_HC_Init(phost->pData, pipe_num, epnum,
                                             dev_address, speed, ep_type, mps));
}

USBH_StatusTypeDef USBH_LL_ClosePipe(USBH_HandleTypeDef *phost, uint8_t pipe)
{
  return USBH_Get_USB_Status(HAL_HCD_HC_Halt(phost->pData, pipe));
}

USBH_StatusTypeDef USBH_LL_SubmitURB(USBH_HandleTypeDef *phost, uint8_t pipe,
                                     uint8_t direction, uint8_t ep_type,
                                     uint8_t token, uint8_t *pbuff,
                                     uint16_t length, uint8_t do_ping)
{
  return USBH_Get_USB_Status(HAL_HCD_HC_SubmitRequest(phost->pData, pipe,
                                                      direction, ep_type, token,
                                                      pbuff, length, do_ping));
}

USBH_URBStateTypeDef USBH_LL_GetURBState(USBH_HandleTypeDef *phost, uint8_t pipe)
{
  return (USBH_URBStateTypeDef)HAL_HCD_HC_GetURBState(phost->pData, pipe);
}

USBH_StatusTypeDef USBH_LL_DriverVBUS(USBH_HandleTypeDef *phost, uint8_t state)
{
  /* Camera 5 V is switched per camera by board_io.c. */
  (void)phost;
  (void)state;
  return USBH_OK;
}

USBH_StatusTypeDef USBH_LL_SetToggle(USBH_HandleTypeDef *phost, uint8_t pipe,
                                     uint8_t toggle)
{
  HCD_HandleTypeDef *handle = phost->pData;

  if (handle->hc[pipe].ep_is_in)
  {
    handle->hc[pipe].toggle_in = toggle;
  }
  else
  {
    handle->hc[pipe].toggle_out = toggle;
  }

  return USBH_OK;
}

uint8_t USBH_LL_GetToggle(USBH_HandleTypeDef *phost, uint8_t pipe)
{
  HCD_HandleTypeDef *handle = phost->pData;

  return handle->hc[pipe].ep_is_in ? handle->hc[pipe].toggle_in
                                   : handle->hc[pipe].toggle_out;
}

void USBH_Delay(uint32_t delay)
{
  HAL_Delay(delay);
}
