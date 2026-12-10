import React from 'react';
import { TextProps, View } from 'react-native';
import { Inner } from './text/Inner';

export function Outer({ maxFontSizeMultiplier, children }: TextProps) {
  return (
    <View>
      <Inner maxFontSizeMultiplier={maxFontSizeMultiplier}>{children}</Inner>
    </View>
  );
}
