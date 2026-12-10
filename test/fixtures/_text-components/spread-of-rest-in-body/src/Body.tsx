import React from 'react';
import { StyleSheet, Text, TextProps } from 'react-native';

export function Body(props: TextProps) {
  const { style, ...rest } = props;
  return <Text {...rest} style={[styles.body, style]} />;
}

const styles = StyleSheet.create({ body: { fontSize: 16 } });
