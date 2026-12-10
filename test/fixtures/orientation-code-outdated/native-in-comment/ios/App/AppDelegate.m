#import "AppDelegate.h"

@implementation AppDelegate

// [[UIDevice currentDevice] setValue:@(UIInterfaceOrientationPortrait) forKey:@"orientation"];

/*
  [[UIDevice currentDevice] setValue:@(UIInterfaceOrientationPortrait) forKey:@"orientation"];
  UIInterfaceOrientation current = [UIApplication sharedApplication].statusBarOrientation;
*/

- (NSString *)note
{
  return @"[[UIDevice currentDevice] setValue:@(1) forKey:@\"orientation\"] and statusBarOrientation";
}

@end
