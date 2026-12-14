import React, { useMemo, useState } from 'react';
import type { DailyRevenuePoint } from '../../types/roark';
import { formatCurrency } from '../../utils/metrics';

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

function getNiceCeiling(maxDataValue: number, step: number): number {
  const safe = Math.max(step, maxDataValue);
  return Math.ceil((safe * 1.08) / step) * step;
}

export function HeroSparklineChart({
  dailyMetrics,
  totalRecovered,
}: {
  dailyMetrics: DailyRevenuePoint[];
  totalRecovered: number;
}) {
  const [timeframe, setTimeframe] = useState<'7D' | '1M' | '3M' | '1Y' | 'ALL'>('1M');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const series = useMemo(() => {
    if (dailyMetrics.length === 0 && totalRecovered <= 0) {
      return [];
    }
    let running = 0;
    const base = dailyMetrics.map((d) => {
      running += d.currentMonth;
      return {
        label: d.day,
        value: running,
      };
    });
    if (base.length > 0) {
      base[base.length - 1].value = totalRecovered;
    } else if (totalRecovered > 0) {
      base.push({ label: 'Current', value: totalRecovered });
    }
    if (timeframe === '7D') return base.slice(-7);
    if (timeframe === '3M' || timeframe === '1Y' || timeframe === 'ALL') {
      return base;
    }
    return base;
  }, [dailyMetrics, timeframe, totalRecovered]);

  const width = 440;
  const height = 152;
  const padX = 12;
  const padTop = 34;
  const padBottom = 14;

  const minVal = series.length > 0 ? Math.min(...series.map((s) => s.value)) * 0.82 : 0;
  const maxVal = series.length > 0 ? Math.max(...series.map((s) => s.value), 1) * 1.04 : 100;
  const span = Math.max(1, maxVal - minVal);

  const coords = series.map((pt, idx) => ({
    x:
      series.length === 1
        ? width / 2
        : padX + (idx / Math.max(1, series.length - 1)) * (width - padX * 2),
    y: padTop + (1 - (pt.value - minVal) / span) * (height - padTop - padBottom),
    ...pt,
  }));

  const linePath = buildSmoothPath(coords);
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} ${height} L ${coords[0].x} ${height} Z`
      : '';

  const activeIndex = hoverIdx !== null && coords[hoverIdx] ? hoverIdx : coords.length - 1;
  const activePt = coords[activeIndex];

  return (
    <div className="flex flex-col justify-between h-full">
      <div className="relative w-full h-[152px] select-none">
        {series.length === 0 ? (
          <div className="h-full w-full flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#3B82F6]/25 bg-white/40 px-4 text-center">
            <p className="text-xs font-semibold text-[#1E3A8A]">No attributed revenue recorded yet</p>
            <p className="mt-1 text-[11px] text-[#475569]">
              Add leads, schedule inspections, or log closed jobs to track monthly recovery.
            </p>
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-full overflow-visible"
            role="img"
            aria-label="Upward revenue recovery sparkline chart"
          >
            <defs>
              <linearGradient id="roarkHeroArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {[0.3, 0.6, 0.9].map((ratio) => (
              <line
                key={ratio}
                x1={padX}
                y1={padTop + ratio * (height - padTop - padBottom)}
                x2={width - padX}
                y2={padTop + ratio * (height - padTop - padBottom)}
                stroke="#3B82F6"
                strokeOpacity="0.08"
                strokeDasharray="3 4"
              />
            ))}

            {areaPath && <path d={areaPath} fill="url(#roarkHeroArea)" />}
            {linePath && (
              <path
                d={linePath}
                fill="none"
                stroke="#3B82F6"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            )}

            {activePt && (
              <>
                <line
                  x1={activePt.x}
                  y1={activePt.y}
                  x2={activePt.x}
                  y2={height}
                  stroke="#3B82F6"
                  strokeOpacity="0.32"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={activePt.x}
                  cy={activePt.y}
                  r="8"
                  fill="#3B82F6"
                  fillOpacity="0.16"
                />
                <circle
                  cx={activePt.x}
                  cy={activePt.y}
                  r="4.5"
                  fill="#3B82F6"
                  stroke="#FFFFFF"
                  strokeWidth="2.2"
                />
              </>
            )}

            {coords.map((pt, i) => (
              <rect
                key={pt.label + i}
                x={pt.x - width / Math.max(1, coords.length) / 2}
                y={0}
                width={width / Math.max(1, coords.length)}
                height={height}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            ))}
          </svg>
        )}

        {activePt && (
          <div
            style={{
              left: `${Math.min(82, Math.max(18, (activePt.x / width) * 100))}%`,
              top: `${Math.max(0, (activePt.y / height) * 100 - 30)}%`,
            }}
            className="pointer-events-none absolute -translate-x-1/2 flex flex-col items-center transition-all duration-75"
          >
            <div className="rounded-full bg-[#141518] px-3 py-1 text-[11px] font-mono font-semibold text-white shadow-[0_8px_20px_rgba(17,19,24,0.22)] tabular-nums whitespace-nowrap">
              {formatCurrency(activePt.value)}
            </div>
            <div className="h-0 w-0 border-x-[5px] border-t-[5px] border-x-transparent border-t-[#141518]" />
          </div>
        )}
      </div>

      {/* Timeframe Switcher */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {(['7D', '1M', '3M', '1Y', 'ALL'] as const).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                timeframe === tf
                  ? 'bg-[#141518] text-white shadow-xs'
                  : 'text-[#64748B] hover:text-[#111318] hover:bg-white/70'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
        <span className="text-[11px] font-medium text-[#64748B] tabular-nums">
          {activePt?.label ?? 'Live rollup'}
        </span>
      </div>
    </div>
  );
}

export function RevenueComparisonAreaChart({
  dailyMetrics,
}: {
  dailyMetrics: DailyRevenuePoint[];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [mode, setMode] = useState<'cumulative' | 'daily'>('cumulative');

  const points = useMemo(() => {
    let curAcc = 0;
    let lastAcc = 0;
    return dailyMetrics.map((d) => {
      curAcc += d.currentMonth;
      lastAcc += d.lastMonth;
      return {
        day: d.day,
        current: mode === 'cumulative' ? curAcc : d.currentMonth,
        previous: mode === 'cumulative' ? lastAcc : d.lastMonth,
      };
    });
  }, [dailyMetrics, mode]);

  const width = 640;
  const height = 228;
  const padLeft = 48;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 28;

  const rawMax = Math.max(10000, ...points.flatMap((p) => [p.current, p.previous]));
  const step = mode === 'cumulative' ? 100000 : 20000;
  const maxVal = getNiceCeiling(rawMax, step);

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const currentCoords = points.map((p, idx) => ({
    x: points.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / Math.max(1, points.length - 1)) * plotW,
    y: padTop + (1 - p.current / maxVal) * plotH,
    ...p,
  }));

  const prevCoords = points.map((p, idx) => ({
    x: points.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / Math.max(1, points.length - 1)) * plotW,
    y: padTop + (1 - p.previous / maxVal) * plotH,
    ...p,
  }));

  const currentPath = buildSmoothPath(currentCoords);
  const prevPath = buildSmoothPath(prevCoords);
  const currentArea =
    currentCoords.length > 1
      ? `${currentPath} L ${currentCoords[currentCoords.length - 1].x} ${height - padBottom} L ${currentCoords[0].x} ${height - padBottom} Z`
      : '';

  const tickCount = 4;
  const yTicks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const ratio = i / tickCount;
    const val = Math.round((maxVal * ratio) / 1000);
    return {
      y: padTop + (1 - ratio) * plotH,
      label: val === 0 ? '$0' : `$${val}k`,
    };
  });

  const activeIdx = hoverIdx !== null && currentCoords[hoverIdx] ? hoverIdx : null;
  const hovered = activeIdx !== null ? currentCoords[activeIdx] : null;
  const hoveredPrev = activeIdx !== null ? prevCoords[activeIdx] : null;

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-5">
          <div className="flex items-center gap-2 text-xs font-medium text-[#111318]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#3B82F6]" />
            <span>This Month</span>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#64748B]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#CBD5E1]" />
            <span>Last Month</span>
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-[#F4F6FA] p-1">
          <button
            type="button"
            onClick={() => setMode('cumulative')}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              mode === 'cumulative' ? 'bg-white text-[#111318] shadow-xs' : 'text-[#64748B]'
            }`}
          >
            Cumulative
          </button>
          <button
            type="button"
            onClick={() => setMode('daily')}
            className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              mode === 'daily' ? 'bg-white text-[#111318] shadow-xs' : 'text-[#64748B]'
            }`}
          >
            Daily Velocity
          </button>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="h-[228px] rounded-2xl border border-dashed border-[#E2E8F0] bg-[#FAFBFD] flex flex-col items-center justify-center px-6 text-center">
          <p className="text-sm font-semibold text-[#111318]">Daily comparison starts once jobs are logged</p>
          <p className="mt-1 text-xs text-[#64748B]">
            Revenue attribution entries and scheduled inspections automatically roll up into this trendline.
          </p>
        </div>
      ) : (
        <div className="relative w-full h-[228px] select-none">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-full overflow-visible"
          role="img"
          aria-label="Revenue Recovered vs Last Month comparison chart"
        >
          <defs>
            <linearGradient id="roarkCompareArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {yTicks.map((tick) => (
            <g key={tick.label}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={width - padRight}
                y2={tick.y}
                stroke="#F1F3F7"
                strokeWidth="1"
              />
              <text
                x={padLeft - 10}
                y={tick.y + 4}
                textAnchor="end"
                className="fill-[#94A3B8] text-[10px] font-mono tabular-nums"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {prevPath && (
            <path
              d={prevPath}
              fill="none"
              stroke="#CBD5E1"
              strokeWidth="2"
              strokeDasharray="4 4"
            />
          )}

          {currentArea && <path d={currentArea} fill="url(#roarkCompareArea)" />}
          {currentPath && (
            <path
              d={currentPath}
              fill="none"
              stroke="#3B82F6"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}

          {currentCoords.map((pt, idx) =>
            idx % 2 === 0 || idx === currentCoords.length - 1 ? (
              <text
                key={pt.day}
                x={pt.x}
                y={height - 6}
                textAnchor="middle"
                className="fill-[#94A3B8] text-[10px] font-mono"
              >
                {pt.day}
              </text>
            ) : null,
          )}

          {hovered && hoveredPrev && (
            <>
              <line
                x1={hovered.x}
                y1={padTop}
                x2={hovered.x}
                y2={height - padBottom}
                stroke="#94A3B8"
                strokeOpacity="0.45"
                strokeDasharray="3 3"
              />
              <circle cx={hoveredPrev.x} cy={hoveredPrev.y} r="4" fill="#94A3B8" stroke="#fff" strokeWidth="2" />
              <circle cx={hovered.x} cy={hovered.y} r="5" fill="#3B82F6" stroke="#fff" strokeWidth="2.5" />
            </>
          )}

          {currentCoords.map((pt, idx) => (
            <rect
              key={`hit-${pt.day}`}
              x={pt.x - plotW / Math.max(1, currentCoords.length) / 2}
              y={0}
              width={plotW / Math.max(1, currentCoords.length)}
              height={height}
              fill="transparent"
              className="cursor-crosshair"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
            />
          ))}
        </svg>

        {hovered && (
          <div
            style={{
              left: `${Math.min(78, Math.max(20, (hovered.x / width) * 100))}%`,
              top: '6px',
            }}
            className="pointer-events-none absolute -translate-x-1/2 rounded-2xl bg-[#141518] px-3.5 py-2 text-xs text-white shadow-xl border border-white/10"
          >
            <p className="font-semibold text-[#CBD5E1] mb-1">{hovered.day}</p>
            <p className="font-mono tabular-nums text-white">
              This mo: <span className="font-bold">{formatCurrency(hovered.current)}</span>
            </p>
          <p className="font-mono tabular-nums text-[#94A3B8]">
              Last mo: {formatCurrency(hovered.previous)}
            </p>
          </div>
        )}
        </div>
      )}
    </div>
  );
}
