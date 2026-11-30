import { NavigationContainer } from '@react-navigation/native';
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from '@react-navigation/native-stack';
import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from './src/components/Button';
import { lastAnimation } from './src/helpers/lastAnimation';
import type { RootStackParamList } from './src/navigation';
import { AddressPickerScreen } from './src/screens/AddressPickerScreen';
import { DriverRouteScreen } from './src/screens/DriverRouteScreen';
import { MapScreen } from './src/screens/MapScreen';
import { PaddingScreen } from './src/screens/PaddingScreen';
import { PickupPointsScreen } from './src/screens/PickupPointsScreen';
import { RouteArcScreen } from './src/screens/RouteArcScreen';
import { StoreLocatorScreen } from './src/screens/StoreLocatorScreen';
import { UserLocationLabelScreen } from './src/screens/UserLocationLabelScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Screen name="Home" component={HomeScreen} options={{ title: 'react-native-google-maps' }} />
        <Stack.Screen
          name="StoreLocator"
          component={StoreLocatorScreen}
          options={{ title: 'Store locator' }}
        />
        <Stack.Screen
          name="PickupPoints"
          component={PickupPointsScreen}
          options={{ title: 'Pickup point picker' }}
        />
        <Stack.Screen
          name="AddressPicker"
          component={AddressPickerScreen}
          options={{ title: 'Address picker' }}
        />
        <Stack.Screen
          name="UserLocationLabel"
          component={UserLocationLabelScreen}
          options={{ title: 'User location label' }}
        />
        <Stack.Screen
          name="DriverRoute"
          component={DriverRouteScreen}
          options={{ title: 'Driver route' }}
        />
        <Stack.Screen name="RouteArc" component={RouteArcScreen} options={{ title: 'Trip arc' }} />
        <Stack.Screen name="Map" component={MapScreen} options={{ title: 'Playground' }} />
        <Stack.Screen name="Padding" component={PaddingScreen} options={{ title: 'Padding' }} />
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
      <Text style={styles.heading}>Use cases</Text>
      <Button
        title="Store locator"
        testID="open-store-locator"
        onPress={() => navigation.navigate('StoreLocator')}
      />
      <Button
        title="Pickup point picker"
        testID="open-pickup-points"
        onPress={() => navigation.navigate('PickupPoints')}
      />
      <Button
        title="Address picker"
        testID="open-address-picker"
        onPress={() => navigation.navigate('AddressPicker')}
      />
      <Button
        title="User location label"
        testID="open-user-location-label"
        onPress={() => navigation.navigate('UserLocationLabel')}
      />
      <Button
        title="Driver route"
        testID="open-driver-route"
        onPress={() => navigation.navigate('DriverRoute')}
      />
      <Button
        title="Trip arc"
        testID="open-route-arc"
        onPress={() => navigation.navigate('RouteArc')}
      />
      <Text style={styles.heading}>Every feature on one map</Text>
      <Button
        title="Playground (300 markers)"
        testID="open-map"
        onPress={() => navigation.navigate('Map')}
      />
      <Button
        title="Playground (2000 markers)"
        testID="open-map-2000"
        onPress={() => navigation.navigate('Map', { count: 2000 })}
      />
      <Text style={styles.heading}>Checks</Text>
      <Button
        title="Padding"
        testID="open-padding"
        onPress={() => navigation.navigate('Padding')}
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
  heading: { marginTop: 8, fontSize: 13, fontWeight: '600', color: '#475569' },
  hint: { marginTop: 24, color: '#64748b' },
  store: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  title: { fontSize: 24, fontWeight: '600' },
});
