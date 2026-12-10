import React from 'react';
import { View } from 'react-native';
import { AppText } from './AppText';

export function App() {
  return (
    <View>
      <AppText allowFontScaling={false}>Total</AppText>
    </View>
  );
}
