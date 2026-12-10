import React from 'react';
import { View } from 'react-native';

export function Card({ children }: { title: string; children?: React.ReactNode }) {
  return <View>{children}</View>;
}
