import React from 'react';
import { Text, TextProps, View } from 'react-native';

const textDefaults = { maxFontSizeMultiplier: 1.2 };

export function Note({ maxFontSizeMultiplier, children }: TextProps) {
  return (
    <View>
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier} {...textDefaults}>
        {children}
      </Text>
    </View>
  );
}
