#import "Params.h"

@implementation Params

- (NSDictionary *)paramsWithValue:(id)value
{
  NSMutableDictionary *params = [NSMutableDictionary dictionary];
  NSString *name = [[UIDevice currentDevice] name];
  [params setValue:value forKey:@"orientation"];
  [params setValue:name forKey:@"name"];
  return params;
}

@end
