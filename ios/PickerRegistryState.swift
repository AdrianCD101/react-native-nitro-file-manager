struct PickerRegistryState: Codable {
  var version = 2
  var registrations: [String: PickerRegistrationRecord] = [:]
  var grants: [String: PickerGrantRecord] = [:]

  func hasRegistrations(for id: String) -> Bool {
    registrations.values.contains {
      if case .grant(let root, _) = $0.location { return root == id }
      return false
    }
  }
}
