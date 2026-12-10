#import "AppDelegate.h"

@implementation AppDelegate

- (BOOL)isLandscape:(UIWindowScene *)scene
{
  UIInterfaceOrientation statusBarOrientation = scene.interfaceOrientation;
  return UIInterfaceOrientationIsLandscape(statusBarOrientation);
}

@end
