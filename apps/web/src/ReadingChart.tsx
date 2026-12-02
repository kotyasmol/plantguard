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
  if (!points.length && !care.length) return <p>{missing}</p>;

  const last = period ? end : Math.max(Date.parse(readings[0].occurred_at), care.at(-1)?.time ?? start);
  const width = Math.max(300, points.length * 82 + 32);
  const x = (time: number) => last === start ? width / 2 : 56 + (width - 112) * (time - start) / (last - start);
  const low = points.reduce((min, p) => Math.min(min, p.value), Infinity);
  const high = points.reduce((max, p) => Math.max(max, p.value), -Infinity);
  const y = (value: number) => high === low ? 44 : 72 - 56 * (value - low) / (high - low);
  const unit = metric === "temperature_c" ? "°C" : "%";
  // Keep the labels apart while their leaders point to the exact timestamps.
  let previousLabel = -82;
  const labels = points.map((point, index) => {
    const rightLimit = width - 41 - (points.length - 1 - index) * 82;
    previousLabel = Math.min(rightLimit, Math.max(x(point.time), previousLabel + 82, 41));
    return previousLabel;
  });
  const laneEnds: number[] = [];
  const markers = care.map(item => {
    const center = x(item.time);
    let lane = laneEnds.findIndex(right => right + 4 <= center - 52);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = center + 52;
    return { ...item, center, lane };
  });
  const active = markers.find(item => item.event.id === activeId);
  return <figure className="reading-chart">
    <figcaption>{points.length ? `Диапазон ${low}–${high} ${unit} · Последнее значение ${points[points.length - 1].value} ${unit}` : missing}</figcaption>
    <div className="reading-plot" tabIndex={0} role="region" aria-label="История измерений">
      <div className="chart-timeline" style={{ width, height: 155 + laneEnds.length * 38 }}>
        <svg width={width} height="155" role="img" aria-label={metric === "temperature_c" ? "График температуры" : "График влажности"}>
          {markers.map(({ event, center }) => <line key={event.id} x1={center} x2={center} y1="8" y2="155" className="care-guide" />)}
          <polyline fill="none" stroke="currentColor" strokeWidth="2" points={points.map(p => `${x(p.time)},${y(p.value)}`).join(" ")} />
          {points.map((p, index) => <g key={p.id} ref={p.id === target ? selected : undefined} textAnchor="middle">
            <title>{dateTime(p.time)} · {p.value} {unit}</title>
            <line x1={x(p.time)} y1={y(p.value) + 4} x2={labels[index]} y2="94" className="reading-leader" />
            {p.id === target && <circle cx={x(p.time)} cy={y(p.value)} r="8" fill="none" stroke="#ffd26e" strokeWidth="3" aria-label="Замер из уведомления" />}
            <circle cx={x(p.time)} cy={y(p.value)} r="3" fill="currentColor" />
            <text className="reading-value" x={labels[index]} y="109">{p.value.toLocaleString("ru-RU")} {unit}</text>
            <text className="reading-date" x={labels[index]} y="126">{new Date(p.time).toLocaleDateString("ru-RU")}</text>
            <text className="reading-date" x={labels[index]} y="142">{new Date(p.time).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</text>
          </g>)}
        </svg>
        {markers.map(({ event, center, lane, label, time }) => <button key={event.id} className="chart-care"
          style={{ left: center, top: 155 + lane * 38 }} aria-label={`${label} · ${dateTime(time)}`}
          aria-expanded={event.id === activeId} onClick={() => setActiveId(event.id === activeId ? undefined : event.id)}>
          {label}
        </button>)}
      </div>
    </div>
    {active && <p role="status"><strong>{active.label}</strong> · <time dateTime={active.event.performed_at}>{dateTime(active.time)}</time>
      {" · "}{active.event.notes || "Без комментария"}</p>}
  </figure>;
}
