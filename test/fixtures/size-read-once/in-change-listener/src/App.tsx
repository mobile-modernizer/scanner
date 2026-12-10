import React, { useEffect, useState } from 'react';
import { Dimensions, View } from 'react-native';

export default function App() {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const sub = Dimensions.addEventListener('change', () => {
      setWidth(Dimensions.get('window').width);
    });
    return () => sub.remove();
  }, []);
  return <View style={{ width }} />;
}
