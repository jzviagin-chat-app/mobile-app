import { onlineManager, QueryClient } from '@tanstack/query-core';
import { autorun } from 'mobx';

import { ApiError, NetworkError, type DeviceOut } from '@/lib/api';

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
function shown(
  fetchDevices: jest.Mock<Promise<DeviceOut[]>, []>,
  removeDevice = jest.fn(async (_id: string) => {}),
) {
  const store = new DevicesStore({ queryClient, fetchDevices, removeDevice });
  stopReading = autorun(() => {
    void store.status;
    void store.list;
  });
  return store;
}

describe('DevicesStore', () => {
  it('fetches only when shown', async () => {
    const fetchDevices = jest.fn(async () => []);
    new DevicesStore({ queryClient, fetchDevices, removeDevice: jest.fn() });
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
    expect(store.loaded).toBe(false);
    await until(() => store.status === 'ready');
    expect(store.loaded).toBe(true);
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

  it('"Try again" after an error: the list', async () => {
    const fetchDevices = jest
      .fn<Promise<DeviceOut[]>, []>()
      .mockRejectedValueOnce(new NetworkError('offline'))
      .mockResolvedValueOnce([device('me', true, null)]);
    const store = shown(fetchDevices);
    await until(() => store.status === 'error');
    expect(store.loaded).toBe(false);
    await store.refresh();
    await until(() => store.status === 'ready');
    expect(store.loaded).toBe(true);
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
    await until(() => store.status === 'error');
    expect(store.error).toBe('no_connection');
    expect(store.loaded).toBe(true);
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

  it('remove: signs the device out, then reloads the list', async () => {
    const fetchDevices = jest
      .fn<Promise<DeviceOut[]>, []>()
      .mockResolvedValueOnce([device('me', true, null), device('tab', false, null)])
      .mockResolvedValueOnce([device('me', true, null)]);
    const removeDevice = jest.fn(async (_id: string) => {});
    const store = shown(fetchDevices, removeDevice);
    await until(() => store.list.length === 2);
    const removing = store.remove('tab');
    expect(store.removing).toEqual(['tab']);
    await expect(removing).resolves.toEqual({ ok: true });
    expect(store.removing).toEqual([]);
    expect(removeDevice).toHaveBeenCalledWith('tab');
    await until(() => store.list.length === 1);
  });

  it.each([
    ['no answer', new NetworkError('offline'), 'no_connection'],
    ['a refusal', new ApiError(403, 'action_not_allowed'), 'server_error'],
  ])('remove fails (%s): the error, the list reloaded', async (_name, error, expected) => {
    const fetchDevices = jest.fn(async () => [
      device('me', true, null),
      device('tab', false, null),
    ]);
    const store = shown(
      fetchDevices,
      jest.fn((_id: string) => Promise.reject(error)),
    );
    await until(() => store.status === 'ready');
    await expect(store.remove('tab')).resolves.toEqual({ ok: false, error: expected });
    expect(store.removing).toEqual([]);
    await until(() => fetchDevices.mock.calls.length === 2);
  });

  it('several removes at once: each one is "removing" until its own answer', async () => {
    const answers: Record<string, () => void> = {};
    const removeDevice = jest.fn(
      (id: string) => new Promise<void>((resolve) => (answers[id] = resolve)),
    );
    const store = shown(
      jest.fn(async () => [device('me', true, null)]),
      removeDevice,
    );
    await until(() => store.status === 'ready');
    const a = store.remove('a');
    const b = store.remove('b');
    expect(store.removing).toEqual(['a', 'b']);
    answers.a?.();
    await a;
    expect(store.removing).toEqual(['b']);
    answers.b?.();
    await b;
    expect(store.removing).toEqual([]);
  });
});
