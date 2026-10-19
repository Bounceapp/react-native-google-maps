import { NavigationContainer } from '@react-navigation/native';
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { StyleSheet, Text, View } from 'react-native';

import { BENCH_COUNTS, BENCH_LIBS, BenchmarkScreen } from './src/BenchmarkScreen';
import { Button } from './src/Button';
import type { RootStackParamList } from './src/navigation';

const Stack = createNativeStackNavigator<RootStackParamList>();

// Deep links for the harness, e.g. rngooglemapsbench://bench/react-native-google-maps/2000?autorun=1
const linking = {
  prefixes: ['rngooglemapsbench://'],
  config: {
    screens: {
      Home: '',
      Benchmark: { path: 'bench/:lib/:count', parse: { count: Number } },
    },
  },
};

export default function App() {
  return (
    <NavigationContainer linking={linking}>
      <Stack.Navigator>
        <Stack.Screen name="Home" component={HomeScreen} options={{ title: 'react-native-google-maps bench' }} />
        <Stack.Screen name="Benchmark" component={BenchmarkScreen} options={{ title: 'Benchmark' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

/** One button per (library, marker count); e2e/run-*.py tap them by testID. */
function HomeScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'Home'>) {
  return (
    <View style={styles.home} testID="bench-home">
      <Text style={styles.heading}>Mounts the same N markers through each library.</Text>
      {BENCH_COUNTS.map((count) => (
        <View key={count} style={styles.row}>
          {BENCH_LIBS.map((lib) => (
            <Button
              key={lib}
              title={`${lib} ×${count}`}
              testID={`bench-${lib}-${count}`}
              onPress={() => navigation.navigate('Benchmark', { lib, count })}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  home: { flex: 1, padding: 24, gap: 12 },
  heading: { fontWeight: '600' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
