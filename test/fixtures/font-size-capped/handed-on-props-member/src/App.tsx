import React from 'react';
import { View } from 'react-native';
import { Note } from './Note';

export function App() {
  return (
    <View>
      <Note maxFontSizeMultiplier={1.5}>Total</Note>
    </View>
  );
}
