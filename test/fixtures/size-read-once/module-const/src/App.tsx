import React from 'react';
import { Dimensions, View } from 'react-native';

const width = Dimensions.get('window').width;

export default function App() {
  return <View style={{ width }} />;
}
