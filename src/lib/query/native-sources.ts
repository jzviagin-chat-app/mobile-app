// The phone's real app state and network state, for connectQueryManagers (tests pass fakes instead).
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import { AppState } from 'react-native';

import type { QueryManagerSources } from './managers';
import { isOnline } from './network-state';

export function nativeQueryManagerSources(): QueryManagerSources {
  return {
    appActive: {
      subscribe(listener) {
        const subscription = AppState.addEventListener('change', (state) =>
          listener(state === 'active'),
        );
        return () => subscription.remove();
      },
    },
    online: {
      subscribe(listener) {
        let changed = false; // a change event is newer than the first reading
        let active = true;
        const subscription = addNetworkStateListener((state) => {
          changed = true;
          listener(isOnline(state));
        });
        // The listener reports changes only: read the state once at the start.
        getNetworkStateAsync().then(
          (state) => {
            if (active && !changed) listener(isOnline(state));
          },
          () => {}, // unknown: TanStack's default (online) stays
        );
        return () => {
          active = false;
          subscription.remove();
        };
      },
    },
  };
}
