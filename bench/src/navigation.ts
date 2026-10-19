import type { BenchLib } from './BenchmarkScreen';

export type RootStackParamList = {
  Home: undefined;
  /** `autorun` starts the run once the map is ready; `report` is a URL the results are POSTed to. */
  Benchmark: { lib: BenchLib; count: number; autorun?: string; report?: string };
};
