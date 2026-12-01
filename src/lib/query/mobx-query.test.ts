import { onlineManager, QueryClient } from '@tanstack/query-core';
import { autorun, observable, runInAction } from 'mobx';

import { MobxQuery } from './mobx-query';

/** Waits (real timers: TanStack hands results over on setTimeout 0) until `check` passes, at most 1 s. */
async function until(check: () => boolean): Promise<void> {
  const deadline = Date.now() + 1000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let queryClient: QueryClient;

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.mount();
});

afterEach(() => {
  queryClient.unmount();
  queryClient.clear();
  onlineManager.setOnline(true);
});

function devicesQuery(queryFn: () => Promise<string[]>, staleTime = 0) {
  return new MobxQuery(queryClient, () => ({ queryKey: ['devices'], queryFn, staleTime }));
}

function observersOf(key: readonly unknown[]): number {
  return queryClient.getQueryCache().find({ queryKey: key })?.getObserversCount() ?? 0;
}

describe('MobxQuery', () => {
  it('fetches nothing until something reactive reads it', async () => {
    const queryFn = jest.fn(async () => ['phone']);
    const query = devicesQuery(queryFn);
    expect(query.data).toBeUndefined(); // a plain read subscribes to nothing
    await settle();
    expect(queryFn).not.toHaveBeenCalled();
  });

  it('fetches on the first reader and gives it the data', async () => {
    const queryFn = jest.fn(async () => ['phone']);
    const query = devicesQuery(queryFn);
    const seen: (string[] | undefined)[] = [];
    const stop = autorun(() => seen.push(query.data));
    await until(() => query.data !== undefined);
    expect(queryFn).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([undefined, ['phone']]);
    expect(query.status).toBe('ready');
    stop();
  });

  it('two readers share one fetch', async () => {
    const queryFn = jest.fn(async () => ['phone']);
    const query = devicesQuery(queryFn);
    const stopA = autorun(() => query.data);
    const stopB = autorun(() => query.data);
    await until(() => query.data !== undefined);
    expect(queryFn).toHaveBeenCalledTimes(1);
    stopA();
    stopB();
  });

  it('unsubscribes when the last reader is gone, keeping the cache', async () => {
    const query = devicesQuery(async () => ['phone']);
    const stopA = autorun(() => query.data);
    const stopB = autorun(() => query.data);
    await until(() => query.data !== undefined);
    expect(observersOf(['devices'])).toBe(1);
    stopA();
    expect(observersOf(['devices'])).toBe(1);
    stopB();
    expect(observersOf(['devices'])).toBe(0);
    expect(queryClient.getQueryData(['devices'])).toEqual(['phone']);
  });

  it('a new reader of stale cached data sees it at once and refetches in the background', async () => {
    let answer = ['phone'];
    const queryFn = jest.fn(async () => answer);
    const query = devicesQuery(queryFn); // staleTime 0: stale at once
    const stop = autorun(() => query.data);
    await until(() => query.data !== undefined);
    stop();

    answer = ['phone', 'tablet'];
    const seen: (string[] | undefined)[] = [];
    const stopAgain = autorun(() => seen.push(query.data));
    await until(() => query.data?.length === 2);
    expect(seen).toEqual([['phone'], ['phone', 'tablet']]);
    expect(queryFn).toHaveBeenCalledTimes(2);
    stopAgain();
  });

  it('fresh cached data is served without a request', async () => {
    const queryFn = jest.fn(async () => ['phone']);
    const query = devicesQuery(queryFn, Infinity);
    const stop = autorun(() => query.data);
    await until(() => query.data !== undefined);
    stop();
    const stopAgain = autorun(() => query.data);
    await settle();
    expect(queryFn).toHaveBeenCalledTimes(1);
    stopAgain();
  });

  it('switches key when an observable in the options changes', async () => {
    const id = observable.box('a');
    const queryFn = jest.fn(
      async ({ queryKey }: { queryKey: readonly unknown[] }) => `user ${String(queryKey[1])}`,
    );
    const query = new MobxQuery(queryClient, () => ({
      queryKey: ['user', id.get()],
      queryFn,
      staleTime: Infinity,
    }));
    const stop = autorun(() => query.data);
    await until(() => query.data === 'user a');

    runInAction(() => id.set('b'));
    await until(() => query.data === 'user b');
    runInAction(() => id.set('a'));
    await until(() => query.data === 'user a'); // from the cache: still fresh
    expect(queryFn).toHaveBeenCalledTimes(2);
    stop();
  });

  it('an identical refetch does not re-run a reader of the data', async () => {
    const queryFn = jest.fn(async () => ['phone']);
    const query = devicesQuery(queryFn);
    let runs = 0;
    const stop = autorun(() => {
      void query.data;
      runs += 1;
    });
    await until(() => query.data !== undefined);
    const runsBefore = runs;
    await query.refetch();
    await settle();
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(runs).toBe(runsBefore);
    stop();
  });

  it('a failed fetch sets the error, never throws', async () => {
    const query = devicesQuery(async () => {
      throw new Error('boom');
    });
    const stop = autorun(() => query.error);
    await until(() => query.error !== null);
    expect(query.error?.message).toBe('boom');
    expect(query.data).toBeUndefined();
    stop();
  });

  it('offline: paused, no request; back online: fetched', async () => {
    onlineManager.setOnline(false);
    const queryFn = jest.fn(async () => ['phone']);
    const query = devicesQuery(queryFn);
    const stop = autorun(() => query.status);
    await until(() => query.status === 'waiting');
    expect(queryFn).not.toHaveBeenCalled();

    onlineManager.setOnline(true);
    await until(() => query.data !== undefined);
    expect(query.status).toBe('ready');
    expect(queryFn).toHaveBeenCalledTimes(1);
    stop();
  });

  describe('status: what it is doing, apart from the data', () => {
    /** Records every status a reader sees, with whether data was there. */
    function watch(query: ReturnType<typeof devicesQuery>) {
      const seen: string[] = [];
      const stop = autorun(() => seen.push(`${query.status}${query.data ? '+data' : ''}`));
      return { seen, stop };
    }

    it('first load: loading, then ready', async () => {
      const query = devicesQuery(async () => ['phone']);
      const { seen, stop } = watch(query);
      await until(() => query.status === 'ready');
      expect(seen).toEqual(['loading', 'ready+data']);
      stop();
    });

    it('refetch(): refreshing with the data kept, then ready', async () => {
      let resolve: (value: string[]) => void = () => {};
      const queryFn = jest
        .fn<Promise<string[]>, []>()
        .mockResolvedValueOnce(['phone'])
        .mockImplementationOnce(() => new Promise((r) => (resolve = r)));
      const query = devicesQuery(queryFn);
      const { seen, stop } = watch(query);
      await until(() => query.status === 'ready');
      const refetching = query.refetch();
      await until(() => query.status === 'refreshing');
      expect(query.data).toEqual(['phone']);
      resolve(['phone', 'tablet']);
      await refetching;
      await until(() => query.data?.length === 2);
      expect(seen).toEqual(['loading', 'ready+data', 'refreshing+data', 'ready+data']);
      stop();
    });

    it('a refetch nobody asked for (back in the foreground) is loading, with the data kept', async () => {
      let resolve: (value: string[]) => void = () => {};
      const queryFn = jest
        .fn<Promise<string[]>, []>()
        .mockResolvedValueOnce(['phone'])
        .mockImplementationOnce(() => new Promise((r) => (resolve = r)));
      const query = devicesQuery(queryFn);
      const { seen, stop } = watch(query);
      await until(() => query.status === 'ready');
      void queryClient.refetchQueries({ queryKey: ['devices'] });
      await until(() => query.status === 'loading');
      resolve(['phone']);
      await until(() => query.status === 'ready');
      expect(seen).toEqual(['loading', 'ready+data', 'loading+data', 'ready+data']);
      stop();
    });

    it('a failed refetch: error, the data kept', async () => {
      const queryFn = jest
        .fn<Promise<string[]>, []>()
        .mockResolvedValueOnce(['phone'])
        .mockRejectedValueOnce(new Error('timeout'));
      const query = devicesQuery(queryFn);
      const { stop } = watch(query);
      await until(() => query.status === 'ready');
      await query.refetch();
      await until(() => query.status === 'error');
      expect(query.data).toEqual(['phone']);
      expect(query.error?.message).toBe('timeout');
      stop();
    });

    it('refetch() offline: waiting, not refreshing; back online: refreshing, then ready', async () => {
      const query = devicesQuery(async () => ['phone']);
      const { seen, stop } = watch(query);
      await until(() => query.status === 'ready');
      onlineManager.setOnline(false);
      const refetching = query.refetch();
      await until(() => query.status === 'waiting');
      onlineManager.setOnline(true);
      await refetching;
      await until(() => query.status === 'ready');
      expect(seen).toContain('waiting+data');
      expect(seen.at(-1)).toBe('ready+data');
      stop();
    });

    it('two overlapping refetch() calls: refreshing until the last fetch ends, then ready', async () => {
      const resolvers: ((value: string[]) => void)[] = [];
      const queryFn = jest
        .fn<Promise<string[]>, []>()
        .mockResolvedValueOnce(['phone'])
        .mockImplementation(() => new Promise((r) => resolvers.push(r)));
      const query = devicesQuery(queryFn);
      const { stop } = watch(query);
      await until(() => query.status === 'ready');
      const first = query.refetch();
      await until(() => resolvers.length === 1);
      const second = query.refetch(); // cancels the first fetch; TanStack ends both with the second
      await until(() => resolvers.length === 2);
      expect(query.status).toBe('refreshing');
      resolvers[1]?.(['phone', 'tablet']);
      await Promise.all([first, second]);
      expect(query.status).toBe('ready');
      expect(query.data).toEqual(['phone', 'tablet']);
      stop();
    });
  });
});
