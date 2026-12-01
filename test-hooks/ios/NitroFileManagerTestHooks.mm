// Registers the test-hook objects with Nitro, as Nitrogen's NitroFileManagerAutolinking.mm does for
// autolinked objects. Nitro registers objects only from C++. The podspec compiles this directory
// only when NITRO_FILE_MANAGER_TEST_HOOKS=1, which only the example app's Podfile sets, so a
// consumer's app never registers these names (ADR-0037).

#import <Foundation/Foundation.h>
#import <NitroModules/HybridObjectRegistry.hpp>
#import "NitroFileManager-Swift-Cxx-Umbrella.hpp"
#import <type_traits>

#include "HybridFileSystemTestHooksSpecSwift.hpp"
#include "HybridGalleryTestHooksSpecSwift.hpp"
#include "HybridNetworkTestHooksSpecSwift.hpp"
#include "HybridPickerTestHooksSpecSwift.hpp"
#include "HybridSharingTestHooksSpecSwift.hpp"

@interface NitroFileManagerTestHooks : NSObject
@end

@implementation NitroFileManagerTestHooks

+ (void) load {
  using namespace margelo::nitro;
  using namespace margelo::nitro::nitrofilemanager;

  HybridObjectRegistry::registerHybridObjectConstructor(
    "FileSystemTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      std::shared_ptr<HybridFileSystemTestHooksSpec> hybridObject = NitroFileManager::NitroFileManagerTestHooksAutolinking::createFileSystemTestHooks();
      return hybridObject;
    }
  );
  HybridObjectRegistry::registerHybridObjectConstructor(
    "GalleryTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      std::shared_ptr<HybridGalleryTestHooksSpec> hybridObject = NitroFileManager::NitroFileManagerTestHooksAutolinking::createGalleryTestHooks();
      return hybridObject;
    }
  );
  HybridObjectRegistry::registerHybridObjectConstructor(
    "NetworkTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      std::shared_ptr<HybridNetworkTestHooksSpec> hybridObject = NitroFileManager::NitroFileManagerTestHooksAutolinking::createNetworkTestHooks();
      return hybridObject;
    }
  );
  HybridObjectRegistry::registerHybridObjectConstructor(
    "PickerTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      std::shared_ptr<HybridPickerTestHooksSpec> hybridObject = NitroFileManager::NitroFileManagerTestHooksAutolinking::createPickerTestHooks();
      return hybridObject;
    }
  );
  HybridObjectRegistry::registerHybridObjectConstructor(
    "SharingTestHooks",
    []() -> std::shared_ptr<HybridObject> {
      std::shared_ptr<HybridSharingTestHooksSpec> hybridObject = NitroFileManager::NitroFileManagerTestHooksAutolinking::createSharingTestHooks();
      return hybridObject;
    }
  );
}

@end
