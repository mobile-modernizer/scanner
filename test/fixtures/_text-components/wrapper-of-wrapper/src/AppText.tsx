import React from 'react';
import { StyleSheet, Text, TextProps } from 'react-native';

export function AppText(props: TextProps) {
  return <Text {...props} style={[styles.text, props.style]} />;
}

const styles = StyleSheet.create({ text: { fontSize: 16 } });
