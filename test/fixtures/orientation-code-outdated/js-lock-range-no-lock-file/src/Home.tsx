import React, { useEffect } from 'react';
import { View } from 'react-native';
import Locker from 'react-native-orientation-locker';

export function Home() {
  useEffect(() => {
    Locker.lockToPortrait();
  }, []);
  return <View />;
}
