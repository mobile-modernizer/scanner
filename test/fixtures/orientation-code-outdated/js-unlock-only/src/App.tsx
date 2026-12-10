import React, { useEffect } from 'react';
import { View } from 'react-native';
import Orientation from 'react-native-orientation-locker';

export default function App() {
  useEffect(() => {
    Orientation.unlockAllOrientations();
  }, []);
  return <View />;
}
