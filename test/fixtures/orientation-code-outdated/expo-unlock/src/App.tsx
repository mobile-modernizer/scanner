import React, { useEffect } from 'react';
import { View } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

export default function App() {
  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.DEFAULT);
    const sub = ScreenOrientation.addOrientationChangeListener(() => {});
    return () => ScreenOrientation.removeOrientationChangeListener(sub);
  }, []);
  return <View />;
}
