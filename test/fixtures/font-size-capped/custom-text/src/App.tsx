import React from 'react';
import { View } from 'react-native';
import { AppText } from './AppText';

export function App() {
  return (
    <View>
      <AppText maxFontSizeMultiplier={1.2}>Total</AppText>
    </View>
  );
}
