cmake_minimum_required(VERSION 3.22)

#
# This file is generated only once,
# and is not re-generated if converter is called multiple times.
#
# User is free to modify the file as much as necessary
#

# Setup compiler settings
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS ON)

# Define the build type
if(NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE "Debug")
endif()

message("Build type: " ${CMAKE_BUILD_TYPE})

# Enable compile command to ease indexing with e.g. clangd
set(CMAKE_EXPORT_COMPILE_COMMANDS TRUE)

# Compiler options
set(STM32_MCU_FLAGS  "-mcpu=cortex-m7 -mfpu=fpv5-d16 -mfloat-abi=hard " )

#Linker options
set(STM32_LINKER_SCRIPT stm32h7s3xx_flash.ld)
set(STM32_LINKER_OPTION  )

# Set the project name
set(CMAKE_PROJECT_NAME BrakeWise_Plus_Boot)
project(${CMAKE_PROJECT_NAME})

# BrakeWise Plus: Boot must fit internal flash sectors 0-3 (32 KB) because
# sectors 4-7 hold the calibration records, so every Boot target (HAL and
# ExtMem libraries included) is size-optimised, Debug builds too.
set(CMAKE_C_FLAGS_DEBUG "-Os -g3")

# Create an executable object type
add_executable(${CMAKE_PROJECT_NAME})

# Include mx-generated
include("mx-generated.cmake")


# In order to use CMake for cross-compiling
set(CMAKE_CXX_COMPILER_FORCED "true")

# Add project symbols (macros)
target_compile_definitions(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user defined symbols
)

# Enable CMake support for ASM and C languages
enable_language(C ASM)

# BrakeWise Plus: USB update mode (DFU) in the bootloader, see Core/Inc/usb_dfu.h
set(TUSB_ROOT ${CMAKE_CURRENT_SOURCE_DIR}/../Middlewares/Third_Party/tinyusb)

# Add include paths
target_include_directories(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user defined include paths
    ${TUSB_ROOT}/src
)

# Add sources to executable
target_sources(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user sources here
    ${CMAKE_CURRENT_SOURCE_DIR}/Core/Src/usb_dfu.c
    ${TUSB_ROOT}/src/tusb.c
    ${TUSB_ROOT}/src/common/tusb_fifo.c
    ${TUSB_ROOT}/src/device/usbd.c
    ${TUSB_ROOT}/src/class/dfu/dfu_device.c
    ${TUSB_ROOT}/src/portable/synopsys/dwc2/dcd_dwc2.c
    ${TUSB_ROOT}/src/portable/synopsys/dwc2/dwc2_common.c
)

# Link directories setup
target_link_directories(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user defined library search paths
)

# Add linked libraries
target_link_libraries(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user defined libraries
)

# Remove wrong libob.a library dependency when using cpp files
list(REMOVE_ITEM CMAKE_C_IMPLICIT_LINK_LIBRARIES ob)

# Validate that STM32CubeMX code is compatible with C standard
if((CMAKE_C_STANDARD EQUAL 90) OR (CMAKE_C_STANDARD EQUAL 99))
    message(ERROR "Generated code requires C11 or higher")
endif()









