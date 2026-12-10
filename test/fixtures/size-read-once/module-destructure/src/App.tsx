import React from 'react';
import { Dimensions, View } from 'react-native';

const { width, height } = Dimensions.get('window');

export default function App() {
  return <View style={{ width, height }} />;
}
