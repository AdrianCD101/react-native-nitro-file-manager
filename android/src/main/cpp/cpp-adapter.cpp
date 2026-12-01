#include <jni.h>
#include <fbjni/fbjni.h>
#include "NitroFileManagerOnLoad.hpp"
#ifdef NITRO_FILE_MANAGER_TEST_HOOKS
#include "NitroFileManagerTestHooks.hpp"
#endif

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, []() {
    margelo::nitro::nitrofilemanager::registerAllNatives();
#ifdef NITRO_FILE_MANAGER_TEST_HOOKS
    // Only the example app compiles the test hooks (ADR-0037).
    margelo::nitro::nitrofilemanager::registerTestHooks();
#endif
  });
}