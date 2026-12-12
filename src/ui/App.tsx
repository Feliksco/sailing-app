import { useEffect, useState } from 'preact/hooks';
import { useStore } from '../app/store';
import { EditBar } from './EditBar';
import { Instruments } from './Instruments';
import { MapView } from './MapView';
import { PlanSheet } from './PlanSheet';
import { SettingsDialog } from './SettingsDialog';
import { WindDialog } from './WindDialog';

export type Dialog = 'wind' | 'settings' | null;

export function App() {
  const night = useStore((s) => s.settings.night);
  const editing = useStore((s) => s.editing);
  const [dialog, setDialog] = useState<Dialog>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('night', night);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', night ? '#000000' : '#0b2a3d');
  }, [night]);

  return (
    <div class="app">
      <Instruments onWind={() => setDialog('wind')} />
      <main class="chart">
        <MapView />
        {editing && <EditBar />}
      </main>
      <PlanSheet onSettings={() => setDialog('settings')} />
      {dialog === 'wind' && <WindDialog onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
