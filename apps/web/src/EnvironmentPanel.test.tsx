import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EnvironmentPanel } from "./EnvironmentPanel";
import { ReadingChart } from "./ReadingChart";

function response(payload: unknown, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => payload } as Response;
}

function openPanel() {
  render(<EnvironmentPanel token="session" plantId="fern" />);
  fireEvent.click(screen.getByText("Показания среды"));
}

afterEach(() => vi.unstubAllGlobals());

it("lets users inspect coincident points one at a time", () => {
  const readings = ["third", "second", "first"].map(id => ({
    id, plant_id: "fern", occurred_at: "2026-12-03T08:30:00Z", temperature_c: 20, humidity_pct: null,
  }));
  render(<ReadingChart readings={readings} metric="temperature_c" careEvents={[]} target="second" />);
  const chart = screen.getByRole("img", { name: "График температуры" });
  expect(chart.querySelectorAll(".reading-value")).toHaveLength(1);
  const xs = Array.from(chart.querySelectorAll(".reading-point circle:last-child"), el => Number(el.getAttribute("cx")));
  expect(xs[1] - xs[0]).toBeGreaterThanOrEqual(144);
  expect(xs[2] - xs[1]).toBeCloseTo(xs[1] - xs[0]);
  expect(screen.getByText(/Замер 2 из 3/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Следующий замер" }));
  expect(screen.getByText(/Замер 3 из 3/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Следующий замер" })).toBeDisabled();
  fireEvent.click(chart.querySelector(".reading-point")!);
  expect(screen.getByText(/Замер 1 из 3/)).toBeVisible();
});

it("reloads a concurrent correction before allowing another save", async () => {
  const reading = { id: "r", plant_id: "fern", occurred_at: "2026-12-01T10:00:00Z",
    temperature_c: null, humidity_pct: 5, revision: 1 };
  let version = 1;
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith("/corrections")) return response({
      current: { ...reading, revision: version, humidity_pct: version === 1 ? 5 : 45 }, corrections: [],
    });
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      if (body.expected_revision === 1) {
        version = 2;
        return { ok: false, status: 409, json: async () => ({ detail: "Замер уже изменён." }) } as Response;
      }
      return response({ ...reading, revision: 3, humidity_pct: body.humidity_pct });
    }
    return response([reading]);
  });
  vi.stubGlobal("fetch", fetchMock);
  openPanel();
  fireEvent.click(await screen.findByText("Исправить"));
  const label = "Исправленная влажность, %";
  fireEvent.change(await screen.findByLabelText(label), { target: { value: "" } });
  fireEvent.click(screen.getByText("Сохранить исправление"));
  expect(await screen.findByRole("alert")).toHaveTextContent("хотя бы один");
  fireEvent.change(screen.getByLabelText(label), { target: { value: "50" } });
  fireEvent.click(screen.getByText("Сохранить исправление"));
  expect(await screen.findByText("Загрузить текущую версию")).toBeVisible();
  expect(screen.getByText("Сохранить исправление")).toBeDisabled();
  fireEvent.click(screen.getByText("Загрузить текущую версию"));
  await waitFor(() => expect(screen.getByLabelText(label)).toHaveValue(45));
  fireEvent.change(screen.getByLabelText(label), { target: { value: "0" } });
  fireEvent.click(screen.getByText("Сохранить исправление"));
  expect(await screen.findByText("Изменения замера сохранены.")).toBeVisible();
  expect(screen.getByRole("cell", { name: "0" })).toBeVisible();
});

it("spaces readings evenly and positions care between neighboring readings", () => {
  const hour = (n: number) => new Date(Date.UTC(2026, 11, 2, n)).toISOString();
  const readings = [8, 2, 0].map(n => ({
    id: String(n), plant_id: "fern", occurred_at: hour(n), temperature_c: n, humidity_pct: null,
  }));
  const careEvents = ["watered", "fertilized", "moved", "watered", "watered"].map((action, i) => ({
    id: String(i), plant_id: "fern", action_type: action, performed_at: hour([2, 2, 2, 10, 5][i]),
    created_at: hour(9), notes: i === 1 ? "Подкормка папоротника" : null,
  }));
  render(<ReadingChart readings={readings} metric="temperature_c" careEvents={careEvents}
    period={{ start: hour(0), end: hour(10) }} />);
  const xs = Array.from(screen.getByRole("img").querySelectorAll("circle"), el => Number(el.getAttribute("cx")));
  expect(xs[2] - xs[1]).toBeCloseTo(xs[1] - xs[0]);
  const [water, feed, between] = screen.getAllByRole("button");
  expect(Number.parseFloat(between.style.left)).toBeCloseTo((xs[1] + xs[2]) / 2);
  expect(Number.parseFloat(water.style.left)).toBeCloseTo(xs[1]);
  expect(water.style.left).toBe(feed.style.left);
  expect(water.style.top).not.toBe(feed.style.top);
  fireEvent.click(feed);
  expect(screen.getByRole("status")).toHaveTextContent("Подкормка папоротника");
  fireEvent.click(water);
  expect(screen.getByRole("status")).toHaveTextContent("Без комментария");
});

it("filters by inclusive local calendar dates and exports the displayed rows", async () => {
  const reading = { id: "one", occurred_at: "2026-12-01T10:00:00Z", temperature_c: -0.75, humidity_pct: null };
  const fetchMock = vi.fn(async (path: string) => response(path.includes("?") ? [reading] : []));
  vi.stubGlobal("fetch", fetchMock);
  openPanel();
  await screen.findByText("За выбранный период замеров нет.");
  fireEvent.change(screen.getByLabelText("Период"), { target: { value: "7" } });
  await screen.findByText("Замеры за период · 1");
  fireEvent.change(screen.getByLabelText("Период"), { target: { value: "custom" } });
  fireEvent.change(screen.getByLabelText("С даты"), { target: { value: "2026-12-01" } });
  fireEvent.change(screen.getByLabelText("По дату"), { target: { value: "2026-12-01" } });
  fireEvent.click(screen.getByText("Применить даты"));
  const query = new URLSearchParams(fetchMock.mock.lastCall![0].split("?")[1]);
  expect(query.get("start")).toBe(new Date(2026, 11, 1).toISOString());
  expect(query.get("end")).toBe(new Date(2026, 11, 2).toISOString());
  expect(await screen.findByRole("cell", { name: "-0,75" })).toBeVisible();
  expect(screen.getByRole("cell", { name: "—" })).toBeVisible();
  const create = vi.fn((_blob: Blob) => "blob:test");
  vi.stubGlobal("URL", { createObjectURL: create, revokeObjectURL: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    fireEvent.click(screen.getByText("Скачать CSV"));
    const [blob] = create.mock.calls[0];
    const csv = await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(blob);
    });
    expect(csv).toBe("Время (UTC);Температура (°C);Влажность (%)\r\n2026-12-01T10:00:00.000Z;-0,75;");
    expect(click).toHaveBeenCalledOnce();
  } finally { click.mockRestore(); }
});

it("edits plant-specific ranges and rejects a reversed range", async () => {
  const limits = { humidity_min: 20, humidity_max: 85, temperature_min: 10, temperature_max: 35 };
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith("/environment-readings")) return response([]);
    return response(init?.method === "PUT" ? JSON.parse(String(init.body)) : limits);
  });
  vi.stubGlobal("fetch", fetchMock);
  openPanel();
  fireEvent.click(await screen.findByText("Настроить пороги"));
  const input = await screen.findByLabelText("Минимальная влажность, %");
  const save = screen.getByText("Сохранить пороги");
  fireEvent.change(input, { target: { value: "90" } });
  fireEvent.click(save);
  expect(await screen.findByText("Минимум должен быть меньше максимума.")).toBeVisible();
  fireEvent.change(input, { target: { value: "45" } });
  fireEvent.click(save);
  expect(await screen.findByText("Пороги сохранены.")).toBeVisible();
  expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/plants/fern/environment-limits",
    expect.objectContaining({ method: "PUT", body: JSON.stringify({ ...limits, humidity_min: 45 }) }));
});

it("loads history, accepts a zero humidity reading and charts only measured values", async () => {
  const old = { id: "r1", plant_id: "fern", occurred_at: "2026-11-27T10:00:00Z", humidity_pct: 25, temperature_c: null };
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST"
    ? response({ ...old, id: "r2", occurred_at: "2026-11-28T10:00:00Z", humidity_pct: 0 })
    : response([old]));
  vi.stubGlobal("fetch", fetchMock);
  openPanel();
  expect(await screen.findByText("Для этого показателя пока нет измерений.")).toBeVisible();
  const submit = screen.getByRole("button", { name: "Сохранить показания" });
  fireEvent.click(submit);
  expect(screen.getByRole("status")).toHaveTextContent("Введите температуру или влажность.");
  const input = screen.getByLabelText("Влажность, %");
  fireEvent.change(input, { target: { value: "101" } });
  expect(input).toBeInvalid();
  fireEvent.change(input, { target: { value: "0" } });
  fireEvent.click(submit);
  expect(await screen.findByText("Показания сохранены.")).toBeVisible();
  expect(fetchMock).toHaveBeenLastCalledWith("/api/v1/plants/fern/environment-readings",
    expect.objectContaining({ method: "POST", body: '{"humidity_pct":0}' }));
  expect(screen.getByRole("img", { name: "График влажности" }).querySelectorAll("circle")).toHaveLength(2);
  expect(screen.getByText("0 %")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Предыдущий замер" }));
  expect(screen.getByText("25 %")).toBeVisible();
  expect(screen.queryByText("0 %")).toBeNull();
  expect(screen.getByText(/Последнее значение 0 %/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Показатель на графике"), { target: { value: "temperature_c" } });
  expect(screen.getByText("Для этого показателя пока нет измерений.")).toBeVisible();
});

it("retries loading history and keeps the entered temperature after a failed save", async () => {
  const reading = { id: "r1", plant_id: "fern", occurred_at: "2026-11-27T10:00:00Z", humidity_pct: null, temperature_c: -5.25 };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response({}, false))
    .mockResolvedValueOnce(response([reading])).mockResolvedValueOnce(response({}, false)));
  openPanel();
  fireEvent.click(await screen.findByRole("button", { name: "Повторить" }));
  expect(await screen.findByRole("img", { name: "График температуры" })).toBeVisible();
  expect(screen.getByText("-5,25 °C")).toBeVisible();
  const input = screen.getByLabelText("Температура, °C");
  fireEvent.change(input, { target: { value: "-3.25" } });
  fireEvent.click(screen.getByRole("button", { name: "Сохранить показания" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Не удалось сохранить"));
  expect(input).toHaveValue(-3.25);
});
