import React from 'react';
import { Text, TextProps, View } from 'react-native';

export const Note = (props: TextProps) => (
  <View>
    <Text maxFontSizeMultiplier={props.maxFontSizeMultiplier}>{props.children}</Text>
  </View>
);
