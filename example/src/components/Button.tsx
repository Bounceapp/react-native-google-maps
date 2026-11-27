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
      <Text style={styles.buttonText}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    backgroundColor: '#111827',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  buttonText: { color: 'white', fontWeight: '600' },
});
