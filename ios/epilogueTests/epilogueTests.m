#import <UIKit/UIKit.h>
#import <XCTest/XCTest.h>

#import <React/RCTLog.h>
#import <React/RCTRootView.h>
#import <React/UIView+React.h>

#define TIMEOUT_SECONDS 600
#define TEXT_TO_LOOK_FOR @"Welcome to React"

@interface epilogueTests : XCTestCase

@end

@implementation epilogueTests

- (BOOL)findSubviewInView:(UIView *)view matching:(BOOL(^)(UIView *view))test
{
  if (test(view)) {
    return YES;
  }
  for (UIView *subview in [view subviews]) {
    if ([self findSubviewInView:subview matching:test]) {
      return YES;
    }
  }
  return NO;
}

- (void)testRendersWelcomeScreen
{
  UIViewController *vc = [[[RCTSharedApplication() delegate] window] rootViewController];
  NSDate *date = [NSDate dateWithTimeIntervalSinceNow:TIMEOUT_SECONDS];
  BOOL foundElement = NO;

  __block NSString *redboxError = nil;
#ifdef DEBUG
  RCTSetLogFunction(^(RCTLogLevel level, RCTLogSource source, NSString *fileName, NSNumber *lineNumber, NSString *message) {
    if (level >= RCTLogLevelError) {
      redboxError = message;
    }
  });
#endif

  while ([date timeIntervalSinceNow] > 0 && !foundElement && !redboxError) {
    [[NSRunLoop mainRunLoop] runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
    [[NSRunLoop mainRunLoop] runMode:NSRunLoopCommonModes beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];

    foundElement = [self findSubviewInView:vc.view matching:^BOOL(UIView *view) {
      if ([view.accessibilityLabel isEqualToString:TEXT_TO_LOOK_FOR]) {
        return YES;
      }
      return NO;
    }];
  }

#ifdef DEBUG
  RCTSetLogFunction(RCTDefaultLogFunction);
#endif

  XCTAssertNil(redboxError, @"RedBox error: %@", redboxError);
  XCTAssertTrue(foundElement, @"Couldn't find element with text '%@' in %d seconds", TEXT_TO_LOOK_FOR, TIMEOUT_SECONDS);
}

- (void)testContextMenuSkipsPreviewForDetachedRow
{
  UIControl<UIContextMenuInteractionDelegate> *menu = [NSClassFromString(@"ContextMenuView") new];
  XCTAssertNotNil(menu);
  menu.frame = CGRectMake(0, 0, 200, 60);
  UIView *row = [[UIView alloc] initWithFrame:menu.bounds];
  [menu insertReactSubview:row atIndex:0];
  [menu didUpdateReactSubviews];

  UIWindow *window = [[UIWindow alloc] initWithFrame:menu.bounds];
  [window addSubview:menu];
  UIContextMenuInteraction *interaction = menu.contextMenuInteraction;
  UIContextMenuConfiguration *configuration = [menu contextMenuInteraction:interaction configurationForMenuAtLocation:CGPointZero];
  XCTAssertNotNil(configuration);
  XCTAssertNotNil([menu contextMenuInteraction:interaction previewForHighlightingMenuWithConfiguration:configuration]);

  [menu removeFromSuperview];
  XCTAssertNil([menu contextMenuInteraction:interaction previewForHighlightingMenuWithConfiguration:configuration]);
  XCTAssertNil([menu contextMenuInteraction:interaction previewForDismissingMenuWithConfiguration:configuration]);
}

@end
