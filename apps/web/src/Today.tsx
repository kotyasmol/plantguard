import { useEffect, useState } from "react";
import { CareSchedule, loadCareSchedule, Plant, PlantAlert } from "./api";

type Props = {
  token: string;
  plants: Plant[];
  alerts: PlantAlert[];
  alertsLoading: boolean;
  alertsFailed: boolean;
  onPlant: (id: string) => void;
  onAlerts: () => void;
};

export function Today({ token, plants, alerts, alertsLoading, alertsFailed, onPlant, onAlerts }: Props) {
  const [schedules, setSchedules] = useState<Map<string, CareSchedule> | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let active = true;
    setSchedules(null);
    setFailed(false);
    Promise.all(plants.map(async plant => [plant.id, await loadCareSchedule(token, plant.id)] as const))
      .then(rows => { if (active) setSchedules(new Map(rows)); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [plants, token, revision]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  const rows = plants.flatMap(plant => {
    const schedule = schedules?.get(plant.id);
    const due = (date?: string | null) => date && Date.parse(date) <= end.getTime();
    const tasks = [due(schedule?.watering_due_at) && "Полить", due(schedule?.feeding_due_at) && "Подкормить"].filter(Boolean);
    const count = alerts.filter(alert => alert.plant_id === plant.id && !alert.acknowledged_at).length;
    return tasks.length || count ? [<li key={plant.id}>
      <button className="button button-outline" onClick={() => onPlant(plant.id)}>{plant.nickname}</button>
      {tasks.length > 0 && <span>{tasks.join(" · ")}</span>}
      {count > 0 && <button className="button button-outline" onClick={onAlerts}>Непрочитанные: {count}</button>}
    </li>] : [];
  });
  return <main className="empty-stage"><section className="create-plant-panel"><h1>Сегодня</h1>
    {failed && <p role="alert">Не удалось загрузить расписание. <button className="button button-outline" onClick={() => setRevision(v => v + 1)}>Повторить</button></p>}
    {alertsFailed && <p role="alert">Не удалось загрузить уведомления.</p>}
    {(!failed && !schedules || alertsLoading) && <p role="status">Загрузка…</p>}
    {schedules && !alertsLoading && !alertsFailed && !rows.length && <p>На сегодня всё сделано.</p>}
    <ul className="alert-list">{rows}</ul>
  </section></main>;
}
