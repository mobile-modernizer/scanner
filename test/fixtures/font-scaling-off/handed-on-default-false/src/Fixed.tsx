import React from 'react';
import { Text, TextProps, View } from 'react-native';

export function Fixed({ allowFontScaling = false, ...rest }: TextProps) {
  return (
    <View>
      <Text allowFontScaling={allowFontScaling} {...rest} />
    </View>
  );
}
