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
  observableRef,
  onBecomeObserved,
  onBecomeUnobserved,
  reaction,
} from 'mobx';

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
 * - The getters are computed: a reader of `data` re-renders only when the data changes, not when a
 *   background refetch starts and ends (TanStack keeps the same data object for an identical answer).
 *
 * Read it inside `observer` components or reactions. Read anywhere else (an action, a test without a
 * reaction) it subscribes to nothing and returns the last result it saw.
 */
export class MobxQuery<TData, TKey extends QueryKey = QueryKey> {
  result: QueryObserverResult<TData, Error>;

  private readonly observer: QueryObserver<TData, Error, TData, TData, TKey>;
  private readonly options: () => MobxQueryOptions<TData, TKey>;
  private stopObserving: (() => void) | null = null;

  constructor(queryClient: QueryClient, options: () => MobxQueryOptions<TData, TKey>) {
    this.options = options;
    this.observer = new QueryObserver(queryClient, options());
    this.result = this.observer.getCurrentResult();
    makeObservable<this, 'setResult'>(this, {
      result: observableRef,
      data: computed,
      error: computed,
      isPending: computed,
      isPaused: computed,
      setResult: action,
    });
    onBecomeObserved(this, 'result', () => this.start());
    onBecomeUnobserved(this, 'result', () => this.stop());
  }

  /** The data of the last successful fetch (kept during a refetch and after a failed one). */
  get data(): TData | undefined {
    return this.result.data;
  }

  /** The last fetch's error, or null. */
  get error(): Error | null {
    return this.result.error;
  }

  /** No data yet (the first fetch is running, paused or failed). */
  get isPending(): boolean {
    return this.result.isPending;
  }

  /** Waiting for the network: the phone is offline (TanStack's onlineManager), no request is sent. */
  get isPaused(): boolean {
    return this.result.fetchStatus === 'paused';
  }

  /** Fetch again now (e.g. pull to refresh). Errors end up in `error`, never thrown. */
  async refetch(): Promise<void> {
    await this.observer.refetch();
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
