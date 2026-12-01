import type { QueryClient } from '@tanstack/query-core';
import { flow, makeAutoObservable } from 'mobx';

import { NetworkError, SignedOutError, type DeviceOut } from '@/lib/api';
import { MobxQuery } from '@/lib/query';

import { byCurrentThenLastUsed, toDevice, type Device } from './device';

export const devicesQueryKey = ['devices'] as const;

/** What the screen shows instead of the list: still loading, waiting for a network, or failed. */
export type DevicesStatus = 'loading' | 'waiting' | 'error' | 'ready';
export type DevicesError = 'no_connection' | 'server_error';

export type DevicesStoreDeps = {
  queryClient: QueryClient;
  /** GET /auth/devices with a fresh access token (RootStore wraps it in `authorized`). */
  fetchDevices: () => Promise<DeviceOut[]>;
};

/**
 * The account's signed-in devices (README §5: server data in TanStack Query behind a store). Fetched when a
 * screen shows them, refetched when it shows them again or the app returns to the foreground (stale at once).
 */
export class DevicesStore {
  /** A pull to refresh is running (background refetches don't show a spinner). */
  refreshing = false;

  private readonly query: MobxQuery<DeviceOut[], typeof devicesQueryKey>;

  constructor({ queryClient, fetchDevices }: DevicesStoreDeps) {
    this.query = new MobxQuery(queryClient, () => ({
      queryKey: devicesQueryKey,
      queryFn: fetchDevices,
    }));
    makeAutoObservable<this, 'query'>(this, { query: false }, { autoBind: true });
  }

  /** This phone first, then by last use. Empty until the first answer. */
  get list(): Device[] {
    return (this.query.data ?? []).map(toDevice).sort(byCurrentThenLastUsed);
  }

  get status(): DevicesStatus {
    if (this.query.data !== undefined) return 'ready';
    if (this.query.isPaused) return 'waiting';
    if (this.error !== null) return 'error';
    return 'loading';
  }

  /**
   * Why the last fetch failed (shown also above a list that couldn't be updated). A sign-out isn't an error
   * here: the app leaves this screen.
   */
  get error(): DevicesError | null {
    const error = this.query.error;
    if (error === null || error instanceof SignedOutError) return null;
    return error instanceof NetworkError ? 'no_connection' : 'server_error';
  }

  /** The phone is offline: a list is shown from the cache, a refresh waits for the network. */
  get waitingForNetwork(): boolean {
    return this.query.isPaused;
  }

  /** The spinner of a pull to refresh: not while the request waits for the network. */
  get isRefreshing(): boolean {
    return this.refreshing && !this.query.isPaused;
  }

  /** Pull to refresh, or "Try again" after an error. */
  refresh = flow(function* (this: DevicesStore) {
    this.refreshing = true;
    try {
      yield this.query.refetch();
    } finally {
      this.refreshing = false;
    }
  });
}
