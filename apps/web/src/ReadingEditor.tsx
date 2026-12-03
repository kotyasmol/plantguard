import { FormEvent, useEffect, useState } from "react";
import { ApiError, correctReading, EnvironmentReading, loadReadingVersions, ReadingVersions } from "./api";

type Props = {
  token: string;
  reading: EnvironmentReading;
  onClose: () => void;
  onSave: (item: EnvironmentReading) => void;
};

export function ReadingEditor({ token, reading, onClose, onSave }: Props) {
  const [versions, setVersions] = useState<ReadingVersions | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setVersions(null);
    setError("");
    setStale(false);
    loadReadingVersions(token, reading.plant_id, reading.id).then(result => {
      if (active) setVersions(result);
    }).catch(() => { if (active) setError("Не удалось загрузить версии замера."); });
    return () => { active = false; };
  }, [token, reading.id, reading.plant_id, attempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!versions) return;
    const data = new FormData(event.currentTarget);
    const number = (name: string) => data.get(name) === "" ? null : Number(data.get(name));
    const temperature_c = number("temperature");
    const humidity_pct = number("humidity");
    if (temperature_c === null && humidity_pct === null) {
      setError("Укажите хотя бы один показатель.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const updated = await correctReading(token, reading.plant_id, reading.id, {
        temperature_c, humidity_pct, expected_revision: versions.current.revision ?? 1,
        reason: String(data.get("reason") ?? "").trim() || null,
      });
      onSave(updated);
    } catch (reason) {
      setStale(reason instanceof ApiError && reason.status === 409);
      setError(reason instanceof ApiError ? reason.message : "Не удалось сохранить исправление.");
    } finally { setSaving(false); }
  }

  return <section className="reading-editor" aria-label="Исправление замера">
    <h3>Замер от {new Date(reading.occurred_at).toLocaleString("ru-RU")}</h3>
    {!versions && !error && <p role="status">Загрузка замера…</p>}
    {error && <p role="alert">{error}</p>}
    {(stale || (!versions && error)) && <button className="button button-outline" onClick={() => setAttempt(v => v + 1)}>Загрузить текущую версию</button>}
    {versions && <>
      <form onSubmit={submit}>
        <label className="field">Исправленная температура, °C<input type="number" name="temperature" step="0.01"
          min="-50" max="70" defaultValue={versions.current.temperature_c ?? ""} /></label>
        <label className="field">Исправленная влажность, %<input type="number" name="humidity" step="0.01"
          min="0" max="100" defaultValue={versions.current.humidity_pct ?? ""} /></label>
        <label className="field">Причина (необязательно)<input name="reason" maxLength={300} /></label>
        <button className="button button-mint" disabled={saving || stale}>Сохранить исправление</button>
      </form>
      {versions.corrections.length > 0 && <details>
        <summary>История исправлений ({versions.corrections.length})</summary>
        <ol>{versions.corrections.map(item => <li key={item.revision}>
          <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("ru-RU")}</time>
          {" · "}До правки: {item.temperature_c == null ? "—" : `${item.temperature_c} °C`}, {item.humidity_pct == null ? "—" : `${item.humidity_pct} %`}
          {item.reason && <p>{item.reason}</p>}
        </li>)}</ol>
      </details>}
    </>}
    <button className="button button-outline" disabled={saving} onClick={onClose}>Закрыть исправление</button>
  </section>;
}
