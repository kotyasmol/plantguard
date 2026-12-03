import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("exports the exact readings shown for a local calendar period", async ({ page, request }, testInfo) => {
  const account = await request.post("/api/v1/users", {
    data: { display_name: "Владелец", email: `history-${randomUUID()}@example.com`, password: randomUUID() },
  });
  expect(account.status()).toBe(201);
  const token = (await account.json()).access_token;
  const headers = { Authorization: `Bearer ${token}` };
  try {
    const plant = await request.post("/api/v1/plants", { headers, data: { nickname: "Алоэ" } });
    expect(plant.status()).toBe(201);
    const id = (await plant.json()).id;
    const saved = await request.post(`/api/v1/plants/${id}/environment-readings`, {
      headers, data: { temperature_c: -0.75, humidity_pct: 0 },
    });
    expect(saved.status()).toBe(201);
    const timestamp = new Date((await saved.json()).occurred_at).toISOString();
    const care = await request.post(`/api/v1/plants/${id}/care-events`, {
      headers, data: { action_type: "watered", performed_at: timestamp, notes: "Полив после замера" },
    });
    expect(care.status()).toBe(201);
    await page.addInitScript(value => localStorage.setItem("plantguard_access_token", value), token);
    await page.goto("/");
    await page.getByText("Показания среды", { exact: true }).click();
    await page.getByRole("combobox", { name: "Период", exact: true }).selectOption("7");
    await expect(page.getByRole("cell", { name: "-0,75" })).toBeVisible();
    const marker = page.getByRole("button", { name: /^Полив ·/ });
    await marker.focus();
    await marker.press("Enter");
    await expect(page.getByRole("status")).toContainText("Полив после замера");
    await marker.click();
    await expect(marker).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "Исправить", exact: true }).click();
    await page.getByLabel("Исправленная влажность, %").fill("50");
    await page.getByLabel("Причина (необязательно)").fill("Опечатка при вводе");
    await page.getByRole("button", { name: "Сохранить исправление" }).click();
    await expect(page.getByRole("cell", { name: "50", exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "Показатель на графике" }).selectOption("humidity_pct");
    await expect(page.getByText("50 %", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Исправить", exact: true }).click();
    await page.getByText("История исправлений (1)").click();
    await expect(page.getByText("Опечатка при вводе")).toBeVisible();
    await page.getByRole("button", { name: "Закрыть исправление" }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Скачать CSV" }).click();
    const path = testInfo.outputPath("readings.csv");
    await (await download).saveAs(path);
expect(await readFile(path, "utf8")).toBe(`\uFEFFВремя (UTC);Температура (°C);Влажность (%)\r\n${timestamp};-0,75;50`);
    await page.getByRole("combobox", { name: "Период", exact: true }).selectOption("custom");
    await page.getByLabel("С даты").fill("2000-01-01");
    await page.getByLabel("По дату").fill("2000-01-01");
    await page.getByRole("button", { name: "Применить даты" }).click();
    await expect(page.getByText("За выбранный период замеров нет.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Скачать CSV" })).toHaveCount(0);
    await expect(marker).toHaveCount(0);
  } finally {
    await request.delete("/api/v1/users/me", { headers });
  }
});
