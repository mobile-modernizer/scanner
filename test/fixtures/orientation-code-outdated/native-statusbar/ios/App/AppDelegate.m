#import "AppDelegate.h"

@implementation AppDelegate

- (BOOL)isLandscape
{
  UIInterfaceOrientation current = [UIApplication sharedApplication].statusBarOrientation;
  return UIInterfaceOrientationIsLandscape(current);
}

@end
