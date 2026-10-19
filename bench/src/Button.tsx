import { Pressable, StyleSheet, Text } from 'react-native';

export function Button({
  title,
  testID,
  onPress,
}: {
  title: string;
  testID: string;
  onPress: () => void;
}) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={styles.button}>
      <Text style={styles.text}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#0f172a',
  },
  text: { color: 'white', fontWeight: '600' },
});
