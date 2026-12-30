import { useEffect, useState } from 'preact/hooks';
import { setState, useStore } from '../app/store';
import { setSystemBars } from '../platform/native';
import { Drawer } from './Drawer';
import { Instruments } from './Instruments';
import { MapView } from './MapView';
import { SettingsDialog } from './SettingsDialog';
import { WeatherPage } from './WeatherPage';
import { WindDialog } from './WindDialog';

export type Dialog = 'wind' | 'settings' | 'weather' | null;

/** The panel colour of each look, for the browser's own toolbar. */
const BAR_COLOUR = { dark: '#161616', light: '#f3f4f6', night: '#000000' } as const;

export function App() {
  const look = useStore((s) => s.settings.look);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [planOpen, setPlanOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.look = look;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOUR[look]);
    setSystemBars(look !== 'light');
  }, [look]);

  // The plan and route editing both want the chart, so only one is up at a time.
  const showPlan = (open: boolean) => {
    if (open) setState({ editing: false });
    setPlanOpen(open);
  };
  const setEditing = (editing: boolean) => {
    if (editing) setPlanOpen(false);
    setState({ editing });
  };

  return (
    <div class="app">
      <MapView onWeather={() => setDialog('weather')} />
      <Instruments onWind={() => setDialog('wind')} onPlan={() => showPlan(!planOpen)} />
      <Drawer open={planOpen} onOpen={showPlan} onEditing={setEditing} onSettings={() => setDialog('settings')} />
      {dialog === 'wind' && <WindDialog onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
      {dialog === 'weather' && <WeatherPage onClose={() => setDialog(null)} />}
    </div>
  );
}
