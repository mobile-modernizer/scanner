import React from 'react';
import { Text as BaseText } from '@acme/ui';

export function Text(props: { children?: React.ReactNode; maxFontSizeMultiplier?: number }) {
  const merged = { ...props, variant: 'body' };
  return <BaseText {...merged} />;
}
