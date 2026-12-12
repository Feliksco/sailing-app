// How numbers and times are written on screen.

export function clockTime(t: number, reference: number): string {
  const d = new Date(t);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const ref = new Date(reference);
  const sameDay = d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth() && d.getDate() === ref.getDate();
  return sameDay ? hm : `${hm} ${d.toLocaleDateString(undefined, { weekday: 'short' })}`;
}

export function duration(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h < 24) return m === 0 ? `${h} h` : `${h} h ${m} min`;
  const days = Math.floor(h / 24);
  return `${days} d ${h % 24} h`;
}

export function degrees(deg: number): string {
  return `${String(Math.round(((deg % 360) + 360) % 360) % 360).padStart(3, '0')}°`;
}

export function nm(distance: number): string {
  return distance < 10 ? distance.toFixed(2) : distance < 100 ? distance.toFixed(1) : distance.toFixed(0);
}

export function knots(speed: number): string {
  return speed.toFixed(1);
}

export function ago(ms: number): string {
  const mins = Math.round(ms / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return `${Math.round(mins / 60)} h ago`;
}
