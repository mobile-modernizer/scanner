import React from 'react';
import { Text } from 'react-native';
import styled from 'styled-components/native';
import { Text as PaperText } from 'react-native-paper';

const StyledText = styled(Text)`
  font-size: 16px;
`;

export function App() {
  return (
    <>
      <StyledText allowFontScaling={false}>One</StyledText>
      <PaperText allowFontScaling={false}>Two</PaperText>
    </>
  );
}
