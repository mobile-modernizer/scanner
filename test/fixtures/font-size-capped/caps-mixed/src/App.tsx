import React from 'react';
import { Text, View } from 'react-native';

export function App() {
  return (
    <View>
      <Text maxFontSizeMultiplier={1.2}>Price</Text>
      <Text maxFontSizeMultiplier={1.2}>Total</Text>
      <Text maxFontSizeMultiplier={1.5}>Name</Text>
      <Text maxFontSizeMultiplier={2}>Title</Text>
      <Text maxFontSizeMultiplier={0}>Body</Text>
      <Text maxFontSizeMultiplier={3}>Note</Text>
      <Text maxFontSizeMultiplier={null}>Footer</Text>
    </View>
  );
}
