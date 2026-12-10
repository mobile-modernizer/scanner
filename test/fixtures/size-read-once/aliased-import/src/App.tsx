import React from 'react';
import { Dimensions as D, View } from 'react-native';

const screenWidth = D.get('screen').width;

export default function App() {
  return <View style={{ width: screenWidth }} />;
}
