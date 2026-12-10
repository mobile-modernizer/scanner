import React from 'react';
import { Text, TextProps } from 'react-native';

const defaults = { numberOfLines: 1 };

export function Title(props: TextProps) {
  return <Text {...defaults} {...props} />;
}
