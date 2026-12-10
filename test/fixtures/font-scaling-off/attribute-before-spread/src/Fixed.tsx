import React from 'react';
import { Text, TextProps } from 'react-native';

export function Fixed(props: TextProps) {
  return <Text {...props} allowFontScaling={false} />;
}
