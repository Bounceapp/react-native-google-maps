import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

/** Web only; native apps read their keys from the manifest / Info.plist. */
export const WEB_MAP = {
  apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY,
  mapId: Platform.OS === 'web' ? process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_MAP_ID : undefined,
};

/** Puts the middle of an icon on its coordinate. */
export const CENTER_ANCHOR = { x: 0.5, y: 0.5 };

/** Space a floating card takes at the bottom of the map: its height and the margin under it. */
export const CARD_HEIGHT = 112;
export const CARD_MARGIN = 24;
export const CARD_INSET = CARD_HEIGHT + CARD_MARGIN;

type CardProps = {
  title: string;
  subtitle: string;
  /** The screen's state as one line, for the E2E flows to read. */
  status: string;
  /** Floats over the bottom of the map; otherwise it is laid out under it. */
  floating?: boolean;
  testID?: string;
  onPress?: () => void;
  children?: ReactNode;
};

export function Card({ title, subtitle, status, floating, testID, onPress, children }: CardProps) {
  const heading = (
    <>
      <Text testID="card-title" style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <Text style={styles.subtitle} numberOfLines={1}>
        {subtitle}
      </Text>
    </>
  );
  return (
    <View style={[styles.card, floating && styles.floating]}>
      {/* Only the heading is the button: iOS reads a button as one element, which would hide the
          status line inside it from the E2E flows. */}
      {onPress ? (
        <Pressable
          testID={testID}
          accessibilityRole="button"
          onPress={onPress}
          style={styles.heading}>
          {heading}
        </Pressable>
      ) : (
        <View testID={testID} style={styles.heading}>
          {heading}
        </View>
      )}
      {children}
      <Text testID="status" style={styles.status}>
        {status}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: CARD_HEIGHT,
    padding: 16,
    gap: 4,
    justifyContent: 'center',
    backgroundColor: 'white',
  },
  floating: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: CARD_MARGIN,
    borderRadius: 16,
    shadowColor: '#0f172a',
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  heading: { gap: 4 },
  title: { fontSize: 18, fontWeight: '600', color: '#0f172a' },
  subtitle: { fontSize: 14, color: '#475569' },
  status: { marginTop: 4, fontSize: 11, fontFamily: 'monospace', color: '#94a3b8' },
});
