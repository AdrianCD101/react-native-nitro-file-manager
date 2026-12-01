// Registers the test-hook objects with Nitro, as Nitrogen's NitroFileManagerOnLoad.cpp does for
// autolinked objects. Nitro registers objects only from C++. CMake compiles this file only when
// NITRO_FILE_MANAGER_TEST_HOOKS is on, which only the example app sets, so a consumer's app never
// registers these names (ADR-0037).

#include "NitroFileManagerTestHooks.hpp"

#include <fbjni/fbjni.h>
#include <NitroModules/HybridObjectRegistry.hpp>

#include "JHybridFileSystemTestHooksSpec.hpp"
#include "JHybridGalleryTestHooksSpec.hpp"
#include "JHybridNetworkTestHooksSpec.hpp"
#include "JHybridPickerTestHooksSpec.hpp"
#include "JHybridSharingTestHooksSpec.hpp"

namespace margelo::nitro::nitrofilemanager {

struct JHybridFileSystemTestHooksSpecImpl: public jni::JavaClass<JHybridFileSystemTestHooksSpecImpl, JHybridFileSystemTestHooksSpec::JavaPart> {
  static constexpr auto kJavaDescriptor = "Lcom/margelo/nitro/nitrofilemanager/HybridFileSystemTestHooks;";
  static std::shared_ptr<JHybridFileSystemTestHooksSpec> create() {
    static const auto constructorFn = javaClassStatic()->getConstructor<JHybridFileSystemTestHooksSpecImpl::javaobject()>();
    jni::local_ref<JHybridFileSystemTestHooksSpec::JavaPart> javaPart = javaClassStatic()->newObject(constructorFn);
    return javaPart->getJHybridFileSystemTestHooksSpec();
  }
};
struct JHybridGalleryTestHooksSpecImpl: public jni::JavaClass<JHybridGalleryTestHooksSpecImpl, JHybridGalleryTestHooksSpec::JavaPart> {
  static constexpr auto kJavaDescriptor = "Lcom/margelo/nitro/nitrofilemanager/HybridGalleryTestHooks;";
  static std::shared_ptr<JHybridGalleryTestHooksSpec> create() {
    static const auto constructorFn = javaClassStatic()->getConstructor<JHybridGalleryTestHooksSpecImpl::javaobject()>();
    jni::local_ref<JHybridGalleryTestHooksSpec::JavaPart> javaPart = javaClassStatic()->newObject(constructorFn);
    return javaPart->getJHybridGalleryTestHooksSpec();
  }
};
struct JHybridNetworkTestHooksSpecImpl: public jni::JavaClass<JHybridNetworkTestHooksSpecImpl, JHybridNetworkTestHooksSpec::JavaPart> {
  static constexpr auto kJavaDescriptor = "Lcom/margelo/nitro/nitrofilemanager/HybridNetworkTestHooks;";
  static std::shared_ptr<JHybridNetworkTestHooksSpec> create() {
    static const auto constructorFn = javaClassStatic()->getConstructor<JHybridNetworkTestHooksSpecImpl::javaobject()>();
    jni::local_ref<JHybridNetworkTestHooksSpec::JavaPart> javaPart = javaClassStatic()->newObject(constructorFn);
    return javaPart->getJHybridNetworkTestHooksSpec();
  }
};
struct JHybridPickerTestHooksSpecImpl: public jni::JavaClass<JHybridPickerTestHooksSpecImpl, JHybridPickerTestHooksSpec::JavaPart> {
  static constexpr auto kJavaDescriptor = "Lcom/margelo/nitro/nitrofilemanager/HybridPickerTestHooks;";
  static std::shared_ptr<JHybridPickerTestHooksSpec> create() {
    static const auto constructorFn = javaClassStatic()->getConstructor<JHybridPickerTestHooksSpecImpl::javaobject()>();
    jni::local_ref<JHybridPickerTestHooksSpec::JavaPart> javaPart = javaClassStatic()->newObject(constructorFn);
    return javaPart->getJHybridPickerTestHooksSpec();
  }
};
struct JHybridSharingTestHooksSpecImpl: public jni::JavaClass<JHybridSharingTestHooksSpecImpl, JHybridSharingTestHooksSpec::JavaPart> {
  static constexpr auto kJavaDescriptor = "Lcom/margelo/nitro/nitrofilemanager/HybridSharingTestHooks;";
  static std::shared_ptr<JHybridSharingTestHooksSpec> create() {
    static const auto constructorFn = javaClassStatic()->getConstructor<JHybridSharingTestHooksSpecImpl::javaobject()>();
    jni::local_ref<JHybridSharingTestHooksSpec::JavaPart> javaPart = javaClassStatic()->newObject(constructorFn);
    return javaPart->getJHybridSharingTestHooksSpec();
  }
};

void registerTestHooks() {
  HybridObjectRegistry::registerHybridObjectConstructor(
    "FileSystemTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      return JHybridFileSystemTestHooksSpecImpl::create();
    }
  );
  HybridObjectRegistry::registerHybridObjectConstructor(
    "GalleryTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      return JHybridGalleryTestHooksSpecImpl::create();
    }
  );
  HybridObjectRegistry::registerHybridObjectConstructor(
    "NetworkTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      return JHybridNetworkTestHooksSpecImpl::create();
    }
  );
  HybridObjectRegistry::registerHybridObjectConstructor(
    "PickerTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      return JHybridPickerTestHooksSpecImpl::create();
    }
  );
  HybridObjectRegistry::registerHybridObjectConstructor(
    "SharingTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      return JHybridSharingTestHooksSpecImpl::create();
    }
  );
}

} // namespace margelo::nitro::nitrofilemanager
