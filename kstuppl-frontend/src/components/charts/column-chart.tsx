'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';
import { cn } from '@/lib/utils/format';

/** Single-series series colour: a jade step validated for chroma and contrast on the white chart surface. */
export const SERIES_COLOR = '#008574';
const GRID = '#E6ECE8';
const AXIS_TEXT = '#53635B';

export interface Point {
  date: string;
  value: number;
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('en');

function niceMax(max: number) {
  if (max <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s * 4 >= max) ?? 10 * pow;
  return step * 4;
}

function shortDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Rounded data-end, square at the baseline. */
function columnPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Accessible daily column chart. One series, recessive grid, hover/focus tooltip,
 * the peak labelled directly, and a table view so no value depends on hovering.
 */
export function ColumnChart({
  data,
  title,
  format = (v) => full.format(v),
  tickFormat,
  labelFormat = shortDate,
  unit = 'days',
  height = 200,
  scaleTo = 0,
  className,
}: {
  data: Point[];
  title: string;
  format?: (v: number) => string;
  tickFormat?: (v: number) => string;
  labelFormat?: (date: string) => string;
  unit?: string;
  height?: number;
  /** Largest value of a neighbouring chart, so both are drawn to the same scale. */
  scaleTo?: number;
  className?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = useMemo(() => niceMax(Math.max(0, scaleTo, ...data.map((d) => d.value))), [data, scaleTo]);
  const peak = useMemo(() => data.reduce((best, d, i) => (d.value > (data[best]?.value ?? -1) ? i : best), 0), [data]);
  const total = data.reduce((s, d) => s + d.value, 0);
  const tick = tickFormat ?? ((v: number) => (max >= 10_000 ? compact.format(v) : full.format(v)));

  const left = 44;
  const right = 8;
  const top = 18;
  const bottom = 24;
  const plotW = Math.max(0, width - left - right);
  const plotH = height - top - bottom;
  const band = data.length ? plotW / data.length : 0;
  const barW = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => top + plotH - (v / max) * plotH;
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const labelIdx = data.length ? Array.from(new Set([0, Math.floor((data.length - 1) / 2), data.length - 1])) : [];

  const onKey = (e: KeyboardEvent) => {
    if (!data.length) return;
    if (e.key === 'ArrowRight') setActive((i) => Math.min(data.length - 1, (i ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setActive((i) => Math.max(0, (i ?? data.length) - 1));
    else if (e.key === 'Home') setActive(0);
    else if (e.key === 'End') setActive(data.length - 1);
    else return;
    e.preventDefault();
  };

  const current = active !== null ? data[active] : null;
  const tipX = active !== null ? left + band * active + band / 2 : 0;

  return (
    <figure className={cn('m-0', className)}>
      {total === 0 && (
        <p className="flex items-center justify-center border-b border-line text-[14px] text-muted" style={{ height: Math.round(height / 2) }}>
          No activity in this period
        </p>
      )}
      <div ref={wrap} className={cn('relative', total === 0 && 'hidden')} style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={`${title}: ${format(total)} in total over ${data.length} ${unit}. Use the arrow keys to read each value.`}
            tabIndex={0}
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
            onPointerLeave={() => setActive(null)}
            className="block outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-jade"
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} shapeRendering="crispEdges" />
                <text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS_TEXT}>
                  {tick(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const h = Math.max(0, y(0) - y(d.value));
              const x = left + band * i + (band - barW) / 2;
              return (
                <g key={d.date}>
                  {h > 0 && <path d={columnPath(x, y(d.value), barW, h)} fill={SERIES_COLOR} opacity={active === null || active === i ? 1 : 0.55} />}
                  <rect x={left + band * i} y={top} width={band} height={plotH} fill="transparent" onPointerEnter={() => setActive(i)} />
                </g>
              );
            })}
            {data[peak] && data[peak].value > 0 && (
              <text x={left + band * peak + band / 2} y={y(data[peak].value) - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="#17251F">
                {format(data[peak].value)}
              </text>
            )}
            {labelIdx.map((i) => (
              <text key={i} x={left + band * i + band / 2} y={height - 6} textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'} fontSize={11} fill={AXIS_TEXT}>
                {labelFormat(data[i].date)}
              </text>
            ))}
          </svg>
        )}
        {current && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-[2px] border border-line bg-white px-3 py-2 shadow-sm"
            style={{ left: Math.min(Math.max(tipX, 60), width - 60) }}
          >
            <div className="font-heading text-[15px] font-bold text-ink">{format(current.value)}</div>
            <div className="text-[12px] text-muted">{labelFormat(current.date)}</div>
          </div>
        )}
      </div>
      <details className="mt-3 text-[13px]">
        <summary className="cursor-pointer text-muted hover:text-ink">Show as table</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <Table>
            <THead>
              <tr>
                <Th>Date</Th>
                <Th className="text-right">{title}</Th>
              </tr>
            </THead>
            <TBody>
              {data.map((d) => (
                <Tr key={d.date}>
                  <Td>{labelFormat(d.date)}</Td>
                  <Td className="text-right tabular-nums">{format(d.value)}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </div>
      </details>
    </figure>
  );
}
