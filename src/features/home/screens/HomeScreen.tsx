import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';

import type { AuthStore } from '@/features/auth';
import { Button, Screen, Text } from '@/ui';

type Props = {
  auth: AuthStore;
  /** Opens the devices list (the route decides where it lives). */
  onOpenDevices: () => void;
};

/**
 * Placeholder for the logged-in home (the chats list comes in phase 9). For now: the devices list (until
 * Settings exists) and sign out.
 */
export const HomeScreen = observer(function HomeScreen({ auth, onOpenDevices }: Props) {
  const { t } = useTranslation();
  return (
    <Screen centered>
      <Text variant="title" accessibilityRole="header">
        {t('home.title')}
      </Text>
      <Text muted>{t('home.signedIn')}</Text>
      <Button
        testID="open-devices"
        variant="secondary"
        title={t('home.devices')}
        onPress={onOpenDevices}
      />
      <Button
        testID="sign-out"
        variant="secondary"
        title={t('home.signOut')}
        onPress={() => void auth.signOut()}
      />
    </Screen>
  );
});
