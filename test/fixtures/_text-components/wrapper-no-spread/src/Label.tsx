import React from 'react';
import { Text } from 'react-native';

export const Label = ({ children }: { children: React.ReactNode }) => (
  <Text style={{ fontWeight: '600' }}>{children}</Text>
);
