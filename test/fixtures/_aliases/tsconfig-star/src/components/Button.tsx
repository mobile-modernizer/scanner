import React from 'react';
import { Pressable, Text } from 'react-native';

export function Button({ label }: { label: string }) {
  return (
    <Pressable>
      <Text>{label}</Text>
    </Pressable>
  );
}
