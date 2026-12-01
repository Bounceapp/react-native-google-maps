import { processColor as rnProcessColor } from 'react-native';

// See processColor.ts. A PlatformColor or DynamicColorIOS comes back as an object: not a number.
export function processColor(color: string): number | undefined {
  const processed = rnProcessColor(color);
  return typeof processed === 'number' ? processed : undefined;
}
