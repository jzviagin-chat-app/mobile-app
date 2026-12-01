import type { NetworkState } from 'expo-network';

/**
 * Offline only when the phone says there's no network. An unknown type counts as online: a request then
 * just fails with "No connection" if there is none, instead of waiting forever for a network that is there.
 * (`isConnected` is about the phone's network, not whether our server answers.)
 */
export function isOnline(state: NetworkState): boolean {
  if (state.type === undefined) return state.isConnected !== false;
  return state.type !== 'NONE';
}
