import { render } from 'preact';
import '@fontsource-variable/archivo/wdth.css';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import { init } from './app/actions';
import { App } from './ui/App';

init();
render(<App />, document.getElementById('app')!);
