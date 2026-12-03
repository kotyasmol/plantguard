import { FormEvent, useEffect, useRef, useState } from "react";
import { EnvironmentLimitsForm } from "./EnvironmentLimitsForm";
import { PeriodFilter, ReadingTable } from "./ReadingHistory";
import type { CareEvent, PlantAlert } from "./api";
import { ReadingChart } from "./ReadingChart";
import { addReading, EnvironmentReading, listReadings } from "./api";

type Metric = "temperature_c" | "humidity_pct";

export function EnvironmentPanel({ token, plantId, alert, careEvents = [], onCorrect }: {
  token: string; plantId: string; alert?: PlantAlert | null; careEvents?: CareEvent[];
  onCorrect?: (item: EnvironmentReading) => void;
}) {
  const target = alert?.plant_id === plantId ? alert.reading : null;
  const [limitsOpen, setLimitsOpen] = useState(false);
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (target && panel.current) panel.current.open = true; }, [target]);
  const [opened, setOpened] = useState(false);
  const [revision, setRevision] = useState(0);
  const [period, setPeriod] = useState<{ start: string; end: string }>();
  const [readings, setReadings] = useState<EnvironmentReading[]>([]);
  const [metric, setMetric] = useState<Metric>(alert?.alert_code.startsWith("humidity") ? "humidity_pct" : "temperature_c");
  const [temperature, setTemperature] = useState("");
  const [humidity, setHumidity] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!opened) return;
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    listReadings(token, plantId, period).then((items) => {
      if (active) setReadings(items);
    }).catch(() => {
      if (active) setLoadFailed(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [opened, token, plantId, revision, period]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!temperature && !humidity) {
      setMessage("Введите температуру или влажность.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const reading = await addReading(token, plantId, {
        temperature_c: temperature ? Number(temperature) : undefined,
        humidity_pct: humidity ? Number(humidity) : undefined,
      });
      if (!period) setReadings(items => [reading, ...items].slice(0, 30));
      else if (Date.parse(reading.occurred_at) >= Date.parse(period.start) && Date.parse(reading.occurred_at) < Date.parse(period.end)) {
        setReadings(items => [reading, ...items]);
      }
      setMetric(temperature ? "temperature_c" : "humidity_pct");
      setTemperature("");
      setHumidity("");
      setMessage("Показания сохранены.");
    } catch {
      setMessage("Не удалось сохранить показания. Попробуйте ещё раз.");
    } finally {
      setSaving(false);
    }
  }
  const displayed = !period && target && !readings.some(item => item.id === target.id)
    ? [...readings, target].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at)) : readings;
  return <details ref={panel} className="reading-panel" onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>Показания среды</summary>
    {opened && <>
      <form onSubmit={save}>
        <label className="field">Температура, °C<input type="number" min="-50" max="70" step="0.01" value={temperature} onChange={(e) => setTemperature(e.target.value)} /></label>
        <label className="field">Влажность, %<input type="number" min="0" max="100" step="0.01" value={humidity} onChange={(e) => setHumidity(e.target.value)} /></label>
        <button className="button button-outline" disabled={saving || loading}>Сохранить показания</button>
      </form>
      {message && <p role="status">{message}</p>}
      <PeriodFilter onChange={setPeriod} disabled={saving} />
      <label className="field">Показатель на графике<select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
        <option value="temperature_c">Температура</option><option value="humidity_pct">Влажность</option>
      </select></label>
      {loading ? <p>Загрузка показаний…</p> : loadFailed ? <p role="alert">Не удалось загрузить историю. <button disabled={saving} onClick={() => setRevision((v) => v + 1)}>Повторить</button></p> : <ReadingChart readings={displayed} metric={metric} target={target?.id} careEvents={careEvents} period={period} />}
      {!loading && !loadFailed && <ReadingTable readings={displayed} plantId={plantId} token={token} onUpdate={item => {
        setReadings(rows => rows.map(row => row.id === item.id ? item : row));
        setMetric(item[metric] !== null ? metric : item.temperature_c !== null ? "temperature_c" : "humidity_pct");
        setMessage("Изменения замера сохранены.");
        onCorrect?.(item);
      }} />}
      <button className="button button-outline" aria-expanded={limitsOpen} onClick={() => setLimitsOpen(!limitsOpen)}>Настроить пороги</button>
      {limitsOpen && <EnvironmentLimitsForm token={token} plantId={plantId} />}
    </>}
  </details>;
}
