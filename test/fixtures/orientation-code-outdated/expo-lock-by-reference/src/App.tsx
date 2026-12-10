import React, { useEffect } from 'react';
import { View } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import { run } from './run';

export default function App() {
  useEffect(() => {
    run(ScreenOrientation.lockAsync, ScreenOrientation.OrientationLock.PORTRAIT_UP);
  }, []);
  return <View />;
}
