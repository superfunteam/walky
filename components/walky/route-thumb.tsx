import { useId, useMemo } from 'react';
import { decodePath } from '@/lib/walky/track';

type Point = [number, number];

/** Projects [lng, lat] paths into a square, preserving the route's shape. */
export function projectRoute(paths: Point[][], size = 100, inset = 14) {
  const all = paths.flat();
  if (!all.length) return [];
  const kx = Math.cos((all[0][1] * Math.PI) / 180);
  const xs = all.map((p) => p[0] * kx),
    ys = all.map((p) => p[1]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1e-9;
  const scale = (size - inset * 2) / span;
  const ox = (size - (maxX - minX) * scale) / 2,
    oy = (size - (maxY - minY) * scale) / 2;
  return paths.map((path) =>
    path.map(
      ([lng, lat]): Point => [
        ox + (lng * kx - minX) * scale,
        size - (oy + (lat - minY) * scale),
      ],
    ),
  );
}

const d = (path: Point[]) =>
  path
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join('');

/** A small, tile-free drawing of a walk: paper, a faint grid, the route. */
export default function RouteThumb({
  preview,
  paths,
  className = '',
  label,
}: {
  preview?: string;
  paths?: Point[][];
  className?: string;
  label?: string;
}) {
  const grid = useId();
  const projected = useMemo(() => {
    try {
      return projectRoute(paths ?? (preview ? [decodePath(preview)] : []));
    } catch {
      return [];
    }
  }, [preview, paths]);
  const first = projected[0]?.[0],
    lastPath = projected[projected.length - 1],
    last = lastPath?.[lastPath.length - 1];
  return (
    <svg
      viewBox="0 0 100 100"
      className={`route-thumb ${className}`}
      role="img"
      aria-label={label ?? 'Route shape'}
    >
      <defs>
        <pattern id={grid} width="10" height="10" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="0.7" fill="#d5dccb" />
        </pattern>
      </defs>
      <rect width="100" height="100" fill="#eef1e6" />
      <rect width="100" height="100" fill={`url(#${grid})`} />
      {projected.map((path, i) => (
        <g key={i}>
          <path
            d={d(path)}
            fill="none"
            stroke="#fff"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={d(path)}
            fill="none"
            stroke="#ff773d"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ))}
      {last && (
        <circle
          cx={last[0]}
          cy={last[1]}
          r="4"
          fill="#fff"
          stroke="#173e32"
          strokeWidth="2.4"
        />
      )}
      {first && (
        <circle
          cx={first[0]}
          cy={first[1]}
          r="3.6"
          fill="#215741"
          stroke="#fff"
          strokeWidth="1.8"
        />
      )}
    </svg>
  );
}
