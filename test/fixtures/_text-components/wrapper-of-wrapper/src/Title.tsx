import React from 'react';
import { TextProps } from 'react-native';
import { AppText } from './AppText';

export const Title = (props: TextProps) => {
  return (
    <AppText {...props} style={{ fontSize: 24 }} />
  );
};
