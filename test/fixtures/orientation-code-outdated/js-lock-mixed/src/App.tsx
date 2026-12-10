import React, { useEffect } from 'react';
import { View } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

export default function App({ lock }: { lock: ScreenOrientation.OrientationLock }) {
  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    ScreenOrientation.lockAsync(lock);
  }, [lock]);
  return <View />;
}
