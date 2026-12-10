import { Text } from 'react-native';
import { Fancy } from 'example-fancy-text';

export function pick() {
  return Math.random() > 0.5 ? Text : Fancy;
}
