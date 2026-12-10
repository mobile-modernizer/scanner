import React, { useEffect } from 'react';
import { View } from 'react-native';
import { run } from './run';

// The app's own function; it only happens to share a lock method's name.
async function lockAsync(screen: string): Promise<void> {
  console.log('locking', screen);
}

export default function App() {
  useEffect(() => {
    run(lockAsync, 'settings');
  }, []);
  return <View />;
}
