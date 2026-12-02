import { observer } from 'mobx-react-lite';
import { useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { Button, Screen, Text, useTheme } from '@/ui';

import type { Device } from '../device';
import type { DevicesStore } from '../devices-store';
import { describeLastUsed } from '../last-used';

/**
 * The account's signed-in devices: this phone first. Placeholder home for it until Settings exists
 * (Settings → Linked devices). Removing a device comes next (PR 3).
 */
export const DevicesScreen = observer(function DevicesScreen({
  devices,
}: {
  devices: DevicesStore;
}) {
  const { t } = useTranslation();
  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        {t('devices.title')}
      </Text>
      <DevicesBody devices={devices} />
    </Screen>
  );
});

/** No list yet: waiting, an error or a spinner. A list: an optional line above it, then the list. */
const DevicesBody = observer(function DevicesBody({ devices }: { devices: DevicesStore }) {
  const { t } = useTranslation();
  const theme = useTheme();
  // "today" / "yesterday" relative to when the screen was opened (a render must not read the clock).
  const [now] = useState(Date.now);
  const waiting = devices.status === 'waiting';
  const error = devices.status === 'error' ? devices.error : null;

  async function remove(device: Device) {
    const result = await devices.remove(device.id);
    if (!result.ok) Alert.alert(t(`devices.errors.${result.error}`));
  }

  function confirmRemove(device: Device) {
    Alert.alert(
      t('devices.confirmTitle', { name: deviceName(device, t) }),
      t('devices.confirmMessage'),
      [
        { text: t('devices.cancel'), style: 'cancel' },
        { text: t('devices.remove'), style: 'destructive', onPress: () => void remove(device) },
      ],
    );
  }

  if (!devices.loaded) {
    if (waiting) return <Text muted>{t('devices.waiting')}</Text>;
    if (error) {
      return (
        <>
          <Text style={{ color: theme.colors.danger }}>{t(`devices.errors.${error}`)}</Text>
          <Button
            testID="devices-retry"
            variant="secondary"
            title={t('devices.retry')}
            onPress={() => void devices.refresh()}
          />
        </>
      );
    }
    return <ActivityIndicator testID="devices-loading" color={theme.colors.primary} />;
  }

  return (
    <>
      {waiting && (
        <Text variant="caption" muted>
          {t('devices.waiting')}
        </Text>
      )}
      {error && (
        <Text variant="caption" style={{ color: theme.colors.danger }}>
          {t(`devices.errors.${error}`)}
        </Text>
      )}
      <FlatList
        testID="devices-list"
        data={devices.list}
        keyExtractor={(device) => device.id}
        extraData={devices.removing} // rows redraw only when the data or this changes
        renderItem={({ item }) => (
          <DeviceRow
            device={item}
            now={now}
            removing={devices.removing.includes(item.id)}
            onRemove={() => confirmRemove(item)}
          />
        )}
        contentContainerStyle={{ gap: theme.spacing.sm }}
        refreshControl={
          <RefreshControl
            refreshing={devices.status === 'refreshing'}
            onRefresh={() => void devices.refresh()}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary]}
            progressBackgroundColor={theme.colors.surface}
          />
        }
      />
    </>
  );
});

/** The device's name, or "Android device" / "iOS device" when it has none. */
function deviceName(device: Device, t: TFunction): string {
  return (
    device.name ?? t('devices.unnamed', { platform: t(`devices.platform.${device.platform}`) })
  );
}

type RowProps = { device: Device; now: number; removing: boolean; onRemove: () => void };

function DeviceRow({ device, now, removing, onRemove }: RowProps) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const details = [t(`devices.platform.${device.platform}`)];
  if (device.lastUsedAt !== null) {
    const lastUsed = describeLastUsed(device.lastUsedAt, now, i18n.language);
    details.push(
      lastUsed.day === 'date'
        ? t('devices.lastUsed.date', { date: lastUsed.date, time: lastUsed.time })
        : t(`devices.lastUsed.${lastUsed.day}`, { time: lastUsed.time }),
    );
  }
  return (
    <View
      testID={`device-${device.id}`}
      style={[
        styles.row,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          padding: theme.spacing.md,
          gap: theme.spacing.xs,
        },
      ]}
    >
      <View style={[styles.line, { gap: theme.spacing.sm }]}>
        <Text style={styles.name} numberOfLines={1}>
          {deviceName(device, t)}
        </Text>
        {device.isCurrent ? (
          <Text variant="caption" style={{ color: theme.colors.primary }}>
            {t('devices.thisPhone')}
          </Text>
        ) : null}
      </View>
      <Text variant="caption" muted>
        {details.join(' · ')}
      </Text>
      {device.isCurrent ? null : (
        <Button
          testID={`remove-${device.id}`}
          variant="secondary"
          title={t('devices.remove')}
          loading={removing}
          onPress={onRemove}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderRadius: 12, borderWidth: 1 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { flexShrink: 1, fontWeight: '600' },
});
