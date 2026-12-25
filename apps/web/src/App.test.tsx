import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";
import { Observation, Plant, PlantHistory, loadDynamics } from "./api";
import { Timeline } from "./Timeline";

function json(payload: unknown, ok = true, status = ok ? 200 : 400) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(payload) } as Response);
}

const plant: Plant = {
  id: "plant-1",
  nickname: "Монстера у окна",
  species_scientific_name: null,
  species_common_name: null,
  species_status: "unconfirmed",
  created_at: "2026-11-23T10:00:00Z",
  updated_at: "2026-11-23T10:00:00Z",
};

const emptyHistory: PlantHistory = { plant, observations: [], care_events: [], assessments: [] };
const emptySchedule = { watering_days: null, feeding_days: null, watering_due_at: null, feeding_due_at: null };

function observation(id: string, observedAt: string, description: string): Observation {
  return {
    id,
    plant_id: plant.id,
    description,
    humidity_pct: id === "old" ? 48 : 58,
    temperature_c: id === "old" ? 21 : 23,
    observed_at: observedAt,
    created_at: observedAt,
    photos: [{
      id: `photo-${id}`,
      storage_key: `${id}.jpg`,
      original_filename: `${id}.jpg`,
      media_type: "image/jpeg",
      size_bytes: 100,
      checksum_sha256: id.repeat(64).slice(0, 64),
      read_url: `/${id}.jpg`,
    }],
  };
}

describe("photo archive", () => {
  it("shows saved photos chronologically and lets the user review progress", () => {
    render(<Timeline
      observations={[
        observation("new", "2026-02-01T12:00:00Z", "Появился новый лист"),
        observation("old", "2026-01-01T12:00:00Z", "Листья были поникшими"),
      ]}
      careEvents={[]}
    />);

    expect(screen.getByRole("heading", { name: "Архив снимков" })).toBeVisible();
    expect(screen.getByText("2 снимка")).toBeVisible();
    const archive = screen.getByLabelText("Снимки растения по датам");
    const archiveButtons = within(archive).getAllByRole("button");
    expect(archiveButtons[0]).toHaveAccessibleName(/1 января/);
    expect(archiveButtons[1]).toHaveAccessibleName(/1 февраля/);

    fireEvent.click(screen.getByRole("button", { name: "Сравнить снимки" }));
    const comparison = within(screen.getByRole("region", { name: "Сравнение снимков" }));
    expect(comparison.getByAltText("Первый снимок")).toHaveAttribute("src", "/old.jpg");
    fireEvent.change(comparison.getByRole("slider"), { target: { value: "25" } });
    expect(comparison.getByAltText("Первый снимок")).toHaveStyle({ clipPath: "inset(0 75% 0 0)" });
    fireEvent.change(comparison.getByLabelText("Первый снимок"), { target: { value: "photo-new" } });
    expect(comparison.getByAltText("Второй снимок")).toHaveAttribute("src", "/old.jpg");
    fireEvent.click(archiveButtons[0]);
    const viewer = screen.getByRole("dialog");
    expect(within(viewer).getByText("Листья были поникшими")).toBeVisible();
    expect(within(viewer).getByText("48%")).toBeVisible();

    fireEvent.click(within(viewer).getByRole("button", { name: "Следующий снимок" }));
    expect(within(viewer).getByText("Появился новый лист")).toBeVisible();
    expect(within(viewer).getByText("58%")).toBeVisible();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("PlantGuard workflow", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:preview"),
      revokeObjectURL: vi.fn(),
    });
  });

  it("starts with private profile onboarding", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "Понимайте свои растения" })).toBeVisible();
    expect(screen.getByLabelText("Как к вам обращаться")).toBeVisible();
    expect(screen.getByLabelText("Электронная почта")).toBeVisible();
    expect(screen.getByLabelText("Пароль")).toBeVisible();
    expect(screen.getByText(/фотографии доступны только после входа/i)).toBeVisible();
  });

  it("refreshes the badge on the plant card, pauses while hidden and stops on logout", async () => {
    localStorage.setItem("plantguard_access_token", "session");
    let requests = 0;
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.endsWith("/alerts")) {
        requests++;
        return json(requests === 1 ? [] : [{ id: "new-alert", acknowledged_at: null }]);
      }
      if (url.endsWith("/plants")) return json([plant]);
      if (url.endsWith("/history")) return json(emptyHistory);
      return json(emptySchedule);
    }));
    vi.useFakeTimers();
    try {
      await act(async () => { render(<App />); });
      const nav = within(screen.getByRole("navigation", { name: "Основная навигация" }));
      expect(nav.getByRole("button", { name: "Уведомления" })).toBeVisible();
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      expect(nav.getByRole("button", { name: /Уведомления.*1/ })).toBeVisible();
      hidden.mockReturnValue(true);
      fireEvent(document, new Event("visibilitychange"));
      await act(async () => { await vi.advanceTimersByTimeAsync(90_000); });
      expect(requests).toBe(2);
      hidden.mockReturnValue(false);
      await act(async () => { fireEvent(document, new Event("visibilitychange")); });
      expect(requests).toBe(3);
      fireEvent.click(screen.getByRole("button", { name: "Выйти" }));
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(requests).toBe(3);
    } finally {
      vi.useRealTimers();
      hidden.mockRestore();
    }
  });

  it("updates the watering deadline after recording care and lets the owner disable it", async () => {
    localStorage.setItem("plantguard_access_token", "session");
    let watered = false;
    let days: number | null = null;
    let rejectSave = true;
    const fetchMock = vi.fn((url: string, options?: RequestInit) => {
      if (url.endsWith("/alerts")) return json([]);
      if (url.endsWith("/plants")) return json([plant]);
      if (url.endsWith("/care-schedule")) {
        if (options?.method === "PUT") {
          if (rejectSave) { rejectSave = false; return json({}, false); }
          days = JSON.parse(String(options.body)).watering_days;
        }
        return json({ ...emptySchedule, watering_days: days,
          watering_due_at: days ? (watered ? "2099-01-01T12:00:00Z" : "2020-01-01T12:00:00Z") : null });
      }
      const event = { id: "water", plant_id: plant.id, action_type: "watered", notes: "",
        created_at: "2026-11-28T12:00:00Z", performed_at: "2026-11-28T12:00:00Z" };
      if (url.endsWith("/history")) return json({ ...emptyHistory, care_events: watered ? [event] : [] });
      if (url.endsWith("/care-events")) { watered = true; return json(event); }
      throw new Error(url);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);
    const panel = within(await screen.findByRole("region", { name: "Расписание ухода" }));
    fireEvent.click(await panel.findByRole("button", { name: "Настроить интервалы" }));
    const input = panel.getByLabelText("Полив, дней");
    fireEvent.change(input, { target: { value: "366" } });
    expect(input).toBeInvalid();
    fireEvent.change(input, { target: { value: "7" } });
    fireEvent.click(panel.getByText("Сохранить интервалы"));
    expect(await panel.findByRole("alert")).toHaveTextContent("Не удалось сохранить");
    expect(input).toHaveValue(7);
    fireEvent.click(panel.getByText("Сохранить интервалы"));
    await panel.findByText(/Пора полить/);
    fireEvent.click(panel.getByRole("button", { name: "Полито" }));
    expect(await panel.findByText(/Следующий срок/)).toHaveTextContent("2099");
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/plants/${plant.id}/care-events`,
      expect.objectContaining({ method: "POST", body: JSON.stringify({ action_type: "watered", notes: null }) }));
    fireEvent.click(panel.getByText("Настроить интервалы"));
    fireEvent.change(panel.getByLabelText("Полив, дней"), { target: { value: "" } });
    fireEvent.click(panel.getByText("Сохранить интервалы"));
    await waitFor(() => expect(panel.queryByText("Полито")).toBeNull());
  });

  it("shows the unread count and acknowledges an alert from mobile navigation", async () => {
    localStorage.setItem("plantguard_access_token", "secret-token");
    const alert = {
      id: "alert-1", plant_id: plant.id, alert_code: "humidity_too_low", severity: "critical",
      occurred_at: "2026-11-27T09:00:00Z", acknowledged_at: null as string | null,
    };
    let fail = true;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.endsWith("/alerts")) return json([{ ...alert }]);
      if (path.endsWith("/care-schedule")) return json(emptySchedule);
      if (path.endsWith("/plants")) return json([plant]);
      if (path.endsWith("/history")) return json(emptyHistory);
      if (path.endsWith("/alerts/alert-1/acknowledge") && init?.method === "POST") {
        if (fail) { fail = false; return json({}, false); }
        alert.acknowledged_at = "2026-11-28T10:00:00Z";
        return json({ ...alert });
      }
      throw new Error(path);
    }));
    render(<App />);
    const mobile = within(screen.getByRole("navigation", { name: "Мобильная навигация" }));
    fireEvent.click(await mobile.findByRole("button", { name: /Уведомления.*1/ }));
    expect(await screen.findByText("Низкая влажность")).toBeVisible();
    const read = screen.getByRole("button", { name: "Отметить прочитанным" });
    expect(read).toHaveClass("button-mint");
    await waitFor(() => expect(read).toBeEnabled());
    fireEvent.click(read);
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось отметить");
    fireEvent.click(read);
    expect(await screen.findByText("Прочитано")).toBeVisible();
    expect(mobile.getByRole("button", { name: "Уведомления" })).toBeVisible();
    fireEvent.click(mobile.getByRole("button", { name: "Главная" }));
    expect(await screen.findByRole("heading", { name: plant.nickname })).toBeVisible();
  });

  it("connects today's care and an unread warning to its historical chart point", async () => {
    localStorage.setItem("plantguard_access_token", "session");
    const reading = { id: "old", plant_id: plant.id, humidity_pct: 8, temperature_c: null, occurred_at: "2024-01-01T12:00:00Z" };
    const alert = { id: "a", plant_id: plant.id, alert_code: "humidity_too_low", severity: "critical", occurred_at: reading.occurred_at, reading };
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      const path = String(input);
      if (path.endsWith("/alerts")) return json([alert]);
      if (path.endsWith("/plants")) return json([plant]);
      if (path.endsWith("/history")) return json(emptyHistory);
      if (path.endsWith("/care-schedule")) return json({ ...emptySchedule, watering_due_at: reading.occurred_at });
      if (path.endsWith("/environment-readings")) return json([]);
      throw new Error(path);
    }));
    render(<App />);
    const nav = within(screen.getByRole("navigation", { name: "Мобильная навигация" }));
    fireEvent.click(nav.getByText("Сегодня"));
    expect(await screen.findByText("Полить")).toBeVisible();
    fireEvent.click(screen.getByText("Непрочитанные: 1"));
    expect(await screen.findByText("8 %")).toBeVisible();
    fireEvent.click(screen.getByText("Показать на графике"));
    expect(await screen.findByLabelText("Замер из уведомления")).toBeVisible();
    expect(screen.getByLabelText("Показатель на графике")).toHaveValue("humidity_pct");
  });

  it("registers a profile and offers to create the first plant", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const path = String(input);
      if (path.endsWith("/api/v1/users")) {
        return json({
          ...plant,
          id: "user-1",
          email: "katya@example.com",
          display_name: "Екатерина",
          access_token: "secret-token",
          token_type: "bearer",
        });
      }
      if (path.endsWith("/api/v1/plants")) return json([]);
      return json({ detail: "unexpected" }, false);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    fireEvent.change(screen.getByLabelText("Как к вам обращаться"), { target: { value: "Екатерина" } });
    fireEvent.change(screen.getByLabelText("Электронная почта"), { target: { value: "katya@example.com" } });
    fireEvent.change(screen.getByLabelText("Пароль"), { target: { value: "safe-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Начать наблюдение" }));

    expect(await screen.findByRole("heading", { name: "Начнём с вашей зелёной коллекции" })).toBeVisible();
    expect(localStorage.getItem("plantguard_access_token")).toBe("secret-token");
  });

  it("renders structured validation errors as readable text", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({
      detail: [{ loc: ["body", "email"], msg: "некорректный адрес", type: "value_error" }],
    }, false)));
    render(<App />);

    fireEvent.change(screen.getByLabelText("Как к вам обращаться"), { target: { value: "Екатерина" } });
    fireEvent.change(screen.getByLabelText("Электронная почта"), { target: { value: "wrong@example.com" } });
    fireEvent.change(screen.getByLabelText("Пароль"), { target: { value: "safe-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Начать наблюдение" }));

    expect(await screen.findByText("email: некорректный адрес")).toBeVisible();
    expect(screen.queryByText(/object Object/)).not.toBeInTheDocument();
  });

  it("creates the first plant and supports a clean sign out", async () => {
    localStorage.setItem("plantguard_access_token", "secret-token");
    const created = { ...plant, id: "created-plant", nickname: "Калатея" };
    const createdHistory = { ...emptyHistory, plant: created };
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.endsWith("/api/v1/plants") && !init?.method) return json([]);
      if (path.endsWith("/api/v1/plants") && init?.method === "POST") return json(created);
      if (path.endsWith(`/api/v1/plants/${created.id}/history`)) return json(createdHistory);
      return json({ detail: "unexpected" }, false);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Начнём с вашей зелёной коллекции" })).toBeVisible();
    fireEvent.change(screen.getByLabelText("Название растения"), { target: { value: "Калатея" } });
    fireEvent.click(screen.getAllByRole("button", { name: /добавить растение/i }).at(-1)!);

    expect(await screen.findByRole("heading", { name: "Калатея" })).toBeVisible();
    expect(localStorage.getItem("plantguard_selected_plant")).toBe(created.id);
    fireEvent.click(screen.getByRole("button", { name: "Выйти" }));
    expect(screen.getByRole("heading", { name: "Понимайте свои растения" })).toBeVisible();
    expect(localStorage.getItem("plantguard_access_token")).toBeNull();
  });

  it("signs an existing user in and restores the plant list", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const path = String(input);
      if (path.endsWith("/api/v1/sessions")) return json({
        id: "user-1",
        email: "katya@example.com",
        display_name: "Екатерина",
        created_at: "2026-11-23T10:00:00Z",
        access_token: "new-secret-token",
        token_type: "bearer",
      });
      if (path.endsWith("/api/v1/plants")) return json([]);
      return json({ detail: "unexpected" }, false);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /^Войти$/ }));
    fireEvent.change(screen.getByLabelText("Электронная почта"), { target: { value: "katya@example.com" } });
    fireEvent.change(screen.getByLabelText("Пароль"), { target: { value: "safe-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Войти в профиль" }));

    expect(await screen.findByRole("heading", { name: "Начнём с вашей зелёной коллекции" })).toBeVisible();
    expect(localStorage.getItem("plantguard_access_token")).toBe("new-secret-token");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/sessions",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ email: "katya@example.com", password: "safe-password" }),
      }),
    );
  });

  it("requests observation dynamics with the API method expected by the server", async () => {
    const fetchMock = vi.fn(() => json({}));
    vi.stubGlobal("fetch", fetchMock);

    await loadDynamics("secret-token", "plant-1", "current-1", "reference-1");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/plants/plant-1/observations/current-1/dynamics/reference-1",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it.each([true, false])("saves the observation and resolves suggestions (confirm=%s)", async (accept) => {
    localStorage.setItem("plantguard_access_token", "secret-token");
    let history: PlantHistory = emptyHistory;
    const observation = {
      id: "observation-1",
      plant_id: plant.id,
      description: "Край листа пожелтел",
      humidity_pct: 52,
      temperature_c: 23,
      observed_at: "2026-11-23T12:00:00Z",
      created_at: "2026-11-23T12:00:00Z",
      photos: [{
        id: "photo-1",
        storage_key: "photo.jpg",
        original_filename: "leaf.jpg",
        media_type: "image/jpeg",
        size_bytes: 100,
        checksum_sha256: "a".repeat(64),
        read_url: "/photo.jpg",
      }],
    };
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.endsWith("/api/v1/plants") && !init?.method) return json([plant]);
      if (path.endsWith(`/api/v1/plants/${plant.id}/history`)) return json(history);
      if (path.endsWith(`/api/v1/plants/${plant.id}/observations`) && init?.method === "POST") {
        expect((init.body as FormData).has("humidity_pct")).toBe(false);
        expect((init.body as FormData).has("temperature_c")).toBe(false);
        history = { ...emptyHistory, observations: [observation] };
        return json(observation);
      }
      if (path.endsWith("/identify")) return json({
        observation_id: observation.id,
        candidates: [{
          species_code: "monstera_deliciosa",
          scientific_name: "Monstera deliciosa",
          common_name: "Монстера деликатесная",
          confidence: .91,
        }, {
          species_code: "epipremnum_aureum",
          scientific_name: "Epipremnum aureum",
          common_name: "Эпипремнум золотистый",
          confidence: .06,
        }],
        recognized: accept,
        needs_review: !accept,
        model_version: "test",
      });
      if (path.endsWith("/assess")) return json({
        assessment_id: "assessment-1",
        observation_id: observation.id,
        status: "succeeded",
        risk_level: "medium",
        requires_species_confirmation: true,
        requires_more_data: false,
        conflicting_evidence: false,
        missing_inputs: [],
        evidence: [{ code: "leaf-yellowing", confidence: .9, source: "image:test" }],
        recommended_actions: ["Проверить влажность субстрата и состояние дренажа"],
        explanation: "Есть признаки, которым стоит уделить внимание. Заметно пожелтение листа.",
        explanation_source: "deterministic",
        policy_version: "2.0",
        model_version: "test",
      });
      if (path.endsWith(`/species-suggestion?observation_id=${observation.id}`) && init?.method === "DELETE") return json(plant);
      if (path.endsWith("/species") && init?.method === "PATCH") {
        const confirmed = {
          ...plant,
          species_scientific_name: "Monstera deliciosa",
          species_common_name: "Монстера деликатесная",
          species_status: "confirmed" as const,
        };
        history = { ...history, plant: confirmed };
        return json(confirmed);
      }
      if (path.endsWith("/care-events") && init?.method === "POST") return json({
        id: "care-1",
        plant_id: plant.id,
        action_type: "watered",
        notes: "Полив 200 мл",
        performed_at: "2026-11-23T13:00:00Z",
        created_at: "2026-11-23T13:00:00Z",
      });
      return json({ detail: "unexpected" }, false);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Монстера у окна" })).toBeVisible();
    fireEvent.click(screen.getAllByRole("button", { name: /новое наблюдение/i })[0]);
    const file = new File(["image"], "leaf.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText(/добавьте фотографию листа/i), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText("Что изменилось?"), { target: { value: "Край листа пожелтел" } });
    expect(screen.getByRole("button", { name: "Сохранить и оценить" })).toBeEnabled();
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(8));
    expect(await screen.findByText(/заметно пожелтение листа/i)).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Это оно" })).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(screen.queryByText("91%")).toBeNull();
    if (accept) {
      fireEvent.click(screen.getAllByRole("button", { name: "Это оно" })[0]);
      expect(await screen.findByText("подтверждён")).toBeVisible();
    } else {
      expect(screen.getByText("Не удалось уверенно определить вид")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Ни один не подходит" }));
      await waitFor(() => expect(screen.queryByText("Ни один не подходит")).toBeNull());
      expect(fetchMock).toHaveBeenCalledWith(`/api/v1/plants/${plant.id}/species-suggestion?observation_id=${observation.id}`, expect.objectContaining({ method: "DELETE" }));
      expect(screen.getByRole("button", { name: "Попробовать другое фото" })).toBeVisible();
    }
    fireEvent.change(screen.getByLabelText("Комментарий"), { target: { value: "Полив 200 мл" } });
    fireEvent.click(screen.getByRole("button", { name: "Добавить в историю" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/plants/${plant.id}/care-events`,
      expect.objectContaining({ method: "POST" }),
    ));
  });

  it("keeps a saved observation visible when one analysis provider fails", async () => {
    localStorage.setItem("plantguard_access_token", "secret-token");
    let history: PlantHistory = emptyHistory;
    const saved = observation("saved", "2026-11-24T12:00:00Z", "Лист поник");
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path.endsWith("/care-schedule")) return json(emptySchedule);
      if (path.endsWith("/api/v1/plants") && !init?.method) return json([plant]);
      if (path.endsWith(`/api/v1/plants/${plant.id}/history`)) return json(history);
      if (path.endsWith(`/api/v1/plants/${plant.id}/observations`) && init?.method === "POST") {
        history = { ...emptyHistory, observations: [saved] };
        return json(saved);
      }
      if (path.endsWith("/identify")) return json({ detail: "Сервис распознавания временно недоступен" }, false);
      if (path.endsWith("/assess")) return json({
        assessment_id: "assessment-saved",
        observation_id: saved.id,
        status: "needs_review",
        risk_level: "unknown",
        requires_species_confirmation: true,
        requires_more_data: true,
        conflicting_evidence: false,
        missing_inputs: ["species_confirmation"],
        evidence: [],
        recommended_actions: ["Добавьте описание изменений"],
        explanation: "Наблюдение сохранено, но данных пока недостаточно.",
        explanation_source: "deterministic",
        policy_version: "2.0",
        model_version: "test",
      });
      return json({ detail: "unexpected" }, false);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    expect(await screen.findByRole("heading", { name: plant.nickname })).toBeVisible();
    fireEvent.click(screen.getAllByRole("button", { name: /новое наблюдение/i })[0]);
    fireEvent.change(screen.getByLabelText(/добавьте фотографию листа/i), {
      target: { files: [new File(["image"], "leaf.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);

    expect(await screen.findByText("Наблюдение сохранено, но данных пока недостаточно.")).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent(/наблюдение сохранено.*сервис распознавания/i);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Лист поник")).toBeVisible();
  });

  it("offers a retry instead of an empty page when history fails", async () => {
    localStorage.setItem("plantguard_access_token", "secret-token");
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      if (String(input).endsWith("/plants")) return json([plant]);
      if (String(input).endsWith("/alerts")) return json([]);
      return json({ detail: "История недоступна" }, false, 503);
    }));
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("История недоступна");
    expect(screen.getByRole("button", { name: "Повторить" })).toBeVisible();
  });

  it("discards analysis that finishes after the owner has switched plants", async () => {
    localStorage.setItem("plantguard_access_token", "secret-token");
    const second = { ...plant, id: "other", nickname: "Фикус" };
    const saved = observation("saved", "2026-11-24T12:00:00Z", "Поник лист");
    let finish!: (response: Response) => void;
    const analysis = new Promise<Response>(resolve => { finish = resolve; });
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const path = String(input);
      if (path.endsWith("/plants")) return json([plant, second]);
      if (path.endsWith("/alerts")) return json([]);
      if (path.endsWith("/care-schedule")) return json(emptySchedule);
      if (path.endsWith(`/${plant.id}/history`)) return json(emptyHistory);
      if (path.endsWith(`/${second.id}/history`)) return json({ ...emptyHistory, plant: second });
      if (path.endsWith("/observations")) return json(saved);
      if (path.endsWith("/assess")) return analysis;
      return json({ detail: "Ошибка анализа первого растения" }, false);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);
    await screen.findByRole("heading", { name: plant.nickname });
    fireEvent.click(screen.getAllByRole("button", { name: /новое наблюдение/i })[0]);
    fireEvent.change(screen.getByLabelText(/добавьте фотографию листа/i), {
      target: { files: [new File(["image"], "leaf.jpg", { type: "image/jpeg" })] },
    });
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: second.nickname }));
    await screen.findByRole("heading", { name: second.nickname });
    await act(async () => finish(await json({ detail: "Ошибка анализа" }, false)));
    expect(screen.getByRole("heading", { name: second.nickname })).toBeVisible();
    expect(screen.queryByText(/Ошибка анализа/)).toBeNull();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith(`/${plant.id}/history`))).toHaveLength(1);
  });

  it("ignores a stale history response after switching plants", async () => {
    localStorage.setItem("plantguard_access_token", "secret-token");
    const secondPlant = { ...plant, id: "plant-2", nickname: "Калатея" };
    const secondHistory = { ...emptyHistory, plant: secondPlant };
    let resolveFirstHistory!: (response: Response) => void;
    const firstHistory = new Promise<Response>((resolve) => { resolveFirstHistory = resolve; });
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const path = String(input);
      if (path.endsWith("/api/v1/plants")) return json([plant, secondPlant]);
      if (path.endsWith(`/api/v1/plants/${plant.id}/history`)) return firstHistory;
      if (path.endsWith(`/api/v1/plants/${secondPlant.id}/history`)) return json(secondHistory);
      return json({ detail: "unexpected" }, false);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: secondPlant.nickname }));
    expect(await screen.findByRole("heading", { name: secondPlant.nickname })).toBeVisible();

    resolveFirstHistory({
      ok: true,
      status: 200,
      json: () => Promise.resolve(emptyHistory),
    } as Response);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));

    expect(screen.getByRole("heading", { name: secondPlant.nickname })).toBeVisible();
    expect(screen.queryByRole("heading", { name: plant.nickname })).not.toBeInTheDocument();
  });

  it("clears an expired local session instead of leaving a blank workspace", async () => {
    localStorage.setItem("plantguard_access_token", "expired-token");
    vi.stubGlobal("fetch", vi.fn(() => json({ detail: "Недействительный токен" }, false, 401)));

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Понимайте свои растения" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("Сессия истекла");
    expect(localStorage.getItem("plantguard_access_token")).toBeNull();
  });
});
