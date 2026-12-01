import { DevicesScreen } from '@/features/devices';
import { useRootStore } from '@/root';

// /devices: a placeholder address until Settings exists (later Settings → Linked devices).
export default function DevicesRoute() {
  const { devices } = useRootStore();
  return <DevicesScreen devices={devices} />;
}
