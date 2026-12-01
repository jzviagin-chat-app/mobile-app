import { onlineManager, QueryClient } from '@tanstack/query-core';
import { autorun } from 'mobx';

import { ApiError, NetworkError, SignedOutError, type DeviceOut } from '@/lib/api';

import { DevicesStore } from './devices-store';

async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 1000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const device = (id: string, current: boolean, lastSeen: string | null): DeviceOut => ({
  id,
  platform: 'android',
  name: id,
  role: current ? 'primary' : 'linked',
  created_at: '2026-11-01T00:00:00Z',
  last_seen_at: lastSeen,
  current,
});

let queryClient: QueryClient;
let stopReading: (() => void) | null = null;

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.mount();
});

afterEach(() => {
  stopReading?.();
  stopReading = null;
  queryClient.unmount();
  queryClient.clear();
  onlineManager.setOnline(true);
});

/** A store with a screen reading it (autorun stands in for the observer component). */
function shown(fetchDevices: jest.Mock<Promise<DeviceOut[]>, []>) {
  const store = new DevicesStore({ queryClient, fetchDevices });
  stopReading = autorun(() => {
    void store.status;
    void store.list;
    void store.isRefreshing;
  });
  return store;
}

describe('DevicesStore', () => {
  it('fetches only when shown', async () => {
    const fetchDevices = jest.fn(async () => []);
    new DevicesStore({ queryClient, fetchDevices });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchDevices).not.toHaveBeenCalled();
  });

  it('loading, then the list: this phone first, then by last use', async () => {
    const store = shown(
      jest.fn(async () => [
        device('old', false, '2026-11-01T00:00:00Z'),
        device('me', true, '2026-10-01T00:00:00Z'),
        device('new', false, '2026-11-30T00:00:00Z'),
      ]),
    );
    expect(store.status).toBe('loading');
    await until(() => store.status === 'ready');
    expect(store.list.map((d) => d.id)).toEqual(['me', 'new', 'old']);
    expect(store.error).toBeNull();
  });

  it.each([
    ['no answer', new NetworkError('offline'), 'no_connection'],
    ['a server error', new ApiError(500, 'internal_error'), 'server_error'],
    ['a refusal', new ApiError(403, 'action_not_allowed'), 'server_error'],
  ])('%s → error %s', async (_name, error, expected) => {
    const store = shown(jest.fn(() => Promise.reject(error)));
    await until(() => store.status === 'error');
    expect(store.error).toBe(expected);
  });

  it('a sign-out is not shown as an error (the app leaves the screen)', async () => {
    const store = shown(jest.fn(() => Promise.reject(new SignedOutError())));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(store.error).toBeNull();
    expect(store.status).toBe('loading');
  });

  it('"Try again" after an error fetches again', async () => {
    const fetchDevices = jest
      .fn<Promise<DeviceOut[]>, []>()
      .mockRejectedValueOnce(new NetworkError('offline'))
      .mockResolvedValueOnce([device('me', true, null)]);
    const store = shown(fetchDevices);
    await until(() => store.status === 'error');
    const refreshing = store.refresh();
    expect(store.refreshing).toBe(true);
    await refreshing;
    expect(store.refreshing).toBe(false);
    await until(() => store.status === 'ready');
    expect(store.list).toHaveLength(1);
  });

  it('a failed refresh keeps the list and reports the error', async () => {
    const fetchDevices = jest
      .fn<Promise<DeviceOut[]>, []>()
      .mockResolvedValueOnce([device('me', true, null)])
      .mockRejectedValueOnce(new NetworkError('timeout'));
    const store = shown(fetchDevices);
    await until(() => store.status === 'ready');
    await store.refresh();
    await until(() => store.error !== null);
    expect(store.status).toBe('ready');
    expect(store.error).toBe('no_connection');
    expect(store.list).toHaveLength(1);
  });

  it('offline: waiting, no request; back online: the list', async () => {
    onlineManager.setOnline(false);
    const fetchDevices = jest.fn(async () => [device('me', true, null)]);
    const store = shown(fetchDevices);
    await until(() => store.status === 'waiting');
    expect(fetchDevices).not.toHaveBeenCalled();
    onlineManager.setOnline(true);
    await until(() => store.status === 'ready');
  });

  it('a pull to refresh while offline shows no spinner, only "waiting"', async () => {
    const store = shown(jest.fn(async () => [device('me', true, null)]));
    await until(() => store.status === 'ready');
    onlineManager.setOnline(false);
    const refreshing = store.refresh();
    await until(() => store.waitingForNetwork);
    expect(store.refreshing).toBe(true);
    expect(store.isRefreshing).toBe(false);
    expect(store.status).toBe('ready');
    onlineManager.setOnline(true); // the waiting refresh runs and ends
    await refreshing;
    expect(store.refreshing).toBe(false);
  });
});
