import React from 'react';
import { View } from 'react-native';
import { Label } from './Label';

export function App() {
  return (
    <View>
      <Label maxFontSizeMultiplier={1}>Total</Label>
      <Label>Sum</Label>
    </View>
  );
}
