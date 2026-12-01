#import "NitroFileManagerBackgroundEvents.h"

NSNotificationName const NitroFileManagerBackgroundSessionEventsNotification =
    @"NitroFileManagerBackgroundSessionEvents";
NSString *const NitroFileManagerCompletionHandlerKey = @"completionHandler";

typedef void (^NitroFileManagerEventsReceiver)(NSString *identifier, void (^completionHandler)(void));

static NitroFileManagerEventsReceiver _Nullable receiver;
static NSMutableArray<NSDictionary<NSString *, id> *> *pending;

@implementation NitroFileManagerBackgroundEvents

+ (void)load {
  pending = [NSMutableArray new];
  [NSNotificationCenter.defaultCenter addObserver:self
                                         selector:@selector(didReceive:)
                                             name:NitroFileManagerBackgroundSessionEventsNotification
                                           object:nil];
}

+ (void)didReceive:(NSNotification *)notification {
  NSString *identifier = [notification.object isKindOfClass:NSString.class] ? notification.object : nil;
  void (^completionHandler)(void) = notification.userInfo[NitroFileManagerCompletionHandlerKey];
  if (identifier == nil || completionHandler == nil) {
    return;
  }
  @synchronized(self) {
    if (receiver == nil) {
      [pending addObject:@{@"identifier" : identifier, NitroFileManagerCompletionHandlerKey : completionHandler}];
      return;
    }
  }
  receiver(identifier, completionHandler);
}

+ (void)setReceiver:(NitroFileManagerEventsReceiver _Nullable)newReceiver {
  NSArray<NSDictionary<NSString *, id> *> *queued;
  @synchronized(self) {
    receiver = newReceiver;
    queued = [pending copy];
    [pending removeAllObjects];
  }
  if (newReceiver == nil) {
    return;
  }
  for (NSDictionary<NSString *, id> *event in queued) {
    newReceiver(event[@"identifier"], event[NitroFileManagerCompletionHandlerKey]);
  }
}

@end