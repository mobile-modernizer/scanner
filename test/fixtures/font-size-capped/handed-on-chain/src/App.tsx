import React from 'react';
import { View } from 'react-native';
import { Outer } from './Outer';

export function App() {
  return (
    <View>
      <Outer maxFontSizeMultiplier={1.2}>Total</Outer>
    </View>
  );
}
