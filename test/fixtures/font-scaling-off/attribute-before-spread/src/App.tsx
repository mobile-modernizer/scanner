import React from 'react';
import { View } from 'react-native';
import { Body } from './Body';
import { Fixed } from './Fixed';

export function App() {
  return (
    <View>
      <Body maxFontSizeMultiplier={3} allowFontScaling>Total</Body>
      <Fixed>Sum</Fixed>
    </View>
  );
}
