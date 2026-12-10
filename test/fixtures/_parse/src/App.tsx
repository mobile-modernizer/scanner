import React from 'react';
import { Text, View } from 'react-native';

type Props = { title: string; count?: number };

export default function App({ title, count = 0 }: Props): React.JSX.Element {
  const label = `${title}: ${count}` as const;
  return (
    <View>
      <Text>{label}</Text>
    </View>
  );
}
