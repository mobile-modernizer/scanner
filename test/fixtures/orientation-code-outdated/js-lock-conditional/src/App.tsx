import React, { useEffect } from 'react';
import { View } from 'react-native';
import Orientation from 'react-native-orientation-locker';
import { isTablet } from './device';

export default function App() {
  useEffect(() => {
    if (!isTablet) {
      Orientation.lockToPortrait();
    }
  }, []);
  return <View />;
}
