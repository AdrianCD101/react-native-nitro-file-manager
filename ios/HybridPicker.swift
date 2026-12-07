import NitroModules

final class HybridPicker: HybridPickerSpec {
  private let lifetime = PickerRuntimeLifetime()

  override init() {
    super.init()
    _ = PickerAccessRegistry.shared
  }

  deinit { lifetime.invalidate() }

  func dispose() { lifetime.invalidate() }

  func createOperation() throws -> any HybridPickerOperationSpec {
    let operation = HybridPickerOperation(runtime: lifetime)
    try lifetime.track(operation)
    return operation
  }

  func pickFile(
    operation: any HybridPickerOperationSpec, request: PickFileRequest?, onImportStart: ((Double) -> Void)?
  ) throws -> Promise<(any HybridFileSpec)?> {
    PickerRequest.start(
      operation: operation, owner: lifetime, configure: { try PickerConfiguration(file: request, multiple: false) },
      onImportStart: onImportStart
    ) {
      $0.first.map { HybridFile(snapshot: $0.snapshot, importedType: $0.importedType) }
    }
  }

  func pickFiles(
    operation: any HybridPickerOperationSpec, request: PickFileRequest?, onImportStart: ((Double) -> Void)?
  ) throws -> Promise<[any HybridFileSpec]> {
    PickerRequest.start(
      operation: operation, owner: lifetime, configure: { try PickerConfiguration(file: request, multiple: true) },
      onImportStart: onImportStart
    ) {
      $0.map { HybridFile(snapshot: $0.snapshot, importedType: $0.importedType) }
    }
  }

  func pickMediaFile(operation: any HybridPickerOperationSpec, request: NitroFileManagerPickMediaRequest?,
    onImportStart: @escaping (Double) -> Void) throws -> Promise<(any HybridFileSpec)?> {
    MediaPickerRequest.start(operation: operation, owner: lifetime, request: request, multiple: false,
      onImportStart: onImportStart) {
      $0.first.map { HybridFile(snapshot: $0.snapshot, importedType: $0.importedType) }
    }
  }

  func pickMediaFiles(operation: any HybridPickerOperationSpec, request: NitroFileManagerPickMediaRequest?,
    onImportStart: @escaping (Double) -> Void) throws -> Promise<[any HybridFileSpec]> {
    MediaPickerRequest.start(operation: operation, owner: lifetime, request: request, multiple: true,
      onImportStart: onImportStart) {
      $0.map { HybridFile(snapshot: $0.snapshot, importedType: $0.importedType) }
    }
  }

  func pickDirectory(operation: any HybridPickerOperationSpec, request: PickDirectoryRequest?) throws -> Promise<(any HybridDirectorySpec)?> {
    PickerRequest.start(operation: operation, owner: lifetime, configure: { try PickerConfiguration(directory: request) }) {
      $0.first.map { HybridDirectory(snapshot: $0.snapshot) }
    }
  }

  func exportFile(operation: any HybridPickerOperationSpec, file: EntryReference, request: ExportFileRequest?) throws -> Promise<(any HybridFileSpec)?> {
    PickerExportRequest.start(operation: operation, owner: lifetime, file: try file.resolveFile(), request: request)
  }

  func persist(entry: EntryReference) throws -> Promise<String> {
    let entry = try entry.resolve()
    return PickerAccessRegistry.shared.persist(FileSystemRelocation.target(of: entry), retaining: FileSystemLocation.of(entry))
  }

  func restore(token: String) throws -> Promise<any HybridFileSystemEntrySpec> {
    PickerAccessRegistry.shared.restore(token)
  }

  /// Lists committed registrations independently of current provider availability.
  func listRegistrations() throws -> Promise<[PickerRegistration]> {
    PickerAccessRegistry.shared.listRegistrations()
  }

  func forget(token: String) throws -> Promise<Void> { PickerAccessRegistry.shared.forget(token) }
}
