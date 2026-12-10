import React from 'react';
import { Button } from 'react-native';
import Orientation from 'react-native-orientation-locker';

export default function App() {
  return <Button title="Portrait" onPress={Orientation.lockToPortrait} />;
}
