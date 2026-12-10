import React from 'react';
import { Text, View } from 'react-native';
import { CAP, RENAMED } from './constants';
import { REEXPORTED } from '.';
import theme from './theme';
import { getCap } from './cap';

const LOCAL_CAP = 1.3;

export function Screen() {
  return (
    <View>
      <Text maxFontSizeMultiplier={1.2}>literal</Text>
      <Text maxFontSizeMultiplier={LOCAL_CAP}>local const</Text>
      <Text maxFontSizeMultiplier={CAP}>imported const</Text>
      <Text maxFontSizeMultiplier={theme.text.cap}>theme member</Text>
      <Text maxFontSizeMultiplier={getCap()}>function call</Text>
      <Text maxFontSizeMultiplier={RENAMED}>renamed export</Text>
      <Text maxFontSizeMultiplier={REEXPORTED}>re-export</Text>
      <Text allowFontScaling>shorthand</Text>
      <Text {...props}>spread</Text>
    </View>
  );
}

export function Shadowed({ LOCAL_CAP }) {
  return <Text maxFontSizeMultiplier={LOCAL_CAP}>parameter</Text>;
}
