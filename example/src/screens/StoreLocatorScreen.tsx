import { GoogleMap, type MarkerData } from '@bounceapp/react-native-google-maps';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import storeFeaturedPin from '../../assets/pins/store-featured.webp';
import storeSelectedPin from '../../assets/pins/store-selected.webp';
import storePin from '../../assets/pins/store.webp';
import { Card, CARD_INSET } from '../components/Card';
import { CENTER_ANCHOR, WEB_MAP } from '../constants';
import { LISBON, makeStores } from '../helpers/stores';
import type { RootStackParamList } from '../navigation';

const PINS = {
  normal: storePin,
  featured: storeFeaturedPin,
  selected: storeSelectedPin,
};
const PIN_SIZE = { width: 38, height: 38 };

// Every tenth store is featured, and a few are closed.
const STORES = makeStores(300).map((store, i) => ({
  ...store,
  featured: i % 10 === 0,
  open: i % 7 !== 3,
}));

type Props = NativeStackScreenProps<RootStackParamList, 'StoreLocator'>;

/** Many image pins: tap one to select it, then its card to open the store. */
export function StoreLocatorScreen({ navigation }: Props) {
  const [status, setStatus] = useState('loading');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = STORES.find((store) => store.id === selectedId);

  // Rebuilt on every selection: the map diffs it by id, and only the two pins that changed are
  // sent to the native view.
  const markers = useMemo(
    () =>
      STORES.map((store): MarkerData => {
        const isSelected = store.id === selectedId;
        return {
          id: store.id,
          coordinate: store.coordinate,
          icon: isSelected ? PINS.selected : store.featured ? PINS.featured : PINS.normal,
          iconSize: PIN_SIZE,
          anchor: CENTER_ANCHOR,
          // The selected pin is drawn over its neighbours, closed stores under the open ones.
          zIndex: isSelected ? 200 : store.open ? 3 : 2,
          opacity: isSelected || store.open ? 1 : 0.5,
          accessibilityLabel: store.name,
        };
      }),
    [selectedId]
  );

  return (
    <View style={styles.screen}>
      <GoogleMap
        testID="map"
        style={styles.map}
        initialCamera={{ center: LISBON, zoom: 12 }}
        {...WEB_MAP}
        markers={markers}
        // Keeps the logo and the camera's centre clear of the card.
        padding={{ top: 0, right: 0, bottom: CARD_INSET, left: 0 }}
        onMapReady={() => setStatus('ready')}
        onMarkerPress={({ id }) => setSelectedId(id)}
        onPress={() => setSelectedId(null)}
      />
      {selected ? (
        <Card
          floating
          testID="store-card"
          title={selected.name}
          subtitle={`${selected.featured ? 'Featured · ' : ''}${selected.open ? 'Open now' : 'Closed'} · Tap for details`}
          status={`status:${status} markers:${markers.length} selected:${selected.id}`}
          onPress={() => navigation.push('Store', { id: selected.id })}
        />
      ) : (
        <Card
          floating
          title={`${STORES.length} stores nearby`}
          subtitle="Tap a pin to see a store"
          status={`status:${status} markers:${markers.length} selected:-`}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  map: { flex: 1 },
});
