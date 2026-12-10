import React from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';

export default function App() {
  return <View style={styles.box} />;
}

const styles = StyleSheet.create({
  box: {
    width: Dimensions.get('window').width / 2,
  },
});
