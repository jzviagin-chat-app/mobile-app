import { onlineManager } from '@tanstack/query-core';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { observer } from 'mobx-react-lite';
import * as ReactNative from 'react-native';

import { ApiError, type DeviceOut } from '@/lib/api';
import { fakeSource } from '@/lib/query/fake-source';
import type { StoredTokens } from '@/lib/token-storage';
import { RootStoreProvider, useRootStore } from '@/root';
import { memoryItem, testDeps } from '@/root/test-deps';
import { getTheme } from '@/ui';

import { DevicesScreen } from './DevicesScreen';

// As in the app: the devices screen exists only once the saved session is restored (signed in).
const Devices = observer(function Devices() {
  const { auth, devices } = useRootStore();
  return auth.isSignedIn ? <DevicesScreen devices={devices} /> : null;
});

type FakeApi = ReturnType<typeof testDeps>['fakeApi'];

const today = (hours: number, minutes: number) => {
  const at = new Date();
  at.setHours(hours, minutes, 0, 0);
  return at.toISOString();
};

const phone: DeviceOut = {
  id: 'phone',
  platform: 'android',
  name: 'Galaxy S22',
  role: 'primary',
  created_at: '2026-11-03T10:00:00Z',
  last_seen_at: today(0, 3),
  current: true,
};
const tablet: DeviceOut = {
  id: 'tablet',
  platform: 'ios',
  name: null,
  role: 'linked',
  created_at: '2026-11-10T10:00:00Z',
  last_seen_at: null,
  current: false,
};

async function renderDevices({
  language = 'en',
  scheme = 'light' as 'light' | 'dark',
  online = true,
  answer = (_api: FakeApi) => {},
} = {}) {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
  const network = fakeSource<boolean>();
  const deps = testDeps({
    locales: [{ languageCode: language }],
    tokenStorage: memoryItem<StoredTokens>({
      access: 'a',
      refresh: 'r',
      accessExpiresAt: Date.now() + 600_000,
    }),
    queryManagerSources: { appActive: fakeSource<boolean>(), online: network },
  });
  answer(deps.fakeApi);
  if (!online) onlineManager.setOnline(false);
  await render(
    <RootStoreProvider deps={deps}>
      <Devices />
    </RootStoreProvider>,
  );
  return { deps, network };
}

afterEach(() => onlineManager.setOnline(true));

describe('DevicesScreen', () => {
  it.each([
    ['en', 'Devices', 'This phone', 'Android · last used today 12:03 AM', 'iOS device', 'iOS'],
    ['he', 'מכשירים', 'הטלפון הזה', 'Android · שימוש אחרון היום 0:03', 'מכשיר iOS', 'iOS'],
  ])(
    'lists the devices in %s, this phone first, with the access token',
    async (language, title, thisPhone, phoneDetails, unnamed, tabletDetails) => {
      const { deps } = await renderDevices({
        language,
        answer: (api) => api.listDevices.mockResolvedValue([tablet, phone]),
      });
      expect(await screen.findByRole('header', { name: title })).toBeOnTheScreen();
      expect(await screen.findByText('Galaxy S22')).toBeOnTheScreen();
      expect(screen.getByText(thisPhone)).toBeOnTheScreen();
      expect(screen.getByText(phoneDetails)).toBeOnTheScreen();
      expect(screen.getByText(unnamed)).toBeOnTheScreen();
      expect(screen.getByText(tabletDetails)).toBeOnTheScreen();
      const rows = screen.getAllByTestId(/^device-/).map((row) => row.props.testID);
      expect(rows).toEqual(['device-phone', 'device-tablet']);
      expect(deps.fakeApi.listDevices).toHaveBeenCalledWith('a');
    },
  );

  it.each(['light', 'dark'] as const)('uses the %s palette', async (scheme) => {
    await renderDevices({
      scheme,
      answer: (api) => api.listDevices.mockResolvedValue([phone]),
    });
    expect(await screen.findByText('Devices')).toHaveStyle({
      color: getTheme(scheme).colors.text,
    });
    expect(await screen.findByText('This phone')).toHaveStyle({
      color: getTheme(scheme).colors.primary,
    });
  });

  it('shows a spinner while loading', async () => {
    await renderDevices({
      answer: (api) => api.listDevices.mockReturnValue(new Promise(() => {})),
    });
    expect(await screen.findByTestId('devices-loading')).toBeOnTheScreen();
  });

  it('an error offers "Try again", which loads the list', async () => {
    await renderDevices({
      answer: (api) =>
        api.listDevices
          .mockRejectedValueOnce(new ApiError(403, 'action_not_allowed'))
          .mockResolvedValueOnce([phone]),
    });
    expect(await screen.findByText('Something went wrong. Try again.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('devices-retry'));
    expect(await screen.findByText('Galaxy S22')).toBeOnTheScreen();
  });

  it.each([
    ['en', 'Waiting for a connection…'],
    ['he', 'ממתין לחיבור…'],
  ])('offline: waits without a request (%s)', async (language, waiting) => {
    const { deps } = await renderDevices({
      language,
      online: false,
      answer: (api) => api.listDevices.mockResolvedValue([phone]),
    });
    expect(await screen.findByText(waiting)).toBeOnTheScreen();
    expect(deps.fakeApi.listDevices).not.toHaveBeenCalled();
  });
});
