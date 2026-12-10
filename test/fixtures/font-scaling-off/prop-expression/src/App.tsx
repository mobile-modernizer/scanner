import React from 'react';
import { Text } from 'react-native';

export function App({ settings }: { settings: { scale: boolean } }) {
  return <Text allowFontScaling={settings.scale}>Total</Text>;
}
