// How the last slow animateCamera call settled, readable after the map screen is gone, so a
// flow can check that unmounting mid-animation settles the promise (E2E only).
const listeners = new Set<() => void>();
let value = 'none';

export const lastAnimation = {
  get: () => value,
  set: (next: string) => {
    value = next;
    listeners.forEach((listener) => listener());
  },
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
