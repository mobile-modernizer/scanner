import React from 'react';
import { StyleSheet, Text } from 'react-native';

const defaults = { numberOfLines: 1 };

export function AppText({ title }: { title: string }) {
  return <Text {...defaults}>{title}</Text>;
}

export function Caption(props: { title: string }) {
  return <Text {...styles.caption}>{props.title}</Text>;
}

export function Small(props: { title: string }) {
  return <Text {...getProps()}>{props.title}</Text>;
}

function getProps() {
  return { numberOfLines: 2 };
}

const styles = StyleSheet.create({ caption: { fontSize: 12 } });
