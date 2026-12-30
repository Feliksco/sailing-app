/**
 * A slide switch: a pill with one option picked out by a thumb that slides to
 * it. For choices between two or three things, in place of a drop-down.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const index = options.findIndex((o) => o.value === value);
  return (
    <div class="segmented" role="group" aria-label={label} style={{ '--n': options.length, '--i': Math.max(index, 0) } as never}>
      {index >= 0 && <span class="segmented-thumb" />}
      {options.map((o) => (
        <button type="button" key={o.value} aria-pressed={o.value === value} disabled={o.disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
