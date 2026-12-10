/**
  ******************************************************************************
  * @file    nvm_flash.c
  * @brief   Internal-flash storage backend (see nvm_flash.h).
  ******************************************************************************
  */

#include "nvm_flash.h"

#include "main.h"

#include <string.h>

static NVM_Result_t g_result = NVM_RESULT_OK;
static bool g_usable = false;

static bool NVM_InRegion(uint32_t address, uint32_t length)
{
  return (address >= NVM_REGION_START) && (length <= (NVM_REGION_END - address));
}

void NVM_Init(void)
{
  /* The internal flash is always there; nothing to probe. */
  g_usable = true;
  g_result = NVM_RESULT_OK;
}

void NVM_Service(void)
{
  /* Operations are synchronous. */
}

bool NVM_IsUsable(void)
{
  return g_usable;
}

bool NVM_IsIdle(void)
{
  return true;
}

NVM_Result_t NVM_GetResult(void)
{
  return g_result;
}

bool NVM_Read(uint32_t address, uint8_t *buffer, uint32_t length)
{
  if (!NVM_InRegion(address, length) || (buffer == NULL))
  {
    g_result = NVM_RESULT_BAD_REQUEST;
    return false;
  }

  memcpy(buffer, (const void *)address, length);
  g_result = NVM_RESULT_OK;
  return true;
}

bool NVM_EraseSector(uint32_t address)
{
  if (!NVM_InRegion(address, NVM_SECTOR_SIZE) ||
      ((address - FLASH_BASE) % NVM_SECTOR_SIZE) != 0U)
  {
    g_result = NVM_RESULT_BAD_REQUEST;
    return false;
  }

  FLASH_EraseInitTypeDef erase = {0};
  uint32_t sector_error = 0U;

  erase.TypeErase = FLASH_TYPEERASE_SECTORS;
  erase.Sector = (address - FLASH_BASE) / NVM_SECTOR_SIZE;
  erase.NbSectors = 1U;

  HAL_FLASH_Unlock();
  HAL_StatusTypeDef status = HAL_FLASHEx_Erase(&erase, &sector_error);
  HAL_FLASH_Lock();

  /* Drop any stale cached copy of the sector. */
  SCB_InvalidateDCache_by_Addr((void *)address, (int32_t)NVM_SECTOR_SIZE);

  g_result = (status == HAL_OK) ? NVM_RESULT_OK : NVM_RESULT_IO_ERROR;
  return true;
}

bool NVM_Program(uint32_t address, const uint8_t *data, uint32_t length)
{
  if (!NVM_InRegion(address, length) || (data == NULL) ||
      ((address % NVM_WORD_SIZE) != 0U))
  {
    g_result = NVM_RESULT_BAD_REQUEST;
    return false;
  }

  /* 16-byte aligned scratch word; the tail is padded with erased 0xFF. */
  static uint32_t word[NVM_WORD_SIZE / 4U] __attribute__((aligned(16)));
  HAL_StatusTypeDef status = HAL_OK;

  HAL_FLASH_Unlock();

  for (uint32_t offset = 0U; (offset < length) && (status == HAL_OK);
       offset += NVM_WORD_SIZE)
  {
    uint32_t chunk = length - offset;

    if (chunk > NVM_WORD_SIZE)
    {
      chunk = NVM_WORD_SIZE;
    }

    memset(word, 0xFF, sizeof(word));
    memcpy(word, &data[offset], chunk);

    status = HAL_FLASH_Program(FLASH_TYPEPROGRAM_QUADWORD, address + offset,
                               (uint32_t)word);
  }

  HAL_FLASH_Lock();

  SCB_InvalidateDCache_by_Addr((void *)address,
                               (int32_t)((length + 31U) & ~31U));

  g_result = (status == HAL_OK) ? NVM_RESULT_OK : NVM_RESULT_IO_ERROR;
  return true;
}
