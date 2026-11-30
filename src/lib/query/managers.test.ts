import { focusManager, onlineManager, QueryClient } from '@tanstack/query-core';
import { autorun } from 'mobx';

import { fakeSource } from './fake-source';
import { connectQueryManagers, isOnline } from './managers';
import { MobxQuery } from './mobx-query';

async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 1000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const clients: QueryClient[] = [];

function setup() {
  const appActive = fakeSource<boolean>();
  const online = fakeSource<boolean>();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  connectQueryManagers({ appActive, online });
  queryClient.mount();
  clients.push(queryClient);
  return { appActive, online, queryClient };
}

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear()); // no gcTime timers left behind
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
});

describe('connectQueryManagers', () => {
  it('TanStack follows the app state and the network', () => {
    const { appActive, online, queryClient } = setup();
    appActive.emit(false);
    expect(focusManager.isFocused()).toBe(false);
    appActive.emit(true);
    expect(focusManager.isFocused()).toBe(true);
    online.emit(false);
    expect(onlineManager.isOnline()).toBe(false);
    online.emit(true);
    expect(onlineManager.isOnline()).toBe(true);
    queryClient.unmount();
  });

  it('back in the foreground, a stale query being read refetches', async () => {
    const { appActive, queryClient } = setup();
    const queryFn = jest.fn(async () => ['phone']);
    const query = new MobxQuery(queryClient, () => ({ queryKey: ['devices'], queryFn }));
    const stop = autorun(() => query.data);
    await until(() => query.data !== undefined);

    appActive.emit(false);
    appActive.emit(true);
    await until(() => queryFn.mock.calls.length === 2);
    stop();
    queryClient.unmount();
  });

  it('unmounting the QueryClient unsubscribes from both sources', () => {
    const { appActive, online, queryClient } = setup();
    expect(appActive.listeners.size).toBe(1);
    expect(online.listeners.size).toBe(1);
    queryClient.unmount();
    expect(appActive.listeners.size).toBe(0);
    expect(online.listeners.size).toBe(0);
  });
});

describe('isOnline', () => {
  it.each([
    [{ type: 'WIFI', isConnected: true }, true],
    [{ type: 'CELLULAR', isConnected: true }, true],
    [{ type: 'NONE', isConnected: false }, false],
    [{ type: 'UNKNOWN', isConnected: false }, true], // unknown: don't block
    [{ isConnected: false }, false],
    [{}, true],
  ] as const)('%j → %s', (state, expected) => {
    expect(isOnline(state as Parameters<typeof isOnline>[0])).toBe(expected);
  });
});
