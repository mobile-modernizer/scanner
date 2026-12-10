#import "Settings.h"

@implementation Settings

- (NSDictionary *)paramsWithValue:(id)value
{
  NSMutableDictionary *params = [NSMutableDictionary dictionary];
  [params setValue:value forKey:@"orientation"];
  return params;
}

@end
