import UIKit

extension ShareResult {
  /// A cancelled activity (Print -> Cancel) reports `completed == false` and becomes a dismissal.
  init(activityType: UIActivity.ActivityType?, completed: Bool) {
    self.init(outcome: completed ? .handedOff : .dismissed, activity: completed ? activityType?.rawValue : nil)
  }
}
