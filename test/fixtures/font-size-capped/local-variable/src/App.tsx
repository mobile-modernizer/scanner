import React from 'react';
import { Text } from 'react-native';
import { compute } from './scale';

export function App() {
  const maxFontScale = compute();
  return <Text maxFontSizeMultiplier={maxFontScale}>Total</Text>;
}
