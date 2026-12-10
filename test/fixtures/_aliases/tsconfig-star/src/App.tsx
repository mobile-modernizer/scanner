import React from 'react';
import { Button } from 'components';
import { add } from 'utils/math';

export function App() {
  return <Button label={String(add(1, 2))} />;
}
