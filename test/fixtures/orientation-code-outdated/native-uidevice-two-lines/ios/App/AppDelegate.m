#import "AppDelegate.h"

@implementation AppDelegate

- (void)showPortrait
{
  [[UIDevice currentDevice]
      setValue:@(UIInterfaceOrientationPortrait) forKey:@"orientation"];
}

@end
