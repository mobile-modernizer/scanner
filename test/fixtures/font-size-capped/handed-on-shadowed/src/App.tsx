import React from 'react';
import { View } from 'react-native';
import { Rows } from './Rows';

export function App() {
  return (
    <View>
      <Rows maxFontSizeMultiplier={1} items={[]} />
    </View>
  );
}
