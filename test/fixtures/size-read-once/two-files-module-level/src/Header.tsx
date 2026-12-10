import React from 'react';
import { Dimensions, View } from 'react-native';

const width = Dimensions.get('window').width;

export function Header() {
  return <View style={{ width }} />;
}
