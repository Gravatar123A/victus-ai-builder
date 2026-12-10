import { useMemo, useRef, useState } from 'react';
import type { Bounds, Vec3 } from '../../api/types';
import { cn } from '../../lib/cn';
import { Input } from '../../components/ui';

interface RegionPickerProps {
  value: Bounds | null;
  onChange(bounds: Bounds): void;
  /** The ground plane size drawn (X/Z), in blocks, centred on the anchor. */
  extent?: number;
  worldMinY?: number;
  worldMaxY?: number;
}

/**
 * A top-down X/Z region picker: drag on the grid to choose a footprint, then set the Y band. The
 * coordinates are world coordinates relative to the server origin, which is what the gateway's
 * `anchor` + `bounds` expect.
 */
export function RegionPicker({ value, onChange, extent = 256, worldMinY = -64, worldMaxY = 320 }: RegionPickerProps): JSX.Element {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragStart, setDragStart] = useState<{ x: number; z: number } | null>(null);
  const [cursor, setCursor] = useState<{ x: number; z: number } | null>(null);
  const half = extent / 2;

  const cell = useMemo(() => {
    if (!value) return null;
    return {
      minX: Math.min(value.min.x, value.max.x),
      maxX: Math.max(value.min.x, value.max.x),
      minZ: Math.min(value.min.z, value.max.z),
      maxZ: Math.max(value.min.z, value.max.z),
    };
  }, [value]);

  function toWorld(evt: React.PointerEvent<SVGSVGElement>): { x: number; z: number } {
    const svg = svgRef.current!;
    const rect = svg.getBoundingClientRect();
    const px = (evt.clientX - rect.left) / rect.width; // 0..1
    const py = (evt.clientY - rect.top) / rect.height;
    const x = Math.round((px - 0.5) * extent);
    const z = Math.round((py - 0.5) * extent);
    return { x: clamp(x, -half, half), z: clamp(z, -half, half) };
  }

  function commit(a: { x: number; z: number }, b: { x: number; z: number }): void {
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minZ = Math.min(a.z, b.z);
    const maxZ = Math.max(a.z, b.z);
    const yMin = value?.min.y ?? worldMinY;
    const yMax = value?.max.y ?? Math.min(worldMaxY, yMin + 24);
    onChange({ min: { x: minX, y: yMin, z: minZ }, max: { x: maxX, y: yMax, z: maxZ } });
  }

  function setY(which: 'min' | 'max', v: number): void {
    if (!value) return;
    const next: Bounds = { min: { ...value.min }, max: { ...value.max } };
    next[which].y = v;
    onChange(next);
  }

  const showRect = cell ?? (dragStart && cursor ? { minX: Math.min(dragStart.x, cursor.x), maxX: Math.max(dragStart.x, cursor.x), minZ: Math.min(dragStart.z, cursor.z), maxZ: Math.max(dragStart.z, cursor.z) } : null);

  return (
    <div className="space-y-3">
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`${-half} ${-half} ${extent} ${extent}`}
          className={cn('aspect-square w-full cursor-crosshair touch-none rounded-2xl border border-line bg-bg-muted/40')}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const p = toWorld(e);
            setDragStart(p);
            setCursor(p);
          }}
          onPointerMove={(e) => {
            if (!dragStart) return;
            setCursor(toWorld(e));
          }}
          onPointerUp={(e) => {
            if (dragStart) commit(dragStart, toWorld(e));
            setDragStart(null);
            setCursor(null);
          }}
        >
          <defs>
            <pattern id="vb-grid-sm" width="16" height="16" patternUnits="userSpaceOnUse">
              <path d="M16 0H0V16" fill="none" stroke="rgb(var(--vb-border) / 0.08)" strokeWidth="1" />
            </pattern>
            <pattern id="vb-grid-lg" width="64" height="64" patternUnits="userSpaceOnUse">
              <path d="M64 0H0V64" fill="none" stroke="rgb(var(--vb-border-strong) / 0.14)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect x={-half} y={-half} width={extent} height={extent} fill="url(#vb-grid-sm)" />
          <rect x={-half} y={-half} width={extent} height={extent} fill="url(#vb-grid-lg)" />
          <line x1={-half} y1={0} x2={half} y2={0} stroke="rgb(var(--vb-accent))" strokeOpacity="0.35" strokeWidth="1.5" />
          <line x1={0} y1={-half} x2={0} y2={half} stroke="rgb(var(--vb-accent))" strokeOpacity="0.35" strokeWidth="1.5" />
          {showRect && (
            <rect
              x={showRect.minX}
              y={showRect.minZ}
              width={showRect.maxX - showRect.minX}
              height={showRect.maxZ - showRect.minZ}
              fill="rgb(var(--vb-accent) / 0.18)"
              stroke="rgb(var(--vb-accent))"
              strokeWidth="1.5"
              strokeDasharray={dragStart ? '4 3' : undefined}
            />
          )}
        </svg>
        <div className="pointer-events-none absolute bottom-2 right-2 rounded-md border border-line bg-bg-base/70 px-2 py-0.5 font-mono text-[10px] text-content-muted">
          {cursor ? `x ${cursor.x}, z ${cursor.z}` : 'drag to select'}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="space-y-1">
          <span className="text-[11px] text-content-muted">min X</span>
          <Input readOnly value={cell?.minX ?? ''} placeholder="—" className="py-1 text-xs" />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] text-content-muted">max X</span>
          <Input readOnly value={cell?.maxX ?? ''} placeholder="—" className="py-1 text-xs" />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] text-content-muted">min Z</span>
          <Input readOnly value={cell?.minZ ?? ''} placeholder="—" className="py-1 text-xs" />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] text-content-muted">max Z</span>
          <Input readOnly value={cell?.maxZ ?? ''} placeholder="—" className="py-1 text-xs" />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="text-[11px] text-content-muted">min Y</span>
          <Input
            type="number"
            value={value?.min.y ?? ''}
            placeholder="—"
            className="py-1 text-xs"
            onChange={(e) => setY('min', Number(e.target.value))}
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] text-content-muted">max Y</span>
          <Input
            type="number"
            value={value?.max.y ?? ''}
            placeholder="—"
            className="py-1 text-xs"
            onChange={(e) => setY('max', Number(e.target.value))}
          />
        </label>
      </div>

      {value && (
        <p className="font-mono text-[11px] text-content-muted">
          {fmt(value.min)} → {fmt(value.max)} · volume {volume(value).toLocaleString()}
        </p>
      )}
    </div>
  );
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
function fmt(v: Vec3): string {
  return `(${v.x}, ${v.y}, ${v.z})`;
}
function volume(b: Bounds): number {
  return (Math.abs(b.max.x - b.min.x) + 1) * (Math.abs(b.max.y - b.min.y) + 1) * (Math.abs(b.max.z - b.min.z) + 1);
}
