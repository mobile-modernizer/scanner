import React, { useEffect } from 'react';
import { View } from 'react-native';
import { lockAsync, OrientationLock } from 'expo-screen-orientation';

export default function App() {
  useEffect(() => {
    lockAsync(OrientationLock.LANDSCAPE);
  }, []);
  return <View />;
}
