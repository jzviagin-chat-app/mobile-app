import type { QueryClient } from '@tanstack/query-core';
import { flow, makeAutoObservable } from 'mobx';

import { NetworkError, type DeviceOut } from '@/lib/api';
import { MobxQuery, type QueryStatus } from '@/lib/query';

import { byCurrentThenLastUsed, toDevice, type Device } from './device';

export const devicesQueryKey = ['devices'] as const;

export type DevicesError = 'no_connection' | 'server_error';

export type DevicesStoreDeps = {
  queryClient: QueryClient;
  /** GET /auth/devices with a fresh access token (RootStore wraps it in `authorized`). */
  fetchDevices: () => Promise<DeviceOut[]>;
  /** DELETE /auth/devices/{id} with a fresh access token. */
  removeDevice: (id: string) => Promise<void>;
};

export type RemoveResult = { ok: true } | { ok: false; error: DevicesError };

/**
 * The account's signed-in devices (README §5: server data in TanStack Query behind a store). Fetched when a
 * screen shows them, refetched when it shows them again or the app returns to the foreground (stale at once).
 * What the query is doing (`status`) and what it has (`list`, `loaded`) are separate: the screen combines them.
 */
export class DevicesStore {
  /** The devices being removed (their buttons show a spinner). A new array on every change. */
  removing: string[] = [];

  private readonly deps: DevicesStoreDeps;
  private readonly query: MobxQuery<DeviceOut[], typeof devicesQueryKey>;

  constructor(deps: DevicesStoreDeps) {
    this.deps = deps;
    this.query = new MobxQuery(deps.queryClient, () => ({
      queryKey: devicesQueryKey,
      queryFn: deps.fetchDevices,
    }));
    makeAutoObservable<this, 'deps' | 'query'>(
      this,
      { deps: false, query: false },
      { autoBind: true },
    );
  }

  /** A list has arrived at least once (it stays through later refetches and errors). */
  get loaded(): boolean {
    return this.query.data !== undefined;
  }

  /** This phone first, then by last use. Empty until the first answer. */
  get list(): Device[] {
    return (this.query.data ?? []).map(toDevice).sort(byCurrentThenLastUsed);
  }

  /** What the query is doing (QueryStatus). */
  get status(): QueryStatus {
    return this.query.status;
  }

  /** Why the last fetch failed, as a text code for the screen; null when it didn't fail. */
  get error(): DevicesError | null {
    return toDevicesError(this.query.error);
  }

  /** Pull to refresh, or "Try again" after an error: `status` is `refreshing` meanwhile. */
  refresh(): Promise<void> {
    return this.query.refetch();
  }

  /** Signs another device out (asked for after a confirmation), then reloads the list. */
  remove = flow(function* (this: DevicesStore, id: string) {
    this.removing = [...this.removing, id];
    try {
      yield this.deps.removeDevice(id);
      return { ok: true } as RemoveResult;
    } catch (error) {
      return { ok: false, error: toDevicesError(error) ?? 'server_error' } as RemoveResult;
    } finally {
      this.removing = this.removing.filter((removing) => removing !== id);
      void this.deps.queryClient.invalidateQueries({ queryKey: devicesQueryKey });
    }
  });
}

function toDevicesError(error: unknown): DevicesError | null {
  if (error instanceof NetworkError) return 'no_connection';
  if (error) return 'server_error';
  return null;
}
