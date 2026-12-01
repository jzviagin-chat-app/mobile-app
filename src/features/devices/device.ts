import type { DeviceOut } from '@/lib/api';

export type DevicePlatform = 'android' | 'ios' | 'other';

/** One signed-in device of the account, as the devices screen shows it. */
export type Device = {
  id: string;
  /** The name from the phone's settings (Android) or its model (iOS); null if the app didn't send one. */
  name: string | null;
  platform: DevicePlatform;
  /** The device this app runs on. */
  isCurrent: boolean;
  /** The phone that signed in by SMS (the others are linked devices, later). */
  isPrimary: boolean;
  /** Last sign-in or token refresh (ms), on the server's clock; null if never seen since. */
  lastUsedAt: number | null;
};

export function toDevice(json: DeviceOut): Device {
  const lastUsedAt = json.last_seen_at === null ? null : Date.parse(json.last_seen_at);
  return {
    id: json.id,
    name: json.name,
    platform: json.platform === 'android' || json.platform === 'ios' ? json.platform : 'other',
    isCurrent: json.current,
    isPrimary: json.role === 'primary',
    lastUsedAt: lastUsedAt === null || Number.isNaN(lastUsedAt) ? null : lastUsedAt,
  };
}

/** This phone first, then the most recently used; never-seen devices last. */
export function byCurrentThenLastUsed(a: Device, b: Device): number {
  if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
  return (b.lastUsedAt ?? -Infinity) - (a.lastUsedAt ?? -Infinity);
}
