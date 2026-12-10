import React, { useEffect } from 'react';
import { View } from 'react-native';
import * as SO from 'expo-screen-orientation';

export default function App() {
  useEffect(() => {
    SO.lockAsync(SO.OrientationLock.PORTRAIT_UP);
  }, []);
  return <View />;
}
