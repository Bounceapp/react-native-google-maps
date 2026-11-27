import type { BenchLib, FadeScenario } from './BenchmarkScreen';

export type RootStackParamList = {
  Home: undefined;
  /**
   * `autorun` starts the run once the map is ready; `report` is a URL the results are POSTed to.
   * `fade` runs a disappearAnimation scenario instead of the focus/zoom sequence (pnpm e2e:bench:android:fade).
   */
  Benchmark: { lib: BenchLib; count: number; autorun?: string; report?: string; fade?: FadeScenario };
};
