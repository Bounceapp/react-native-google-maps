type Check = () => boolean;

// The answer is cached per module, so each test loads a fresh copy.
function load(): Check {
  let fn: Check | undefined;
  jest.isolateModules(() => {
    fn = (require('../internal/supportsVectorMaps') as { supportsVectorMaps: Check })
      .supportsVectorMaps;
  });
  return fn!;
}

const loseContext = jest.fn();
const fakeGL = {
  getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null),
};

function stubContexts(contexts: Record<string, unknown>) {
  return jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(((type: string) => contexts[type] ?? null) as never);
}

afterEach(() => {
  jest.restoreAllMocks();
  loseContext.mockClear();
});

test('true with WebGL 2, and releases the test context', () => {
  stubContexts({ webgl2: fakeGL });
  expect(load()()).toBe(true);
  expect(loseContext).toHaveBeenCalledTimes(1);
});

test('true with only WebGL 1', () => {
  stubContexts({ webgl: fakeGL });
  expect(load()()).toBe(true);
});

test('false without WebGL', () => {
  stubContexts({});
  expect(load()()).toBe(false);
});

test('false when getContext throws', () => {
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(load()()).toBe(false);
});

test('checks once and caches the answer', () => {
  const getContext = stubContexts({ webgl2: fakeGL });
  const check = load();
  check();
  check();
  expect(getContext).toHaveBeenCalledTimes(1);
});
