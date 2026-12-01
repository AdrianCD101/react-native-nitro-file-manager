enum PickerRegistrationLocation: Codable {
  case sandbox(FileSystemSandboxLocation)
  case grant(id: String, relativePath: String)
}
