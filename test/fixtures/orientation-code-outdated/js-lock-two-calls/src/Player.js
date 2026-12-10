const React = require('react');
const { View } = require('react-native');
const Orientation = require('react-native-orientation-locker');

function Player({ isTablet }) {
  React.useEffect(() => {
    isTablet ? null : Orientation.lockToLandscape();
    return () => Orientation.lockToAllOrientationsButUpsideDown();
  }, [isTablet]);
  return React.createElement(View);
}

module.exports = Player;
