project(NitroFileManager)
cmake_minimum_required(VERSION 3.9.0)

set (PACKAGE_NAME NitroFileManager)
set (CMAKE_VERBOSE_MAKEFILE ON)
set (CMAKE_CXX_STANDARD 20)

# Enable Raw Props parsing in react-native (for Nitro Views)
add_compile_options(-DRN_SERIALIZABLE_STATE=1)

# Define C++ library and add all sources
add_library(${PACKAGE_NAME} SHARED
        src/main/cpp/cpp-adapter.cpp
)

# Add Nitrogen specs :)
include(${CMAKE_SOURCE_DIR}/../nitrogen/generated/android/NitroFileManager+autolinking.cmake)

# The test hooks' registration compiles only into the example app, whose Gradle property sets this
# (ADR-0037).
option(NITRO_FILE_MANAGER_TEST_HOOKS "Compile and register the test hooks" OFF)
if (NITRO_FILE_MANAGER_TEST_HOOKS)
  target_sources(${PACKAGE_NAME} PRIVATE ../test-hooks/android/cpp/NitroFileManagerTestHooks.cpp)
  target_include_directories(${PACKAGE_NAME} PRIVATE ../test-hooks/android/cpp)
  target_compile_definitions(${PACKAGE_NAME} PRIVATE NITRO_FILE_MANAGER_TEST_HOOKS)
endif()

# Set up local includes
include_directories(
        "src/main/cpp"
        "../cpp"
)

find_library(LOG_LIB log)

# Link all libraries together
target_link_libraries(
        ${PACKAGE_NAME}
        ${LOG_LIB}
        android                                   # <-- Android core
)
