import { useState } from "react";
import type { EnvironmentReading } from "./api";
import { ReadingEditor } from "./ReadingEditor";

type Period = { start: string; end: string };

function localDate(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function calendarPeriod(first: Date, last: Date): Period {
  const end = new Date(last);
  end.setDate(end.getDate() + 1);
  return { start: first.toISOString(), end: end.toISOString() };
}

export function PeriodFilter({ onChange, disabled }: { onChange: (period?: Period) => void; disabled: boolean }) {
  const [mode, setMode] = useState("recent");
  const [from, setFrom] = useState(() => localDate(new Date()));
  const [to, setTo] = useState(from);

  function select(value: string) {
    setMode(value);
    if (value === "recent") return onChange();
    const last = new Date();
    last.setHours(0, 0, 0, 0);
    if (value === "custom") {
      if (from && to && from <= to) onChange(calendarPeriod(new Date(from + "T00:00"), new Date(to + "T00:00")));
      return;
    }
    const first = new Date(last);
    first.setDate(last.getDate() - Number(value) + 1);
    onChange(calendarPeriod(first, last));
  }
  return <fieldset className="period-filter" disabled={disabled}>
    <legend>Период истории</legend>
    <label className="field">Период<select value={mode} onChange={event => select(event.target.value)}>
      <option value="recent">Последние 30 замеров</option><option value="1">Сутки (сегодня)</option>
      <option value="7">Неделя (7 дней)</option><option value="30">Месяц (30 дней)</option>
      <option value="custom">Выбрать даты</option>
    </select></label>
    {mode === "custom" && <form onSubmit={event => {
      event.preventDefault();
      onChange(calendarPeriod(new Date(from + "T00:00"), new Date(to + "T00:00")));
    }}>
      <label className="field">С даты<input type="date" required value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} /></label>
      <label className="field">По дату<input type="date" required value={to} min={from || undefined} onChange={event => setTo(event.target.value)} /></label>
      <button className="button button-outline">Применить даты</button>
    </form>}
  </fieldset>;
}

export function ReadingTable({ readings, plantId, token, onUpdate }: {
  readings: EnvironmentReading[]; plantId: string; token: string; onUpdate: (item: EnvironmentReading) => void;
}) {
  const [editing, setEditing] = useState<string>();
  const selected = readings.find(item => item.id === editing);
  function download() {
    const rows = readings.map(item => [new Date(item.occurred_at).toISOString(),
      item.temperature_c?.toString().replace(".", ",") ?? "", item.humidity_pct?.toString().replace(".", ",") ?? ""].join(";"));
    const blob = new Blob(["\uFEFF", ["Время (UTC);Температура (°C);Влажность (%)", ...rows].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `plantguard-${plantId}-${readings[0].occurred_at.slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (!readings.length) return <p>За выбранный период замеров нет.</p>;
  return <>
    <div className="reading-table"><table><caption>Замеры за период · {readings.length}</caption>
      <thead><tr><th>Дата и время</th><th>Температура, °C</th><th>Влажность, %</th><th>Действие</th></tr></thead>
      <tbody>{readings.map(item => <tr key={item.id}>
        <td><time dateTime={item.occurred_at}>{new Date(item.occurred_at).toLocaleString("ru-RU")}</time></td>
        <td>{item.temperature_c?.toLocaleString("ru-RU") ?? "—"}</td><td>{item.humidity_pct?.toLocaleString("ru-RU") ?? "—"}</td>
        <td><button className="button button-outline" onClick={() => setEditing(item.id)}>Исправить</button>
          {(item.revision ?? 1) > 1 && <small> · Версия {item.revision}</small>}</td>
      </tr>)}</tbody>
    </table></div>
    {selected && <ReadingEditor key={selected.id} token={token} reading={selected}
      onClose={() => setEditing(undefined)} onSave={item => {
        onUpdate(item);
        setEditing(current => current === item.id ? undefined : current);
      }} />}
    <button className="button button-outline" onClick={download}>Скачать CSV</button>
  </>;
}
