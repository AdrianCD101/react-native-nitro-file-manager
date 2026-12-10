import NitroModules

/// Not autolinked, so only an app that compiles this directory registers the hooks (ADR-0037).
public final class NitroFileManagerTestHooksAutolinking {
  public typealias bridge = margelo.nitro.nitrofilemanager.bridge.swift

  public static func createFileSystemTestHooks() -> bridge.std__shared_ptr_HybridFileSystemTestHooksSpec_ {
    return HybridFileSystemTestHooks().getCxxWrapper().getCxxPart()
  }

  public static func createGalleryTestHooks() -> bridge.std__shared_ptr_HybridGalleryTestHooksSpec_ {
    return HybridGalleryTestHooks().getCxxWrapper().getCxxPart()
  }

  public static func createNetworkTestHooks() -> bridge.std__shared_ptr_HybridNetworkTestHooksSpec_ {
    return HybridNetworkTestHooks().getCxxWrapper().getCxxPart()
  }

  public static func createPickerTestHooks() -> bridge.std__shared_ptr_HybridPickerTestHooksSpec_ {
    return HybridPickerTestHooks().getCxxWrapper().getCxxPart()
  }

  public static func createSharingTestHooks() -> bridge.std__shared_ptr_HybridSharingTestHooksSpec_ {
    return HybridSharingTestHooks().getCxxWrapper().getCxxPart()
  }
}
