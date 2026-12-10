import React from 'react';
import { Text, View } from 'react-native';

const flag = Date.now() > 0;

export function App() {
  return (
    <View>
      <Text allowFontScaling={false} maxFontSizeMultiplier={1.2}>Price</Text>
      <Text maxFontSizeMultiplier={1.2}>Total</Text>
      <Text allowFontScaling={flag} maxFontSizeMultiplier={1.3}>Name</Text>
    </View>
  );
}
