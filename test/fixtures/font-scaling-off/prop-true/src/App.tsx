import React from 'react';
import { Text, TextInput, View } from 'react-native';

export function App() {
  return (
    <View>
      <Text allowFontScaling>One</Text>
      <Text allowFontScaling={true}>Two</Text>
      <TextInput allowFontScaling={undefined} />
      <Text allowFontScaling={null}>Three</Text>
    </View>
  );
}
