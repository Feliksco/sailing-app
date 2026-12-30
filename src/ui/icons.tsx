// The app's own icons: a rounded outline, with one solid part for the thing
// the button is about. They take the colour of the text around them.

import type { ComponentChildren } from 'preact';

function Icon({ children }: { children: ComponentChildren }) {
  return (
    <svg class="icon" viewBox="0 0 28 28" aria-hidden="true">
      {children}
    </svg>
  );
}

/** The boat from above, as it is drawn on the chart, with its position fix. */
export function TrackIcon() {
  return (
    <Icon>
      <path d="M14 3.5 C19.2 9.5 20 16.5 18.6 24.5 L9.4 24.5 C8 16.5 8.8 9.5 14 3.5 Z" />
      <circle class="icon-solid" cx="14" cy="16.5" r="2.7" />
    </Icon>
  );
}

/** A route that tacks its way from here to a ringed destination. */
export function RouteIcon() {
  return (
    <Icon>
      <path d="M6.5 21.5 L17 17 L10 11 L18.5 7.6" />
      <circle class="icon-solid" cx="5.2" cy="22.2" r="2.7" />
      <circle cx="21.8" cy="6.2" r="3.2" />
    </Icon>
  );
}

/** The passage plan: one line per leg. */
export function PlanIcon() {
  return (
    <Icon>
      <path d="M11.5 7 H24 M11.5 14 H24 M11.5 21 H24" />
      <circle class="icon-solid" cx="5.2" cy="7" r="2.3" />
      <circle class="icon-solid" cx="5.2" cy="14" r="2.3" />
      <circle class="icon-solid" cx="5.2" cy="21" r="2.3" />
    </Icon>
  );
}

/** Two sliders. */
export function SettingsIcon() {
  return (
    <Icon>
      <path d="M4 9 H12.4 M23.4 9 H24 M4 19 H4.6 M15.6 19 H24" />
      <circle class="icon-solid" cx="18" cy="9" r="3.3" />
      <circle class="icon-solid" cx="10" cy="19" r="3.3" />
    </Icon>
  );
}

export function CloseIcon() {
  return (
    <Icon>
      <path d="M8 8 L20 20 M20 8 L8 20" />
    </Icon>
  );
}

/** A button that closes the sheet or page it sits in. */
export function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" class="icon-button" aria-label="Close" onClick={onClose}>
      <CloseIcon />
    </button>
  );
}
