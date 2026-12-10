import React from 'react';
import { Card } from 'components';
import { Button } from 'components/Button';
import { x } from '#/lib/x';
import { single } from 'single';

export function App() {
  return <Card title={x + single}><Button /></Card>;
}
