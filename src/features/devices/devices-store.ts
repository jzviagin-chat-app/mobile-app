import type { QueryClient } from '@tanstack/query-core';
import { makeAutoObservable } from 'mobx';

import { NetworkError, SignedOutError, type DeviceOut } from '@/lib/api';
import { MobxQuery, type QueryStatus } from '@/lib/query';

import { byCurrentThenLastUsed, toDevice, type Device } from './device';

export const devicesQueryKey = ['devices'] as const;

export type DevicesError = 'no_connection' | 'server_error';

export type DevicesStoreDeps = {
  queryClient: QueryClient;
  /** GET /auth/devices with a fresh access token (RootStore wraps it in `authorized`). */
  fetchDevices: () => Promise<DeviceOut[]>;
};

/**
 * The account's signed-in devices (README §5: server data in TanStack Query behind a store). Fetched when a
 * screen shows them, refetched when it shows them again or the app returns to the foreground (stale at once).
 * What the query is doing (`status`) and what it has (`list`, `loaded`) are separate: the screen combines them.
 */
export class DevicesStore {
  private readonly query: MobxQuery<DeviceOut[], typeof devicesQueryKey>;

  constructor({ queryClient, fetchDevices }: DevicesStoreDeps) {
    this.query = new MobxQuery(queryClient, () => ({
      queryKey: devicesQueryKey,
      queryFn: fetchDevices,
    }));
    makeAutoObservable<this, 'query'>(this, { query: false }, { autoBind: true });
  }

  /** A list has arrived at least once (it stays through later refetches and errors). */
  get loaded(): boolean {
    return this.query.data !== undefined;
  }

  /** This phone first, then by last use. Empty until the first answer. */
  get list(): Device[] {
    return (this.query.data ?? []).map(toDevice).sort(byCurrentThenLastUsed);
  }

  /** What the query is doing (QueryStatus). A sign-out isn't an error here: the app leaves this screen. */
  get status(): QueryStatus {
    const status = this.query.status;
    return status === 'error' && this.error === null ? 'loading' : status;
  }

  /** Why the last fetch failed, as a text code for the screen; null when it didn't (or was a sign-out). */
  get error(): DevicesError | null {
    const error = this.query.error;
    if (error === null || error instanceof SignedOutError) return null;
    return error instanceof NetworkError ? 'no_connection' : 'server_error';
  }

  /** Pull to refresh, or "Try again" after an error: `status` is `refreshing` meanwhile. */
  refresh(): Promise<void> {
    return this.query.refetch();
  }
}
