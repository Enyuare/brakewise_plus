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
set(STM32_LINKER_SCRIPT stm32h7rsxx_ROMxspi1.ld)
set(STM32_LINKER_OPTION  )

# Set the project name
set(CMAKE_PROJECT_NAME BrakeWise_Plus_Appli)
project(${CMAKE_PROJECT_NAME})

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

# --- BrakeWise Plus application (camera bridge + Break Tread Tool protocol) ---
set(BW_ROOT   ${CMAKE_CURRENT_SOURCE_DIR}/..)
set(TUSB_ROOT ${BW_ROOT}/Middlewares/Third_Party/tinyusb)
set(LWIP_ROOT ${BW_ROOT}/Middlewares/Third_Party/LwIP)
set(USBH_ROOT ${BW_ROOT}/Middlewares/ST/STM32_USB_Host_Library)

file(GLOB BW_APP_SRC  ${CMAKE_CURRENT_SOURCE_DIR}/App/Src/*.c)
file(GLOB LWIP_CORE   ${LWIP_ROOT}/src/core/*.c)
file(GLOB LWIP_IPV4   ${LWIP_ROOT}/src/core/ipv4/*.c)

set(BW_MIDDLEWARE_SRC
    ${TUSB_ROOT}/src/tusb.c
    ${TUSB_ROOT}/src/common/tusb_fifo.c
    ${TUSB_ROOT}/src/device/usbd.c
    
    ${TUSB_ROOT}/src/class/midi/midi_device.c
    ${TUSB_ROOT}/src/class/net/ncm_device.c
    ${TUSB_ROOT}/src/portable/synopsys/dwc2/dcd_dwc2.c
    ${TUSB_ROOT}/src/portable/synopsys/dwc2/dwc2_common.c
    ${TUSB_ROOT}/lib/networking/dhserver.c
    ${TUSB_ROOT}/lib/networking/dnserver.c
    ${LWIP_CORE}
    ${LWIP_IPV4}
    ${LWIP_ROOT}/src/netif/ethernet.c
    ${USBH_ROOT}/Core/Src/usbh_core.c
    ${USBH_ROOT}/Core/Src/usbh_ctlreq.c
    ${USBH_ROOT}/Core/Src/usbh_ioreq.c
    ${USBH_ROOT}/Core/Src/usbh_pipes.c
)

# Third-party code: keep its warnings out of the application's.
set_source_files_properties(${BW_MIDDLEWARE_SRC} PROPERTIES COMPILE_OPTIONS "-w")

# Enable CMake support for ASM and C languages
enable_language(C ASM)

# Add include paths
target_include_directories(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user defined include paths
    ${CMAKE_CURRENT_SOURCE_DIR}/App/Inc
    ${TUSB_ROOT}/src
    ${TUSB_ROOT}/lib/networking
    ${LWIP_ROOT}/src/include
    ${USBH_ROOT}/Core/Inc
)

# Add sources to executable
target_sources(${CMAKE_PROJECT_NAME} PRIVATE
    # Add user sources here
    ${BW_APP_SRC}
    ${BW_MIDDLEWARE_SRC}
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









