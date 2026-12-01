type Check = () => boolean;

// The answer is cached per module, so each test loads a fresh copy.
function load(): Check {
  let fn: Check | undefined;
  jest.isolateModules(() => {
    fn = (require('../utils/supportsVectorMaps') as { supportsVectorMaps: Check })
      .supportsVectorMaps;
  });
  return fn!;
}

const UNMASKED_RENDERER_WEBGL = 0x9246;
const loseContext = jest.fn();

/** A WebGL context, with the GPU's name through WEBGL_debug_renderer_info unless it is hidden. */
function fakeGL(renderer?: string) {
  return {
    getParameter: (p: number) => (p === UNMASKED_RENDERER_WEBGL ? renderer : null),
    getExtension: (name: string) => {
      if (name === 'WEBGL_lose_context') return { loseContext };
      if (name === 'WEBGL_debug_renderer_info' && renderer !== undefined) {
        return { UNMASKED_RENDERER_WEBGL };
      }
      return null;
    },
  };
}

const GPU = fakeGL('ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro, Unspecified Version)');

function stubContexts(contexts: Record<string, unknown>) {
  return jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(((type: string) => contexts[type] ?? null) as never);
}

afterEach(() => {
  jest.restoreAllMocks();
  loseContext.mockClear();
});

test('true with WebGL 2 on a GPU, and releases the test context', () => {
  stubContexts({ webgl2: GPU });
  expect(load()()).toBe(true);
  expect(loseContext).toHaveBeenCalledTimes(1);
});

// Maps JS asks for the same context, and falls back to raster without it.
test('asks for WebGL 2 without a major performance caveat', () => {
  const getContext = stubContexts({ webgl2: GPU });
  load()();
  expect(getContext).toHaveBeenCalledWith('webgl2', { failIfMajorPerformanceCaveat: true });
});

test('true when the browser hides the GPU, as Maps JS assumes', () => {
  stubContexts({ webgl2: fakeGL() });
  expect(load()()).toBe(true);
});

// Maps JS draws vector maps with WebGL 2 only, even on a GPU.
test('false with only WebGL 1', () => {
  stubContexts({ webgl: GPU });
  expect(load()()).toBe(false);
});

// Maps JS's blocklist: SwiftShader and llvmpipe anywhere in the name, the others as the whole name.
test.each([
  'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)',
  'llvmpipe (LLVM 15.0.7, 256 bits)',
  'Microsoft Basic Render Driver',
  'ANGLE (Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0)',
  'Software Adapter',
  'VMware SVGA 3D',
])('false on a GPU Maps JS blocks: %s', (renderer) => {
  stubContexts({ webgl2: fakeGL(renderer) });
  expect(load()()).toBe(false);
  expect(loseContext).toHaveBeenCalledTimes(1);
});

// Maps JS compares the whole name, so it lets these through; blocking them would lose users.
test.each([
  'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'Mesa softpipe',
  'NVIDIA GeForce RTX 4070 (Software Rendering Disabled)',
])('true on a GPU Maps JS lets through: %s', (renderer) => {
  stubContexts({ webgl2: fakeGL(renderer) });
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
  const getContext = stubContexts({ webgl2: GPU });
  const check = load();
  check();
  check();
  expect(getContext).toHaveBeenCalledTimes(1);
});
