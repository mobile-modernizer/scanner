import React from 'react';
import { Text } from 'react-native';
import { inject, observer } from 'mobx-react';

@inject('Store')
@observer
class Row extends React.Component {
  render() {
    return <Text>{this.props.Store.title}</Text>;
  }
}

export default Row;
