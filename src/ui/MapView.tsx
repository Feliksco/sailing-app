import L from 'leaflet';
import { useEffect, useRef } from 'preact/hooks';
import { addDestination, addTackPoint, currentWind, headFor, moveMark, polar, removeMark } from '../app/actions';
import { getState, setState, subscribe, useStore, type AppState, type BaseLayer } from '../app/store';
import { bestUpwind } from '../core/polar';
import { markName } from '../core/route';

const BASES: Record<BaseLayer, () => L.TileLayer> = {
  chart: () =>
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap contributors',
    }),
  depth: () =>
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}', {
      maxNativeZoom: 13,
      maxZoom: 19,
      attribution: 'Esri, GEBCO, NOAA, Garmin',
    }),
  satellite: () =>
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxNativeZoom: 17,
      maxZoom: 19,
      attribution: 'Esri, Maxar, Earthstar Geographics',
    }),
};

const SEAMARKS = () =>
  L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', {
    maxNativeZoom: 18,
    maxZoom: 19,
    attribution: 'Sea marks © OpenSeaMap',
  });

// South-east Australia and New Zealand, until there is a position to show.
const HOME: L.LatLngExpression = [-37.5, 160];
const HOME_ZOOM = 4;

const BOAT_HTML = `
  <div class="boat">
    <svg class="boat-nogo" viewBox="-100 -100 200 200" aria-hidden="true"><path d="" /></svg>
    <svg class="boat-hull" viewBox="-20 -20 40 40" aria-hidden="true">
      <path d="M0 -17 C7 -6 8 6 6 15 L-6 15 C-8 6 -7 -6 0 -17 Z" />
    </svg>
  </div>`;

function button(label: string, onClick: () => void, className = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.className = className;
  b.addEventListener('click', onClick);
  return b;
}

function createChart(el: HTMLElement): () => void {
  const start = getState();
  const map = L.map(el, { zoomControl: false, attributionControl: true });
  map.attributionControl.setPrefix(false);
  if (start.mapCenter) map.setView([start.mapCenter.lat, start.mapCenter.lon], 12);
  else map.setView(HOME, HOME_ZOOM);

  let base: L.TileLayer | null = null;
  let baseKind: BaseLayer | null = null;
  let seamarks: L.TileLayer | null = null;

  const trackLine = L.polyline([], { className: 'track-line', interactive: false }).addTo(map);
  const routeLines = L.layerGroup().addTo(map);
  const boat = L.marker(HOME, {
    icon: L.divIcon({ className: 'boat-icon', html: BOAT_HTML, iconSize: [0, 0] }),
    interactive: false,
    keyboard: false,
    zIndexOffset: 1000,
  });
  const markers = new Map<string, L.Marker>();
  let dragging = false;
  let lastTrack: unknown = null;
  let lastDrawn: unknown[] = [];
  let hadFix = false;

  function markPopup(id: string): HTMLElement {
    const s = getState();
    const index = s.route.marks.findIndex((m) => m.id === id);
    const box = document.createElement('div');
    box.className = 'mark-popup';
    const title = document.createElement('strong');
    title.textContent = markName(s.route, index);
    box.append(title);
    if (index !== s.route.next) {
      box.append(
        button('Head for this next', () => {
          headFor(id);
          map.closePopup();
        }),
      );
    }
    box.append(
      button(
        'Remove',
        () => {
          removeMark(id);
          map.closePopup();
        },
        'danger',
      ),
    );
    return box;
  }

  function syncMarkers(s: AppState): void {
    const seen = new Set<string>();
    s.route.marks.forEach((m, i) => {
      seen.add(m.id);
      const isLast = i === s.route.marks.length - 1;
      const state = i < s.route.next ? 'passed' : i === s.route.next ? 'next' : 'ahead';
      const name = markName(s.route, i);
      const label = isLast ? '' : m.kind === 'tack' ? (name.match(/\d+$/)?.[0] ?? 'T') : 'M';
      const className = `mark-pin mark-${isLast ? 'destination' : m.kind} mark-${state}`;
      let marker = markers.get(m.id);
      if (!marker) {
        marker = L.marker([m.lat, m.lon], {
          icon: L.divIcon({ className: 'mark-icon', html: `<span class="${className}">${label}</span>`, iconSize: [44, 44], iconAnchor: [22, 22] }),
          draggable: s.editing,
          title: name,
          alt: name,
        });
        marker.on('dragstart', () => {
          dragging = true;
        });
        marker.on('dragend', () => {
          dragging = false;
          const p = marker!.getLatLng();
          moveMark(m.id, { lat: p.lat, lon: p.lng });
        });
        marker.bindPopup(() => markPopup(m.id), { closeButton: false, offset: [0, -14] });
        marker.addTo(map);
        markers.set(m.id, marker);
      } else if (!dragging) {
        marker.setLatLng([m.lat, m.lon]);
      }
      const pin = marker.getElement()?.querySelector('.mark-pin');
      if (pin) {
        pin.className = className;
        pin.textContent = label;
      }
      if (marker.dragging) {
        if (s.editing) marker.dragging.enable();
        else marker.dragging.disable();
      }
    });
    for (const [id, marker] of markers) {
      if (!seen.has(id)) {
        marker.remove();
        markers.delete(id);
      }
    }
  }

  function syncRoute(s: AppState): void {
    routeLines.clearLayers();
    const { marks, next } = s.route;
    // Legs already sailed.
    for (let i = 1; i < Math.min(next, marks.length); i++) {
      L.polyline([[marks[i - 1].lat, marks[i - 1].lon], [marks[i].lat, marks[i].lon]], { className: 'leg-line leg-passed', interactive: false }).addTo(routeLines);
    }
    const offset = s.planFromBoat ? 0 : 1;
    for (let i = next; i < marks.length; i++) {
      const from = i > next ? marks[i - 1] : (s.fix ?? null);
      if (!from) continue;
      const leg = s.plan.legs[i - next - offset];
      const kind = leg?.mode === 'beat' || leg?.mode === 'run' ? 'leg-zigzag' : '';
      const tack = leg?.tack ? `leg-${leg.tack}` : 'leg-unknown';
      L.polyline([[from.lat, from.lon], [marks[i].lat, marks[i].lon]], { className: `leg-line ${tack} ${kind} ${i === next ? 'leg-current' : ''}`, interactive: false }).addTo(routeLines);
    }
  }

  function syncBoat(s: AppState): void {
    if (!s.fix) {
      boat.remove();
      hadFix = false;
      return;
    }
    boat.setLatLng([s.fix.lat, s.fix.lon]);
    if (!map.hasLayer(boat)) boat.addTo(map);
    const root = boat.getElement();
    if (root) {
      const hull = root.querySelector<SVGElement>('.boat-hull');
      if (hull && s.fix.cogDeg != null) hull.style.transform = `rotate(${s.fix.cogDeg}deg)`;
      const nogo = root.querySelector<SVGElement>('.boat-nogo');
      const wind = currentWind(s.fix, s.now);
      if (nogo) {
        if (wind && wind.speedKn >= 1) {
          // Shade the sector the boat cannot sail into.
          const half = (bestUpwind(polar(), wind.speedKn).twa * Math.PI) / 180;
          const x = 95 * Math.sin(half);
          const y = -95 * Math.cos(half);
          nogo.querySelector('path')?.setAttribute('d', `M0 0 L${-x} ${y} A95 95 0 0 1 ${x} ${y} Z`);
          nogo.style.transform = `rotate(${wind.dirDeg}deg)`;
          nogo.style.display = '';
        } else {
          nogo.style.display = 'none';
        }
      }
    }
    if (s.follow) {
      if (!hadFix) map.setView([s.fix.lat, s.fix.lon], Math.max(map.getZoom(), 13), { animate: false });
      else map.panTo([s.fix.lat, s.fix.lon], { animate: true, duration: 0.5 });
    }
    hadFix = true;
  }

  function sync(): void {
    const s = getState();
    if (baseKind !== s.settings.baseLayer) {
      base?.remove();
      base = BASES[s.settings.baseLayer]().addTo(map);
      base.bringToBack();
      baseKind = s.settings.baseLayer;
    }
    if (s.settings.seamarks && !seamarks) seamarks = SEAMARKS().addTo(map);
    if (!s.settings.seamarks && seamarks) {
      seamarks.remove();
      seamarks = null;
    }
    if (lastTrack !== s.track) {
      trackLine.setLatLngs(s.track.map((p) => [p[0], p[1]] as L.LatLngTuple));
      lastTrack = s.track;
    }
    // Instrument readings arrive every second and change nothing on the chart.
    const drawn = [s.route, s.plan, s.fix, s.planFromBoat, s.editing, s.follow, s.now, s.manualWind, s.settings];
    if (lastDrawn.length === drawn.length && drawn.every((v, i) => v === lastDrawn[i])) return;
    lastDrawn = drawn;
    syncMarkers(s);
    syncRoute(s);
    syncBoat(s);
    el.classList.toggle('map-editing', s.editing);
  }

  function addAt(latlng: L.LatLng): void {
    const s = getState();
    const p = { lat: latlng.lat, lon: latlng.lng };
    const hasRoute = s.route.marks.length > 0 && s.route.next < s.route.marks.length;
    if (hasRoute && s.tool === 'tack') addTackPoint(p);
    else addDestination(p);
  }

  map.on('click', (e) => {
    if (getState().editing) addAt(e.latlng);
  });

  // Long-press: a quick way to add a point without switching to editing.
  map.on('contextmenu', (e) => {
    const s = getState();
    if (s.editing) return;
    const p = { lat: e.latlng.lat, lon: e.latlng.lng };
    const hasRoute = s.route.marks.length > 0 && s.route.next < s.route.marks.length;
    const box = document.createElement('div');
    box.className = 'mark-popup';
    if (hasRoute) {
      box.append(
        button('Add a tack point here', () => {
          addTackPoint(p);
          map.closePopup();
        }),
      );
    }
    box.append(
      button(hasRoute ? 'Add a stop here after the destination' : 'Go here', () => {
        addDestination(p);
        map.closePopup();
      }),
    );
    L.popup({ closeButton: false }).setLatLng(e.latlng).setContent(box).openOn(map);
  });

  map.on('dragstart', () => {
    if (getState().follow) setState({ follow: false });
  });
  map.on('moveend', () => {
    const c = map.getCenter();
    // Read by the wind forecast and the demo when there is no GPS fix.
    getState().mapCenter = { lat: c.lat, lon: c.lng };
  });

  const unsubscribe = subscribe(sync);
  sync();
  const resize = new ResizeObserver(() => map.invalidateSize());
  resize.observe(el);

  return () => {
    unsubscribe();
    resize.disconnect();
    map.remove();
  };
}

export function MapView({ onWeather }: { onWeather: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const follow = useStore((s) => s.follow);
  const hasFix = useStore((s) => s.fix != null);
  const layer = useStore((s) => s.settings.baseLayer);

  useEffect(() => createChart(ref.current!), []);

  const nextLayer: Record<BaseLayer, BaseLayer> = { chart: 'depth', depth: 'satellite', satellite: 'chart' };
  const layerName: Record<BaseLayer, string> = { chart: 'Map', depth: 'Depth', satellite: 'Satellite' };

  return (
    <>
      <div ref={ref} class="map" />
      <div class="map-buttons">
        <div class="map-button-row">
          <button type="button" onClick={onWeather} aria-label="Weather: the yacht club's station and harbour camera">
            <span class="label">Club</span>
            Weather
          </button>
          <button type="button" onClick={() => setState({ settings: { ...getState().settings, baseLayer: nextLayer[layer] } })} aria-label={`Chart background: ${layerName[layer]}. Tap to change.`}>
            <span class="label">Chart</span>
            {layerName[layer]}
          </button>
        </div>
        {hasFix && !follow && (
          <button type="button" onClick={() => setState({ follow: true })}>
            Centre on boat
          </button>
        )}
      </div>
    </>
  );
}
