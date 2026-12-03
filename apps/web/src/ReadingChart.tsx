import { useEffect, useRef, useState } from "react";
import type { CareEvent, EnvironmentReading } from "./api";

type Props = {
  readings: EnvironmentReading[];
  metric: "temperature_c" | "humidity_pct";
  target?: string;
  careEvents: CareEvent[];
  period?: { start: string; end: string };
};

const dateTime = (time: number) => new Date(time).toLocaleString("ru-RU");

export function ReadingChart({ readings, metric, target, careEvents, period }: Props) {
  const selected = useRef<SVGGElement>(null);
  const [activeId, setActiveId] = useState<string>();
  const [readingId, setReadingId] = useState<string>();
  const plot = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState(320);
  useEffect(() => { selected.current?.scrollIntoView?.({ block: "center", inline: "center" }); }, [target, readings]);

  // The API returns newest first. Keep both metrics on the same time interval.
  const oldest = readings.at(-1);
  const start = period ? Date.parse(period.start) : oldest ? Date.parse(oldest.occurred_at) : NaN;
  const end = period ? Date.parse(period.end) : Math.max(Date.now(), Date.parse(readings[0]?.occurred_at));
  const care = careEvents.flatMap(event => {
    const time = Date.parse(event.performed_at);
    if (!(time >= start && (period ? time < end : time <= end))) return [];
    if (event.action_type !== "watered" && event.action_type !== "fertilized") return [];
    return [{ event, time, label: event.action_type === "watered" ? "Полив" : "Подкормка" }];
  }).sort((a, b) => a.time - b.time);
  const points = readings.flatMap(item => {
    const value = item[metric];
    return value === null ? [] : [{ id: item.id, time: Date.parse(item.occurred_at), value }];
  }).reverse();
  const missing = "Для этого показателя пока нет измерений.";
  const hasData = Boolean(points.length || care.length);
  useEffect(() => {
    if (!plot.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setViewport(entry.contentRect.width));
    observer.observe(plot.current);
    return () => observer.disconnect();
  }, [hasData]);
  const times = points.map(p => p.time);
  // Reserve space for care before the first or after the last visible measurement.
  const before = care.length > 0 && times.length > 0 && care[0].time < times[0];
  const anchors = times.length ? [...times] : [...new Set(care.map(item => item.time))];
  if (before) anchors.unshift(care[0].time);
  const lastCare = care.at(-1);
  if (lastCare && lastCare.time > anchors[anchors.length - 1]) anchors.push(lastCare.time);
  const width = Math.max(viewport, 144 * (anchors.length - 1) + 128);
  const slot = (i: number) => anchors.length <= 1 ? width / 2 : 64 + i * (width - 128) / (anchors.length - 1);
  const x = (i: number) => slot(i + Number(before));
  const current = points.find(p => p.id === readingId) ?? points.find(p => p.id === target) ?? points.at(-1);
  const index = current ? points.indexOf(current) : -1;
  const activeX = x(index);
  useEffect(() => {
    const el = plot.current;
    if (!el || index < 0 || !el.clientWidth) return;
    if (activeX < el.scrollLeft + 32 || activeX > el.scrollLeft + el.clientWidth - 32) {
      el.scrollLeft = activeX - el.clientWidth / 2;
    }
  }, [activeX, index, viewport]);
  if (!hasData) return <p>{missing}</p>;
  const low = points.reduce((min, p) => Math.min(min, p.value), Infinity);
  const high = points.reduce((max, p) => Math.max(max, p.value), -Infinity);
  const y = (value: number) => high === low ? 44 : 72 - 56 * (value - low) / (high - low);
  const unit = metric === "temperature_c" ? "°C" : "%";

  const laneEnds: number[] = [];
  let left = 0;
  const markers = care.map(item => {
    while (left + 1 < anchors.length && anchors[left + 1] <= item.time) left++;
    const next = anchors[left + 1];
    const fraction = next === undefined ? 0 : (item.time - anchors[left]) / (next - anchors[left]);
    const center = slot(left + fraction);
    let lane = laneEnds.findIndex(right => right + 4 <= center - 52);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = center + 52;
    return { ...item, center, lane };
  });
  const active = markers.find(item => item.event.id === activeId);
  return <figure className="reading-chart">
    <figcaption>{points.length ? `Диапазон ${low}–${high} ${unit} · Последнее значение ${points[points.length - 1].value} ${unit}` : missing}</figcaption>
    <div ref={plot} className="reading-plot" tabIndex={0} role="region" aria-label="История измерений">
      <div className="chart-timeline" style={{ width, height: 155 + laneEnds.length * 38 }}>
        <svg width={width} height="155" role="img" aria-label={metric === "temperature_c" ? "График температуры" : "График влажности"}>
          {markers.map(({ event, center }) => <line key={event.id} x1={center} x2={center} y1="8" y2="155" className="care-guide" />)}
          <polyline fill="none" stroke="currentColor" strokeWidth="2" points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} />
          {points.map((p, i) => <g key={p.id} ref={p.id === target ? selected : undefined}
            className="reading-point" onPointerEnter={event => { if (event.pointerType === "mouse") setReadingId(p.id); }}
            onClick={() => setReadingId(p.id)}>
            <title>{dateTime(p.time)} · {p.value} {unit}</title>
            <rect x={x(i) - 12} y={y(p.value) - 12} width="24" height="24" fill="transparent" />
            {p.id === target && <circle cx={x(i)} cy={y(p.value)} r="8" fill="none" stroke="#ffd26e" strokeWidth="3" aria-label="Замер из уведомления" />}
            <circle cx={x(i)} cy={y(p.value)} r="3" fill="currentColor" />
          </g>)}
          {current && <g pointerEvents="none" textAnchor="middle">
            <rect x={activeX - 5} y={y(current.value) - 5} width="10" height="10" rx="5" className="selected-reading" />
            <text className="reading-value" x={activeX} y={y(current.value) + (y(current.value) < 30 ? 23 : -10)}>
              {current.value.toLocaleString("ru-RU")} {unit}
            </text>
          </g>}
          {anchors.map((time, i) => <text key={i} className="reading-date" x={slot(i)} y="126" textAnchor="middle">
            {dateTime(time)}
          </text>)}
        </svg>
        {markers.map(({ event, center, lane, label, time }) => <button key={event.id} className="chart-care"
          style={{ left: center, top: 155 + lane * 38 }} aria-label={`${label} · ${dateTime(time)}`}
          aria-expanded={event.id === activeId} onClick={() => setActiveId(event.id === activeId ? undefined : event.id)}>
          {label}
        </button>)}
      </div>
    </div>
    {current && <div className="reading-selection">
      <button className="button button-outline" aria-label="Предыдущий замер" disabled={index === 0}
        onClick={() => setReadingId(points[index - 1].id)}>←</button>
      <span aria-live="polite">Замер {index + 1} из {points.length} · {current.value.toLocaleString("ru-RU")} {unit}
        <time dateTime={new Date(current.time).toISOString()}>{dateTime(current.time)}</time></span>
      <button className="button button-outline" aria-label="Следующий замер" disabled={index === points.length - 1}
        onClick={() => setReadingId(points[index + 1].id)}>→</button>
    </div>}
    {active && <p role="status"><strong>{active.label}</strong> · <time dateTime={active.event.performed_at}>{dateTime(active.time)}</time>
      {" · "}{active.event.notes || "Без комментария"}</p>}
  </figure>;
}
