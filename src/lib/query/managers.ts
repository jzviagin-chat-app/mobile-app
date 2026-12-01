import { focusManager, onlineManager } from '@tanstack/query-core';

/** Something that reports a value whenever it changes; returns the unsubscribe. */
export type Source<T> = { subscribe(listener: (value: T) => void): () => void };

export type QueryManagerSources = {
  /** True while the app is in the foreground (React Native's AppState is 'active'). */
  appActive: Source<boolean>;
  /** False only when the phone has no network at all. */
  online: Source<boolean>;
};

/**
 * Feeds TanStack Query the phone's state. On the web it listens to the browser's focus and online events;
 * React Native has neither, so without this its refetch-on-focus and pause-offline do nothing.
 *
 * - Back in the foreground → stale queries that a screen is reading refetch. Only those: the session itself
 *   still sends nothing on foreground (owner, 2026-11-23); such a refetch gets its token through
 *   `authorized` like any call.
 * - Offline → queries pause (no request, no error; `MobxQuery.status` is `waiting`) and run when the network returns.
 *
 * The managers are TanStack's own module-wide singletons: they listen while a QueryClient is mounted, and
 * `queryClient.unmount()` unsubscribes the sources.
 */
export function connectQueryManagers({ appActive, online }: QueryManagerSources): void {
  focusManager.setEventListener((setFocused) => appActive.subscribe(setFocused));
  onlineManager.setEventListener((setOnline) => online.subscribe(setOnline));
}
