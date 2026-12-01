import UIKit

/// Adds a subject to an existing staged attachment without another payload or copy.
@MainActor
final class SharingSubjectItemSource: NSObject, UIActivityItemSource {
  private let url: URL
  private let subject: String

  init(url: URL, subject: String) {
    self.url = url
    self.subject = subject
    super.init()
  }

  func activityViewControllerPlaceholderItem(_ activityViewController: UIActivityViewController) -> Any {
    url
  }

  func activityViewController(_ activityViewController: UIActivityViewController,
    itemForActivityType activityType: UIActivity.ActivityType?) -> Any? {
    url
  }

  func activityViewController(_ activityViewController: UIActivityViewController,
    subjectForActivityType activityType: UIActivity.ActivityType?) -> String {
    subject
  }
}
