import React from 'react';
import { Text, View } from 'react-native';
import { observable } from 'mobx';
import { observer } from 'mobx-react';

@observer
export default class Screen extends React.Component {
  @observable count = 0;

  render() {
    return (
      <View>
        <Text>{this.count}</Text>
      </View>
    );
  }
}
