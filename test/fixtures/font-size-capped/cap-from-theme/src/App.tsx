import React from 'react';
import { Text } from 'react-native';
import theme from './theme';

export function App() {
  return <Text maxFontSizeMultiplier={theme.text.cap}>Total</Text>;
}
