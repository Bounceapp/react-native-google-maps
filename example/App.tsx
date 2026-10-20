import { NavigationContainer } from '@react-navigation/native';
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { lastAnimation } from './src/lastAnimation';
import { Button, MapScreen } from './src/MapScreen';
import type { RootStackParamList } from './src/navigation';

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Screen name="Home" component={HomeScreen} options={{ title: 'react-native-google-maps' }} />
        <Stack.Screen name="Map" component={MapScreen} options={{ title: 'Stores' }} />
        <Stack.Screen name="Store" component={StoreScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

function HomeScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'Home'>) {
  // Settles after the map screen is gone when a slow animation was interrupted by going back.
  const animation = useSyncExternalStore(lastAnimation.subscribe, lastAnimation.get);
  return (
    <View style={styles.home}>
      <Button
        title="Store map (300 markers)"
        testID="open-map"
        onPress={() => navigation.navigate('Map')}
      />
      <Button
        title="Store map (2000 markers)"
        testID="open-map-2000"
        onPress={() => navigation.navigate('Map', { count: 2000 })}
      />
      <Text testID="last-animation" style={styles.hint}>{`animation:${animation}`}</Text>
      <Text style={styles.hint}>Performance measurements live in the bench app (../bench).</Text>
    </View>
  );
}

function StoreScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'Store'>) {
  return (
    <View style={styles.store}>
      <Text testID="store-title" style={styles.title}>{`Store ${route.params.id}`}</Text>
      <Button title="Back to map" testID="back" onPress={() => navigation.goBack()} />
    </View>
  );
}

const styles = StyleSheet.create({
  home: { flex: 1, padding: 24, gap: 12 },
  hint: { marginTop: 24, color: '#64748b' },
  store: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  title: { fontSize: 24, fontWeight: '600' },
});
