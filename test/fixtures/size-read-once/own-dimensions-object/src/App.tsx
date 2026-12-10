import React from 'react';
import { View } from 'react-native';
import { Dimensions } from './layout';

const card = Dimensions.get('window');

export default function App() {
  return <View style={{ width: card.width }} />;
}
