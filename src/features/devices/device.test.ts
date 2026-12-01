import type { DeviceOut } from '@/lib/api';

import { byCurrentThenLastUsed, toDevice } from './device';

const json = (overrides: Partial<DeviceOut> = {}): DeviceOut => ({
  id: 'd1',
  platform: 'android',
  name: 'Galaxy S22',
  role: 'primary',
  created_at: '2026-11-03T10:00:00Z',
  last_seen_at: '2026-12-01T12:03:00Z',
  current: true,
  ...overrides,
});

describe('toDevice', () => {
  it('turns the JSON into the app model', () => {
    expect(toDevice(json())).toEqual({
      id: 'd1',
      name: 'Galaxy S22',
      platform: 'android',
      isCurrent: true,
      isPrimary: true,
      lastUsedAt: Date.parse('2026-12-01T12:03:00Z'),
    });
  });

  it.each([
    ['ios', 'ios'],
    ['web', 'other'],
    ['something new', 'other'],
  ])('platform %s → %s', (platform, expected) => {
    expect(toDevice(json({ platform })).platform).toBe(expected);
  });

  it('a linked device, never seen, without a name', () => {
    expect(
      toDevice(json({ role: 'linked', name: null, last_seen_at: null, current: false })),
    ).toMatchObject({ isPrimary: false, name: null, lastUsedAt: null, isCurrent: false });
  });

  it('an unreadable time counts as never seen', () => {
    expect(toDevice(json({ last_seen_at: 'yesterday-ish' })).lastUsedAt).toBeNull();
  });
});

describe('byCurrentThenLastUsed', () => {
  it('this phone first, then the most recent, never-seen last', () => {
    const devices = [
      toDevice(json({ id: 'never', current: false, last_seen_at: null })),
      toDevice(json({ id: 'old', current: false, last_seen_at: '2026-11-01T00:00:00Z' })),
      toDevice(json({ id: 'me', current: true, last_seen_at: '2026-10-01T00:00:00Z' })),
      toDevice(json({ id: 'new', current: false, last_seen_at: '2026-11-30T00:00:00Z' })),
    ];
    expect(devices.sort(byCurrentThenLastUsed).map((d) => d.id)).toEqual([
      'me',
      'new',
      'old',
      'never',
    ]);
  });
});
