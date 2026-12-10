import React, { useEffect } from 'react';
import { View } from 'react-native';
import { lockAsync, OrientationLock } from 'expo-screen-orientation';
import { run } from './run';

export default function App() {
  useEffect(() => {
    run(lockAsync, OrientationLock.PORTRAIT_UP);
  }, []);
  return <View />;
}
