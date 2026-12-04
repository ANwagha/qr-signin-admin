"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flagsFor, hoursWorked, type State } from "@/lib/store";
import { formatTime } from "@/lib/time";

// Dashboard trends, drawn as plain SVG (no chart library).
// Colours: --series (clock-ins, hours) and --series-flag (flagged), checked with the dataviz
// palette validator on the light and dark surfaces. Text always uses the text colours.

const RANGES = [7, 14, 30] as const;
type Range = (typeof RANGES)[number];

const H = 190; // plot height in px
const PAD = { top: 10, right: 12, bottom: 26, left: 34 };

type Day = { start: number; end: number; cleared: number; flagged: number; hours: number };

export default function DashboardCharts({ s, now, siteId }: { s: State; now: number; siteId: string }) {
  const [range, setRange] = useState<Range>(14);
  const rows = s.checkIns.filter((c) => siteId === "all" || c.siteId === siteId);

  // Local calendar days, oldest first, ending today.
  const today = new Date(now);
  const days: Day[] = [];
  for (let i = range - 1; i >= 0; i--) {
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i).getTime();
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i + 1).getTime();
    days.push({ start, end, cleared: 0, flagged: 0, hours: 0 });
  }
  const from = days[0].start;
  const inRange = rows.filter((c) => new Date(c.inAt).getTime() >= from);
  for (const c of inRange) {
    const t = new Date(c.inAt).getTime();
    const d = days.find((x) => t >= x.start && t < x.end);
    if (!d) continue;
    if (flagsFor(c).length) d.flagged++;
    else d.cleared++;
    if (!c.visitor) d.hours += hoursWorked(c, now);
  }
  const total = inRange.length;
  const totalHours = days.reduce((h, d) => h + d.hours, 0);
  const totalFlagged = days.reduce((n, d) => n + d.flagged, 0);

  // Hours by company (the worker's employer), for the same range.
  const byCompany = new Map<string, number>();
  for (const c of inRange) {
    if (c.visitor) continue;
    const name = s.people.find((p) => p.id === c.personId)?.employer || "Unknown";
    byCompany.set(name, (byCompany.get(name) ?? 0) + hoursWorked(c, now));
  }
  let companies = [...byCompany].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  if (companies.length > 6) {
    const rest = companies.slice(5).reduce((h, x) => h + x.value, 0);
    companies = [...companies.slice(0, 5), { label: "Other", value: rest }];
  }

  // Headcount through today, every 5 minutes from 6 am (or the first clock-in, if earlier) to now.
  const dayStart = days[days.length - 1].start;
  const todays = rows.filter((c) => new Date(c.inAt).getTime() < now && (!c.outAt || new Date(c.outAt).getTime() > dayStart));
  const firstIn = Math.min(dayStart + 6 * 3_600_000, ...todays.map((c) => Math.max(dayStart, new Date(c.inAt).getTime())));
  const startAt = Math.floor(firstIn / 3_600_000) * 3_600_000;
  const headcount: { t: number; n: number }[] = [];
  if (now > startAt) {
    for (let t = startAt; ; t = Math.min(now, t + 5 * 60_000)) {
      const n = todays.filter((c) => new Date(c.inAt).getTime() <= t && (!c.outAt || new Date(c.outAt).getTime() > t)).length;
      headcount.push({ t, n });
      if (t >= now) break;
    }
  }
  const peak = headcount.reduce((m, p) => Math.max(m, p.n), 0);

  const dayLabel = (d: Day, i: number) => (i === days.length - 1 ? "Today" : new Date(d.start).toLocaleDateString([], range === 7 ? { weekday: "short" } : { month: "short", day: "numeric" }));
  const dayLong = (d: Day) => new Date(d.start).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  const hrs = (h: number) => `${Math.round(h * 10) / 10} h`;

  return (
    <section className="no-print space-y-4" aria-labelledby="trends-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="trends-title" className="font-display text-xl font-semibold">
          Trends
        </h2>
        <div role="group" aria-label="Date range" className="flex rounded-full border border-line bg-raised p-1">
          {RANGES.map((r) => (
            <button
              key={r}
              aria-pressed={range === r}
              onClick={() => setRange(r)}
              className={`min-h-9 rounded-full px-4 text-sm font-medium ${range === r ? "bg-fg text-bg" : "text-fg/85 hover:bg-line/60"}`}
            >
              {r} days
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Clock-ins per day"
          summary={`${total} in the last ${range} days${totalFlagged ? `, ${totalFlagged} flagged` : ""}`}
          legend={[
            { label: "Cleared", color: "var(--series)" },
            { label: "Flagged", color: "var(--series-flag)" },
          ]}
          empty={total === 0 ? "No clock-ins in this range yet." : null}
          table={{
            head: ["Day", "Cleared", "Flagged", "Total"],
            rows: days.map((d) => [dayLong(d), d.cleared, d.flagged, d.cleared + d.flagged]),
          }}
        >
          <StackedBars
            labels={days.map(dayLabel)}
            series={[
              { label: "Cleared", color: "var(--series)", values: days.map((d) => d.cleared) },
              { label: "Flagged", color: "var(--series-flag)", values: days.map((d) => d.flagged) },
            ]}
            tip={(i) => (
              <>
                <p className="font-semibold">{dayLong(days[i])}</p>
                <p>{days[i].cleared + days[i].flagged} clock-ins</p>
                {days[i].flagged > 0 && <p>{days[i].flagged} flagged</p>}
              </>
            )}
          />
        </ChartCard>

        <ChartCard
          title="Hours worked per day"
          summary={`${hrs(totalHours)} in the last ${range} days (visitors not counted)`}
          empty={totalHours === 0 ? "No hours in this range yet." : null}
          table={{ head: ["Day", "Hours"], rows: days.map((d) => [dayLong(d), hrs(d.hours)]) }}
        >
          <AreaLine
            xs={days.map((_, i) => i)}
            ys={days.map((d) => d.hours)}
            xLabel={(i) => dayLabel(days[i], i)}
            unit=" h"
            tip={(i) => (
              <>
                <p className="font-semibold">{dayLong(days[i])}</p>
                <p>{hrs(days[i].hours)} worked</p>
              </>
            )}
          />
        </ChartCard>

        <ChartCard
          title="On site today"
          summary={headcount.length ? `Peak of ${peak} ${peak === 1 ? "person" : "people"} at once` : "The day hasn't started yet."}
          empty={peak === 0 ? "Nobody has clocked in today yet." : null}
          table={{
            head: ["Time", "On site"],
            rows: headcount.filter((p) => new Date(p.t).getMinutes() % 30 === 0 || p.t === now).map((p) => [formatTime(p.t), p.n]),
          }}
        >
          <AreaLine
            xs={headcount.map((p) => p.t)}
            ys={headcount.map((p) => p.n)}
            step
            hourTicks
            xLabel={(t) => new Date(t).toLocaleTimeString([], { hour: "numeric" })}
            tip={(i) => (
              <>
                <p className="font-semibold">{formatTime(headcount[i].t)}</p>
                <p>
                  {headcount[i].n} on site
                </p>
              </>
            )}
          />
        </ChartCard>

        <ChartCard
          title="Hours by company"
          summary={`Your team and subcontractors, last ${range} days`}
          empty={companies.length === 0 ? "No hours in this range yet." : null}
          table={{ head: ["Company", "Hours"], rows: companies.map((c) => [c.label, hrs(c.value)]) }}
        >
          <HBars items={companies} format={hrs} />
        </ChartCard>
      </div>
    </section>
  );
}

// ---------- Frame ----------

function ChartCard({
  title,
  summary,
  legend,
  empty,
  table,
  children,
}: {
  title: string;
  summary: string;
  legend?: { label: string; color: string }[];
  empty: string | null;
  table: { head: string[]; rows: (string | number)[][] };
  children: ReactNode;
}) {
  return (
    <div className="rounded-3xl border border-line bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h3 className="font-display text-lg font-semibold">{title}</h3>
          <p className="text-sm text-muted">{summary}</p>
        </div>
        {legend && !empty && (
          <ul className="flex gap-4 text-xs text-muted" aria-label="Legend">
            {legend.map((l) => (
              <li key={l.label} className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-sm" style={{ background: l.color }} />
                {l.label}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mt-4">{empty ? <p className="grid h-[190px] place-items-center text-sm text-muted">{empty}</p> : children}</div>
      {!empty && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-fg">Show as table</summary>
          <div className="mt-2 max-h-64 overflow-auto">
            <table className="w-full text-left">
              <thead className="text-xs text-muted">
                <tr className="border-b border-line">
                  {table.head.map((h, i) => (
                    <th key={h} className={`py-2 pr-3 font-medium ${i ? "text-right" : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {table.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td key={j} className={`py-1.5 pr-3 tabular-nums ${j ? "text-right" : ""}`}>
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A rounded step (1, 2, 5 × 10ⁿ) so the y axis has 3–5 tidy ticks. */
function yScale(max: number) {
  const raw = Math.max(max, 1) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((x) => x >= raw) ?? raw);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return { top, ticks };
}

/** Moves the highlighted point with the arrow keys; Escape clears it. */
function useActive(count: number) {
  const [active, setActive] = useState<number | null>(null);
  const keys = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const d = e.key === "ArrowRight" ? 1 : -1;
      setActive((a) => Math.min(count - 1, Math.max(0, (a ?? count - 1) + (a === null ? 0 : d))));
    } else if (e.key === "Home") setActive(0);
    else if (e.key === "End") setActive(count - 1);
    else if (e.key === "Escape") setActive(null);
  };
  return {
    active,
    setActive,
    focusProps: {
      tabIndex: 0,
      onKeyDown: keys,
      onFocus: () => setActive((a) => a ?? count - 1),
      onBlur: () => setActive(null),
      onMouseLeave: () => setActive(null),
    },
  };
}

function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, 70), width - 70);
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 min-w-28 -translate-x-1/2 -translate-y-full rounded-xl border border-line bg-raised px-3 py-2 text-xs text-fg shadow-lg"
      style={{ left, top: Math.max(y - 8, 0) }}
    >
      {children}
    </div>
  );
}

function YAxis({ ticks, y, width }: { ticks: number[]; y: (v: number) => number; width: number }) {
  return (
    <g aria-hidden>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} shapeRendering="crispEdges" />
          <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
            {t}
          </text>
        </g>
      ))}
    </g>
  );
}

/** Which x labels fit: every nth, always keeping the last one. */
function labelEvery(count: number, plotWidth: number, labelWidth = 46) {
  return Math.max(1, Math.ceil((count * labelWidth) / Math.max(plotWidth, 1)));
}

// ---------- Charts ----------

/** Vertical bars stacked bottom-up, 2 px surface gap between segments, rounded data end. */
function StackedBars({
  labels,
  series,
  tip,
}: {
  labels: string[];
  series: { label: string; color: string; values: number[] }[];
  tip: (i: number) => ReactNode;
}) {
  const [ref, width] = useWidth();
  const n = labels.length;
  const { active, setActive, focusProps } = useActive(n);
  const totals = labels.map((_, i) => series.reduce((t, s) => t + s.values[i], 0));
  const { top, ticks } = yScale(Math.max(...totals));
  const plotW = width - PAD.left - PAD.right;
  const band = plotW / n;
  const barW = Math.min(24, band * 0.62);
  const y = (v: number) => PAD.top + (H - PAD.top - PAD.bottom) * (1 - v / top);
  const every = labelEvery(n, plotW);

  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <>
          <svg
            width={width}
            height={H}
            role="group"
            aria-label="Bar chart. Use the arrow keys to read each day."
            className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-fg"
            {...focusProps}
          >
            <YAxis ticks={ticks} y={y} width={width} />
            {labels.map((label, i) => {
              const cx = PAD.left + band * i + band / 2;
              let base = 0;
              const segs = series
                .map((s) => ({ s, v: s.values[i] }))
                .filter((x) => x.v > 0)
                .map((x, k, all) => {
                  const y0 = y(base);
                  base += x.v;
                  const y1 = y(base);
                  const gap = k > 0 ? 2 : 0; // surface gap below upper segments
                  return { color: x.s.color, top: y1, bottom: y0 - gap, last: k === all.length - 1 };
                });
              return (
                <g key={i} opacity={active === null || active === i ? 1 : 0.45}>
                  {segs.map((g, k) => (
                    <path key={k} d={bar(cx - barW / 2, g.top, barW, g.bottom - g.top, g.last ? 4 : 0)} fill={g.color} />
                  ))}
                  {(i % every === (n - 1) % every) && (
                    <text x={cx} y={H - 8} textAnchor="middle" className="fill-muted text-[11px]">
                      {label}
                    </text>
                  )}
                  {/* Hit target: the whole column, bigger than the bar. */}
                  <rect
                    x={PAD.left + band * i}
                    y={PAD.top}
                    width={band}
                    height={H - PAD.top - PAD.bottom}
                    fill="transparent"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => setActive(i)}
                  />
                </g>
              );
            })}
            <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--muted)" strokeWidth={1} shapeRendering="crispEdges" />
          </svg>
          {active !== null && (
            <Tip x={PAD.left + band * active + band / 2} y={y(totals[active])} width={width}>
              {tip(active)}
            </Tip>
          )}
        </>
      )}
    </div>
  );
}

/** Bar with only its top corners rounded (square at the baseline). */
function bar(x: number, y: number, w: number, h: number, r: number) {
  if (h <= 0) return "";
  r = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h}Z`;
}

/** A 2 px line with a light area fill, a crosshair and a dot on the highlighted point. */
function AreaLine({
  xs,
  ys,
  xLabel,
  tip,
  unit = "",
  step = false,
  hourTicks = false,
}: {
  xs: number[];
  ys: number[];
  xLabel: (x: number) => string;
  tip: (i: number) => ReactNode;
  unit?: string;
  step?: boolean;
  hourTicks?: boolean;
}) {
  const [ref, width] = useWidth();
  const n = xs.length;
  const { active, setActive, focusProps } = useActive(n);
  const { top, ticks } = yScale(Math.max(...ys));
  const plotW = width - PAD.left - PAD.right;
  const x0 = xs[0];
  const span = Math.max(xs[n - 1] - x0, 1);
  // Daily data sits in the middle of each day's slot so it lines up with the bar chart.
  const slots = !hourTicks;
  const x = (v: number) => (slots ? PAD.left + (plotW / n) * (v - x0 + 0.5) : PAD.left + (plotW * (v - x0)) / span);
  const y = (v: number) => PAD.top + (H - PAD.top - PAD.bottom) * (1 - v / top);

  let line = "";
  xs.forEach((v, i) => {
    if (i === 0) line = `M${x(v)},${y(ys[i])}`;
    else if (step) line += `H${x(v)}V${y(ys[i])}`;
    else line += `L${x(v)},${y(ys[i])}`;
  });
  const area = `${line}V${y(0)}H${x(x0)}Z`;

  // X ticks: on the hour for the day chart, otherwise every nth day.
  let tickIdx: number[] = [];
  if (hourTicks) {
    const hours: number[] = [];
    for (let t = Math.ceil(x0 / 3_600_000) * 3_600_000; t <= xs[n - 1]; t += 3_600_000) hours.push(t);
    const every = labelEvery(hours.length, plotW, 40);
    tickIdx = hours.filter((_, i) => i % every === 0).map((t) => t);
  } else {
    const every = labelEvery(n, plotW);
    tickIdx = xs.filter((_, i) => i % every === (n - 1) % every);
  }

  const nearest = (px: number) => {
    let best = 0;
    xs.forEach((v, i) => {
      if (Math.abs(x(v) - px) < Math.abs(x(xs[best]) - px)) best = i;
    });
    return best;
  };

  return (
    <div ref={ref} className="relative">
      {width > 0 && n > 0 && (
        <>
          <svg
            width={width}
            height={H}
            role="group"
            aria-label="Line chart. Use the arrow keys to read each point."
            className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-fg"
            onMouseMove={(e) => setActive(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left))}
            {...focusProps}
          >
            <YAxis ticks={ticks} y={y} width={width} />
            <path d={area} fill="var(--series)" opacity={0.1} />
            <path d={line} fill="none" stroke="var(--series)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {tickIdx.map((v) => (
              <text key={v} x={x(v)} y={H - 8} textAnchor="middle" className="fill-muted text-[11px]">
                {xLabel(v)}
              </text>
            ))}
            <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--muted)" strokeWidth={1} shapeRendering="crispEdges" />
            {active !== null && (
              <g aria-hidden>
                <line x1={x(xs[active])} x2={x(xs[active])} y1={PAD.top} y2={y(0)} stroke="var(--muted)" strokeWidth={1} strokeDasharray="3 3" />
                <circle cx={x(xs[active])} cy={y(ys[active])} r={5} fill="var(--series)" stroke="var(--surface)" strokeWidth={2} />
              </g>
            )}
            <title>{`Highest: ${Math.round(Math.max(...ys) * 10) / 10}${unit}`}</title>
          </svg>
          {active !== null && (
            <Tip x={x(xs[active])} y={y(ys[active])} width={width}>
              {tip(active)}
            </Tip>
          )}
        </>
      )}
    </div>
  );
}

/** Horizontal bars, largest first, with the value written at the end of each bar. */
function HBars({ items, format }: { items: { label: string; value: number }[]; format: (v: number) => string }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...items.map((i) => i.value), 0.01);
  // On narrow screens the company name sits above its bar instead of beside it.
  const compact = width < 480;
  const labelW = compact ? 0 : 150;
  const valueW = 56;
  const row = compact ? 46 : 36;
  const barH = compact ? 18 : 24;
  const plotW = Math.max(width - labelW - valueW, 10);
  const h = row * items.length;

  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={h} role="list" aria-label="Hours by company" className="block">
          {items.map((it, i) => {
            const w = Math.max(2, (plotW * it.value) / max);
            const cy = compact ? row * i + 14 + 6 + barH / 2 : row * i + row / 2;
            return (
              <g
                key={it.label}
                role="listitem"
                aria-label={`${it.label}: ${format(it.value)}`}
                tabIndex={0}
                className="outline-none focus-visible:[&>rect:first-of-type]:stroke-fg"
                opacity={active === null || active === i ? 1 : 0.45}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                <rect x={0} y={row * i} width={width} height={row} fill="transparent" strokeWidth={1} rx={6} />
                {compact ? (
                  <text x={0} y={row * i + 12} className="fill-fg text-[12px]">
                    {it.label}
                  </text>
                ) : (
                  <text x={labelW - 10} y={cy} dy="0.32em" textAnchor="end" className="fill-fg text-[12px]">
                    {it.label.length > 22 ? `${it.label.slice(0, 21)}…` : it.label}
                  </text>
                )}
                <path d={hbar(labelW, cy - barH / 2, w, barH, 4)} fill="var(--series)" />
                <text x={labelW + w + 8} y={cy} dy="0.32em" className="fill-muted text-[12px] tabular-nums">
                  {format(it.value)}
                </text>
              </g>
            );
          })}
          {!compact && <line x1={labelW} x2={labelW} y1={0} y2={h} stroke="var(--muted)" strokeWidth={1} shapeRendering="crispEdges" />}
        </svg>
      )}
    </div>
  );
}

/** Horizontal bar, square at the baseline (left), rounded at the data end (right). */
function hbar(x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w, h / 2);
  return `M${x},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h - r}A${r},${r} 0 0 1 ${x + w - r},${y + h}H${x}Z`;
}
