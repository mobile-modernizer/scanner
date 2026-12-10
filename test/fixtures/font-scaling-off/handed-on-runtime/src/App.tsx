import React from 'react';
import { Text } from 'react-native';
import { isSmall } from './screen';

export function App({ compact }: { compact: boolean }) {
  const fixed = compact && isSmall();
  return <Text allowFontScaling={!fixed}>Total</Text>;
}
