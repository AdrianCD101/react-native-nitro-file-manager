#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// The notification an app delegate posts from
/// `application(_:handleEventsForBackgroundURLSession:completionHandler:)`, with the
/// session identifier as `object` and the completion handler under
/// `NitroFileManagerCompletionHandlerKey` in `userInfo`. Posting a notification needs no
/// import of this module, which plain Swift cannot do because the module exposes C++.
FOUNDATION_EXPORT NSNotificationName const NitroFileManagerBackgroundSessionEventsNotification;
FOUNDATION_EXPORT NSString *const NitroFileManagerCompletionHandlerKey;

/// Observes the notification from `+load`, before any Swift in this module runs, so an
/// event delivered during a background launch is never lost. An event that arrives before the
/// Swift receiver is registered is queued and registers it, which drains the queue, so a
/// background launch makes the session again without any JS.
@interface NitroFileManagerBackgroundEvents : NSObject

+ (void)setReceiver:(void (^_Nullable)(NSString *identifier, void (^completionHandler)(void)))receiver;

@end

NS_ASSUME_NONNULL_END