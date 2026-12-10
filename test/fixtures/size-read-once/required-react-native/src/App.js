const React = require('react');
const { Dimensions, View } = require('react-native');

const width = Dimensions.get('window').width;

function App() {
  return React.createElement(View, { style: { width } });
}

module.exports = App;
