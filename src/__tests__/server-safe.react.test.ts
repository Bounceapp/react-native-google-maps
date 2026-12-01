/**
 * @jest-environment node
 */
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

import * as api from '../index';

// A Next.js server render without react-native-web: the `react` Jest project resolves files as
// such a bundler does and fails if React Native loads. server-safe.web.test.ts covers the same
// render through react-native-web, and without __DEV__.
describe('server rendering with React DOM', () => {
  it('renders an empty container', () => {
    const html = renderToString(
      createElement(api.GoogleMap, {
        style: { flex: 1 },
        testID: 'map',
        className: 'map',
        dataSet: { fooBar: 'baz' },
        apiKey: 'key',
        mapId: 'map',
        initialCamera: { center: { latitude: 51.5, longitude: -0.12 }, zoom: 12 },
        markers: [{ id: 'a', coordinate: { latitude: 51.5, longitude: -0.12 } }],
      })
    );
    expect(html).toBe(
      '<div data-foo-bar="baz" class="map" style="contain:layout;flex:1" data-testid="map"><div style="position:absolute;inset:0"></div></div>'
    );
  });

  it('has the web supportsVectorMaps, which answers false without a DOM', () => {
    expect(api.supportsVectorMaps()).toBe(false);
  });
});
