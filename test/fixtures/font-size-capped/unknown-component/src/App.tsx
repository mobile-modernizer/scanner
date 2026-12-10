import React from 'react';
import { View } from 'react-native';
import { Text as PaperText } from 'react-native-paper';

export function App() {
  return (
    <View>
      <PaperText maxFontSizeMultiplier={1.2}>Total</PaperText>
      <PaperText maxFontSizeMultiplier={3}>Note</PaperText>
    </View>
  );
}
