/**
 * @jest-environment node
 */
import type { createElement as CreateElement } from 'react';
import type { renderToString as RenderToString } from 'react-dom/server';

import type * as Api from '../index';

type Exports = typeof Api;

// A server render has no DOM and, outside Expo (Next.js…), no __DEV__. The real modules are
// loaded only after __DEV__ is removed, so a top-level read of window or __DEV__ fails here. React
// is loaded with them: an isolated registry has its own copy, and hooks need the same one.
let api: Exports;
let createElement: typeof CreateElement;
let renderToString: typeof RenderToString;
const dev = (globalThis as any).__DEV__;
beforeAll(() => {
  delete (globalThis as any).__DEV__;
  jest.isolateModules(() => {
    api = require('../index');
    ({ createElement } = require('react'));
    ({ renderToString } = require('react-dom/server'));
  });
});
afterAll(() => {
  (globalThis as any).__DEV__ = dev;
});

const london = { latitude: 51.5, longitude: -0.12 };
const paris = { latitude: 48.86, longitude: 2.35 };

// One check per runtime export of index.ts (types are erased).
const checks: { [K in keyof Exports]: (api: Exports) => void } = {
  GoogleMap: ({ GoogleMap }) => {
    const html = renderToString(
      createElement(GoogleMap, {
        style: { flex: 1 },
        apiKey: 'key',
        mapId: 'map',
        initialCamera: { center: london, zoom: 12 },
        markers: [{ id: 'a', coordinate: london, title: 'A' }],
        polylines: [{ id: 'p', coordinates: [london, paris] }],
      })
    );
    expect(html).toContain('<div style="position:absolute;inset:0"></div>');
  },
  arcCoordinates: ({ arcCoordinates }) => {
    expect(arcCoordinates(london, paris)).toHaveLength(49);
  },
  decodePolyline: ({ decodePolyline }) => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toHaveLength(3);
  },
  supportsVectorMaps: ({ supportsVectorMaps }) => {
    expect(supportsVectorMaps()).toBe(false);
  },
};

describe('server rendering', () => {
  it('has no DOM', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('checks every export of index.ts', () => {
    expect(Object.keys(api).sort()).toEqual(Object.keys(checks).sort());
  });

  it.each(Object.keys(checks) as (keyof Exports)[])('%s works without a DOM', (name) => {
    expect.hasAssertions();
    checks[name](api);
  });
});
