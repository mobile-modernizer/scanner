import React from 'react';
import { Text, TextProps, View } from 'react-native';

export function Inner({ maxFontSizeMultiplier, children }: TextProps) {
  return (
    <View>
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier}>{children}</Text>
    </View>
  );
}
