import React from 'react';
import { Dimensions, View } from 'react-native';

export default function App() {
  const { width } = Dimensions.get('window');
  return <View style={{ width }} />;
}
