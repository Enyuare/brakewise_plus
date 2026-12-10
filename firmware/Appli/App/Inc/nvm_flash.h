/**
  ******************************************************************************
  * @file    nvm_flash.h
  * @brief   Storage backend for flash_store.c on the BrakeWise Plus.
  ******************************************************************************
  *
  * Drop-in replacement for the old W25Q driver API used by flash_store.c,
  * backed by the STM32H7S3 internal flash (8 KB sectors, 128-bit ECC words).
  *
  * Operations complete synchronously inside the call; flash_store.c still
  * sees the same "start, then poll IsIdle/GetResult" sequence it was written
  * for, so it needs no structural change.
  *
  * Constraints the caller already honours:
  *   - every program starts on a 16-byte boundary (header at sector start,
  *     payload at +32), and
  *   - no 16-byte flash word is programmed twice between erases (ECC).
  */

#ifndef NVM_FLASH_H
#define NVM_FLASH_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define NVM_SECTOR_SIZE   0x2000U   /* 8 KB */
#define NVM_WORD_SIZE     16U       /* one ECC flash word */
#define NVM_REGION_START  0x08008000U
#define NVM_REGION_END    0x08010000U

typedef enum
{
  NVM_RESULT_OK = 0,
  NVM_RESULT_BUSY,
  NVM_RESULT_NO_DEVICE,
  NVM_RESULT_BAD_REQUEST,
  NVM_RESULT_IO_ERROR
} NVM_Result_t;

void NVM_Init(void);
void NVM_Service(void);
bool NVM_IsUsable(void);
bool NVM_IsIdle(void);
NVM_Result_t NVM_GetResult(void);

bool NVM_Read(uint32_t address, uint8_t *buffer, uint32_t length);
bool NVM_EraseSector(uint32_t address);
bool NVM_Program(uint32_t address, const uint8_t *data, uint32_t length);

#ifdef __cplusplus
}
#endif

#endif /* NVM_FLASH_H */
