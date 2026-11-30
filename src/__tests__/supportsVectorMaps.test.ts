import { supportsVectorMaps } from '..';

test('native SDKs always render vector maps', () => {
  expect(supportsVectorMaps()).toBe(true);
});
