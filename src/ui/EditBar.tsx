import { setState, useStore } from '../app/store';

export function EditBar() {
  const tool = useStore((s) => s.tool);
  const hasRoute = useStore((s) => s.route.marks.length > 0 && s.route.next < s.route.marks.length);
  const active = hasRoute ? tool : 'destination';
  const hint =
    active === 'tack'
      ? 'Tap the chart where you plan to tack. Drag a point to move it.'
      : hasRoute
        ? 'Tap the chart to add a stop after your destination.'
        : 'Tap the chart where you are going.';

  return (
    <div class="editbar">
      <div class="segmented" role="group" aria-label="What a tap adds">
        <button type="button" aria-pressed={active === 'tack'} disabled={!hasRoute} onClick={() => setState({ tool: 'tack' })}>
          Tack point
        </button>
        <button type="button" aria-pressed={active === 'destination'} onClick={() => setState({ tool: 'destination' })}>
          Destination
        </button>
      </div>
      <p class="editbar-hint">{hint}</p>
    </div>
  );
}
