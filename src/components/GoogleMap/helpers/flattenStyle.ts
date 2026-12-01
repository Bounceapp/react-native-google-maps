import type { CSSProperties } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

/**
 * A React Native `style` (an object, or nested arrays of them with falsy entries) as one object
 * for a DOM element. Values pass through as they are: a numeric size becomes pixels, and React
 * Native-only properties (`paddingHorizontal`, transform arrays…) mean nothing to the browser.
 */
export function flattenStyle(style: StyleProp<ViewStyle>): CSSProperties {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  if (style && typeof style === 'object') return style as unknown as CSSProperties;
  return {};
}
