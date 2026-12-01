/// Durable location and descriptive snapshot; absent basenames decode from older stores.
struct PickerRegistrationRecord: Codable {
  let isDirectory: Bool
  let location: PickerRegistrationLocation
  let basename: String?
}
