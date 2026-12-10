import React from 'react';
import { Text } from 'react-native';
import { getCap } from './caps';

export function App() {
  return <Text maxFontSizeMultiplier={getCap()}>Total</Text>;
}
