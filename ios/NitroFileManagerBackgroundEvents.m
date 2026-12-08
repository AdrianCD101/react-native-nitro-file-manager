#import "NitroFileManagerBackgroundEvents.h"

NSNotificationName const NitroFileManagerBackgroundSessionEventsNotification =
    @"NitroFileManagerBackgroundSessionEvents";
NSString *const NitroFileManagerCompletionHandlerKey = @"completionHandler";

typedef void (^NitroFileManagerEventsReceiver)(NSString *identifier, void (^completionHandler)(void));

static NitroFileManagerEventsReceiver _Nullable receiver;
static NSMutableArray<NSDictionary<NSString *, id> *> *pending;

/// The Swift receiver, `BackgroundSessionEvents`, and its class method that registers it, by
/// their Objective-C names: this file cannot import the module's Swift header, which carries C++.
static NSString *const SwiftReceiverClassName = @"NitroFileManagerBackgroundSessionEvents";
static NSString *const SwiftReceiverRegisterSelector = @"registerReceiver";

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
  BOOL queued = NO;
  @synchronized(self) {
    if (receiver == nil) {
      [pending addObject:@{@"identifier" : identifier, NitroFileManagerCompletionHandlerKey : completionHandler}];
      queued = YES;
    }
  }
  if (queued) {
    // No JS has created `Network` yet, as in a background launch: the Swift receiver registers
    // now and drains the queue, so the session is made again without waiting for JS.
    [self registerSwiftReceiver];
    return;
  }
  receiver(identifier, completionHandler);
}

+ (void)registerSwiftReceiver {
  Class swiftReceiver = NSClassFromString(SwiftReceiverClassName);
  SEL registerReceiver = NSSelectorFromString(SwiftReceiverRegisterSelector);
  if (![swiftReceiver respondsToSelector:registerReceiver]) {
    NSLog(@"NitroFileManager: the background session receiver is missing; its events wait until the app uses Network");
    return;
  }
  void (*registerImplementation)(id, SEL) = (void (*)(id, SEL))[swiftReceiver methodForSelector:registerReceiver];
  registerImplementation(swiftReceiver, registerReceiver);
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