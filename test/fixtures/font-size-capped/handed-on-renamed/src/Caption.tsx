import React from 'react';
import { Text, TextProps, View } from 'react-native';

export function Caption({ maxFontSizeMultiplier: cap = 1.2, ...rest }: TextProps) {
  return (
    <View>
      <Text maxFontSizeMultiplier={cap} {...rest} />
    </View>
  );
}
