import React from 'react';
import { TextProps, View } from 'react-native';
import { pick } from './pick';

export function Label({ maxFontSizeMultiplier, children }: TextProps) {
  const T = pick();
  return (
    <View>
      <T maxFontSizeMultiplier={maxFontSizeMultiplier}>{children}</T>
    </View>
  );
}
