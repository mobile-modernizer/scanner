// @flow
import * as React from 'react';
import type { Node } from 'react';
import { Text } from 'react-native';

type Props = {|
  +title: ?string,
  items: Array<number>,
|};

export default function Greeting(props: Props): Node {
  const first: number = props.items[0] ?? 0;
  return <Text>{props.title ?? 'Hello'} {first}</Text>;
}
