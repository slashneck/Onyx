import { useCallback, useEffect, useRef, useState } from 'react';

interface SliderProps {
  value: number;
  max: number;
  onChange(value: number): void;
  /** Called continuously while dragging; falls back to onChange. */
  onScrub?(value: number): void;
  className?: string;
  ariaLabel: string;
  disabled?: boolean;
}

/**
 * Pointer-driven horizontal slider. Dragging is tracked on the window so the
 * cursor can leave the track without losing the gesture.
 */
export function Slider({ value, max, onChange, onScrub, className, ariaLabel, disabled }: SliderProps): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);

  const valueAt = useCallback(
    (clientX: number) => {
      const el = ref.current;
      if (!el || max <= 0) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return ratio * max;
    },
    [max],
  );

  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const v = valueAt(e.clientX);
      setPreview(v);
      onScrub?.(v);
    };
    const up = (e: PointerEvent) => {
      const v = valueAt(e.clientX);
      setDragging(false);
      setPreview(null);
      onChange(v);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [dragging, valueAt, onChange, onScrub]);

  const shown = preview ?? value;
  const pct = max > 0 ? Math.min(100, Math.max(0, (shown / max) * 100)) : 0;

  return (
    <div
      ref={ref}
      className={`slider${dragging ? ' is-dragging' : ''}${disabled ? ' is-disabled' : ''} ${className ?? ''}`}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={shown}
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        const v = valueAt(e.clientX);
        setPreview(v);
        setDragging(true);
        onScrub?.(v);
      }}
    >
      <div className="slider-track">
        <div className="slider-fill" style={{ width: `${pct}%` }} />
        <div className="slider-knob" style={{ left: `${pct}%` }} />
      </div>
    </div>
  );
}
