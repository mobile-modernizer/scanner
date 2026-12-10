import React from 'react';
import { Text, TextProps, View } from 'react-native';

export function Label({ maxFontSizeMultiplier = 1.5, ...rest }: TextProps) {
  return (
    <View>
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier} {...rest} />
    </View>
  );
}
