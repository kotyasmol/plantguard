import { FormEvent, useEffect, useState } from "react";
import { EnvironmentLimits, loadLimits, saveLimits } from "./api";

const fields = [
  ["humidity_min", "Минимальная влажность, %", 0, 100],
  ["humidity_max", "Максимальная влажность, %", 0, 100],
  ["temperature_min", "Минимальная температура, °C", -50, 70],
  ["temperature_max", "Максимальная температура, °C", -50, 70],
] as const;

export function EnvironmentLimitsForm({ token, plantId }: { token: string; plantId: string }) {
  const [limits, setLimits] = useState<EnvironmentLimits | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setMessage("");
    loadLimits(token, plantId).then(value => { if (active) setLimits(value); })
      .catch(() => { if (active) setMessage("Не удалось загрузить пороги."); });
    return () => { active = false; };
  }, [token, plantId, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(fields.map(([key]) => [key, Number(form.get(key))])) as EnvironmentLimits;
    if (values.humidity_min >= values.humidity_max || values.temperature_min >= values.temperature_max) {
      setMessage("Минимум должен быть меньше максимума.");
      return;
    }
    setBusy(true);
    try {
      setLimits(await saveLimits(token, plantId, values));
      setMessage("Пороги сохранены.");
    } catch {
      setMessage("Не удалось сохранить пороги.");
    } finally { setBusy(false); }
  }
  return <section aria-label="Пороги уведомлений">
    {limits && <form onSubmit={save}>{fields.map(([key, label, min, max]) =>
      <label className="field" key={key}>{label}<input type="number" name={key} min={min} max={max}
        step="0.01" required defaultValue={limits[key]} /></label>)}
      <button className="button button-mint" disabled={busy}>Сохранить пороги</button>
    </form>}
    {message && <p role="status">{message}</p>}
    {!limits && message && <button className="button button-outline" onClick={() => setRevision(v => v + 1)}>Повторить</button>}
  </section>;
}
