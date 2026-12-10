import React, { useState } from 'react';
import { Text } from 'react-native';
import Orientation, { useDeviceOrientationChange } from 'react-native-orientation-locker';

export default function App() {
  const [current, setCurrent] = useState('PORTRAIT');
  useDeviceOrientationChange((o) => setCurrent(o));
  Orientation.getOrientation((o) => setCurrent(o));
  return <Text>{current}</Text>;
}
