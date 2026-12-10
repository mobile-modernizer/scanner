import React from 'react';
import { View } from 'react-native';
import { Body } from './Body';

export function App() {
  return (
    <View>
      <Body maxFontSizeMultiplier={3} allowFontScaling>Total</Body>
    </View>
  );
}
