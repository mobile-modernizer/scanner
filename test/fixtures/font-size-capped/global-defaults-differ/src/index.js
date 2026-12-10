import { AppRegistry, Text } from 'react-native';
import App from './App';

Text.defaultProps = Text.defaultProps || {};
Text.defaultProps.maxFontSizeMultiplier = 1.2;

AppRegistry.registerComponent('App', () => App);
