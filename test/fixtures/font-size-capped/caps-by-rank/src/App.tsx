import React from 'react';
import { Text, View } from 'react-native';

export function App() {
  return (
    <View>
      <Text maxFontSizeMultiplier={1.5}>Name</Text>
      <Text maxFontSizeMultiplier={1}>Price</Text>
      <Text maxFontSizeMultiplier={1.2}>Total</Text>
      <Text maxFontSizeMultiplier={1.75}>Title</Text>
      <Text maxFontSizeMultiplier={1}>Tax</Text>
      <Text maxFontSizeMultiplier={1.3}>Note</Text>
      <Text maxFontSizeMultiplier={1.5}>Body</Text>
      <Text maxFontSizeMultiplier={2}>Footer</Text>
      <Text maxFontSizeMultiplier={0}>Label</Text>
    </View>
  );
}
