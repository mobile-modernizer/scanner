import React from 'react';
import { Text, View } from 'react-native';

type Item = { label: string; cap: number };

export function Rows({ maxFontSizeMultiplier = 1.5, items }: { maxFontSizeMultiplier?: number; items: Item[] }) {
  return (
    <View>
      {items.map((item) => {
        const maxFontSizeMultiplier = item.cap;
        return (
          <Text key={item.label} maxFontSizeMultiplier={maxFontSizeMultiplier}>
            {item.label}
          </Text>
        );
      })}
    </View>
  );
}
