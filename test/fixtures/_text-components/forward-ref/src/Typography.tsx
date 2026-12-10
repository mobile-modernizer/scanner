import React, { forwardRef, memo } from 'react';
import { Animated, Text, Text as RNText, TextProps } from 'react-native';

export const Body = forwardRef<RNText, TextProps>((props, ref) => <RNText ref={ref} {...props} />);

export const Caption = React.memo(function Caption(props: TextProps) {
  return (<Text {...props} style={{ fontSize: 12 }} />);
});

export const Small = memo(forwardRef<RNText, TextProps>((props, ref) => <Animated.Text ref={ref} {...props} />));
