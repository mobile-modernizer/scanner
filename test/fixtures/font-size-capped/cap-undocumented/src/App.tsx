import React from 'react';
import { Text } from 'react-native';

export function App() {
  return (
    <>
      <Text maxFontSizeMultiplier={0.9}>One</Text>
      <Text maxFontSizeMultiplier={-1}>Two</Text>
      <Text maxFontSizeMultiplier={.5}>Three</Text>
      <Text maxFontSizeMultiplier={0}>Four</Text>
      <Text maxFontSizeMultiplier={1.5}>Five</Text>
      <Text maxFontSizeMultiplier={Infinity}>Six</Text>
    </>
  );
}
