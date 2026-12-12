import { render } from 'preact';
import '@fontsource/b612/400.css';
import '@fontsource/b612/700.css';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import { init } from './app/actions';
import { App } from './ui/App';

init();
render(<App />, document.getElementById('app')!);
