import React from 'react';
import { Text, TextProps, View } from 'react-native';

export function Label({ maxFontSizeMultiplier, ...rest }: TextProps) {
  return (
    <View>
      <Text maxFontSizeMultiplier={maxFontSizeMultiplier} {...rest} />
    </View>
  );
}
