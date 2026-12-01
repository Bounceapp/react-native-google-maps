const UNMOUNTED = 'react-native-google-maps: the map was unmounted';

/** What a command gets when the map unmounts before or while it runs, with the native code. */
export function unmountedError(): Error {
  return Object.assign(new Error(UNMOUNTED), { code: 'ERR_MAP_UNMOUNTED' });
}

/**
 * The gate ref commands wait behind until the map is ready. Closing it (unmount) rejects everyone
 * waiting and everyone who asks afterwards, so no consumer `await` hangs on a map that is gone.
 * Reopening (React strict mode runs effects twice) puts it back the way it was.
 */
export class Ready {
  /** True once the map reported ready. */
  settled = false;
  private closed = false;
  private pending = createPending();

  get promise(): Promise<void> {
    return this.closed ? Promise.reject(unmountedError()) : this.pending.promise;
  }

  resolve() {
    this.settled = true;
    this.pending.resolve();
  }

  close() {
    this.closed = true;
    this.pending.reject(unmountedError());
  }

  reopen() {
    if (!this.closed) return;
    this.closed = false;
    if (!this.settled) this.pending = createPending();
  }
}

function createPending() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // A close with nobody waiting must not surface as an unhandled rejection.
  promise.catch(() => {});
  return { promise, resolve, reject };
}
