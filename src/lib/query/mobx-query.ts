import {
  notifyManager,
  QueryObserver,
  type QueryClient,
  type QueryKey,
  type QueryObserverOptions,
  type QueryObserverResult,
} from '@tanstack/query-core';
import {
  action,
  computed,
  makeObservable,
  observable,
  observableRef,
  onBecomeObserved,
  onBecomeUnobserved,
  reaction,
} from 'mobx';

/**
 * What the query is doing right now (exactly one). It says nothing about the data: a list stays in `data`
 * through every status, and the screen decides what to show with both.
 * - `loading`: a fetch nobody asked for is running (first load, back in the foreground, network back), or
 *   none has started yet;
 * - `refreshing`: a fetch asked for with `refetch()` is running (pull to refresh, "Try again");
 * - `waiting`: a fetch is due, but the phone is offline (no request until it's back);
 * - `error`: the last fetch failed (`error` says why), nothing running;
 * - `ready`: the last fetch succeeded, nothing running.
 */
export type QueryStatus = 'loading' | 'refreshing' | 'waiting' | 'error' | 'ready';

export type MobxQueryOptions<TData, TKey extends QueryKey> = QueryObserverOptions<
  TData,
  Error,
  TData,
  TData,
  TKey
>;

/**
 * One TanStack query, readable by MobX (README §5): what `useQuery` is for React components, for stores.
 *
 * - Lazy: it subscribes when something reactive (an `observer` screen, a `reaction`) first reads it, which
 *   fetches if the data is missing or stale; it unsubscribes when the last reader is gone (TanStack keeps
 *   the data cached for `gcTime`).
 * - `options` is a function and may read observables (an id): when they change, the query switches key.
 *   TanStack then serves the cache or fetches, and only results for the current key arrive.
 * - `data` (what it has) and `status` (what it's doing) are separate: the screen decides what to show with
 *   both. A reader of `data` re-renders only when the data changes, not when a background refetch starts
 *   and ends (TanStack keeps the same data object for an identical answer).
 *
 * Read it inside `observer` components or reactions. Read anywhere else (an action, a test without a
 * reaction) it subscribes to nothing and returns the last result it saw.
 */
export class MobxQuery<TData, TKey extends QueryKey = QueryKey> {
  result: QueryObserverResult<TData, Error>;
  /** How many `refetch()` calls are running (a second pull while the first runs counts too). */
  private refetches = 0;

  private readonly observer: QueryObserver<TData, Error, TData, TData, TKey>;
  private readonly options: () => MobxQueryOptions<TData, TKey>;
  private stopObserving: (() => void) | null = null;

  constructor(queryClient: QueryClient, options: () => MobxQueryOptions<TData, TKey>) {
    this.options = options;
    this.observer = new QueryObserver(queryClient, options());
    this.result = this.observer.getCurrentResult();
    makeObservable<this, 'setResult' | 'refetches' | 'countRefetch'>(this, {
      result: observableRef,
      refetches: observable,
      data: computed,
      error: computed,
      status: computed,
      setResult: action,
      countRefetch: action,
    });
    onBecomeObserved(this, 'result', () => this.start());
    onBecomeUnobserved(this, 'result', () => this.stop());
  }

  /** The data of the last successful fetch: kept during a refetch and after a failed one, whatever `status` says. */
  get data(): TData | undefined {
    return this.result.data;
  }

  /** The last fetch's error, or null. */
  get error(): Error | null {
    return this.result.error;
  }

  /** What the query is doing now (see QueryStatus). */
  get status(): QueryStatus {
    const { fetchStatus, status } = this.result;
    if (fetchStatus === 'paused') return 'waiting';
    if (fetchStatus === 'fetching') return this.refetches > 0 ? 'refreshing' : 'loading';
    if (status === 'error') return 'error';
    if (status === 'success') return 'ready';
    return 'loading'; // nothing fetched yet
  }

  /**
   * Fetch again now, asked for by the user (pull to refresh, "Try again"): `status` is `refreshing` until it
   * ends. Errors end up in `error`, never thrown. Offline it waits for the network (`status` is `waiting`).
   */
  async refetch(): Promise<void> {
    this.countRefetch(1);
    try {
      await this.observer.refetch();
    } finally {
      this.countRefetch(-1);
    }
  }

  /**
   * Also takes the latest result: when a refetch ends, its result may still be on its way (handed over on
   * the next tick), and without it `status` would read `loading` for a moment between `refreshing` and
   * `ready`.
   */
  private countRefetch(change: 1 | -1): void {
    this.refetches += change;
    this.result = this.observer.getCurrentResult();
  }

  private setResult(result: QueryObserverResult<TData, Error>): void {
    this.result = result;
  }

  private start(): void {
    // TanStack calls its listeners synchronously, possibly while MobX is still rendering a reader: hand the
    // results over on TanStack's scheduler instead, like its own React adapter does.
    const update = notifyManager.batchCalls(() => this.setResult(this.observer.getCurrentResult()));
    this.observer.setOptions(this.options()); // the options may have changed while nobody read it
    const stopOptions = reaction(this.options, (next) => this.observer.setOptions(next));
    const unsubscribe = this.observer.subscribe(update); // fetches if missing or stale
    update();
    this.stopObserving = () => {
      stopOptions();
      unsubscribe();
    };
  }

  private stop(): void {
    this.stopObserving?.();
    this.stopObserving = null;
  }
}
