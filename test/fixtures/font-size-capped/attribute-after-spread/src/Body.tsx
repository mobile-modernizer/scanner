import React from 'react';
import { Text, TextProps } from 'react-native';

export function Body(props: TextProps) {
  return <Text {...props} maxFontSizeMultiplier={1.2} />;
}
