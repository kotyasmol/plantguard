import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test("owner assesses a plant twice and sees the change over time", async ({ page }) => {
  const photo = resolve("apps/web/public/plant-background.jpg");
  await page.goto("/");
  await page.getByLabel("Как к вам обращаться").fill("Владелец растения");
  await page.getByLabel("Электронная почта").fill(`browser-${randomUUID()}@example.com`);
  await page.getByLabel("Пароль", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Начать наблюдение" }).click();

  await page.getByLabel("Название растения").fill("Папоротник");
  await page.getByRole("main").getByRole("button", { name: "Добавить растение" }).click();
  await expect(page.getByRole("heading", { name: "Папоротник" })).toBeVisible();

  for (const description of ["Первое наблюдение", "Повторное наблюдение"]) {
    const retry = description === "Повторное наблюдение";
    let upload: string | { name: string; mimeType: string; buffer: Buffer } = photo;
    if (retry) {
      await page.reload();
      await page.getByRole("button", { name: "Ни один не подходит" }).click();
      const retake = page.getByRole("button", { name: "Попробовать другое фото" });
      await expect(retake).toBeVisible();
      await page.reload();
      await expect(retake).toBeVisible();
      await expect(page.getByRole("button", { name: "Это оно" })).toHaveCount(0);
      const thumbnail = page.locator(".photo-progress-item img").first();
      upload = { name: "leaf-detail.png", mimeType: "image/png", buffer: await thumbnail.screenshot() };
      await retake.click();
    } else {
      await page.getByRole("button", { name: "Новое наблюдение", exact: true }).click();
    }
    const dialog = page.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles(upload);
    await dialog.getByLabel("Что изменилось?").fill(description);
    const assessment = page.waitForResponse(response =>
      response.request().method() === "POST" && response.url().endsWith("/assess"));
    await dialog.getByRole("button", { name: "Сохранить и оценить" }).click();
    expect((await assessment).ok()).toBe(true);
    await expect(page.locator(".assessment-copy")).toHaveText(/\S/);
    await expect(page.getByText(description, { exact: true }).first()).toBeVisible();
    if (!retry) {
      await expect(page.getByText("PlantGuard MLP · локально")).toBeVisible();
    }
  }

  await page.getByRole("button", { name: "Это оно" }).first().click();
  await expect(page.getByText("подтверждён", { exact: true })).toBeVisible();
  await expect(page.getByText("Динамика", { exact: true })).toBeVisible();
  await expect(page.getByText("2 снимка", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Сравнить снимки" }).click();
  const comparison = page.getByRole("region", { name: "Сравнение снимков" });
  await expect(comparison.getByRole("img", { name: "Первый снимок" })).toBeVisible();
  await comparison.getByRole("slider").fill("75");
  await expect(comparison.getByRole("img", { name: "Первый снимок" })).toHaveCSS("clip-path", "inset(0px 25% 0px 0px)");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Папоротник" })).toBeVisible();
  await expect(page.getByText("подтверждён", { exact: true })).toBeVisible();
  await expect(page.getByText("2 снимка", { exact: true })).toBeVisible();
  await expect(page.locator(".assessment-copy")).toHaveText(/\S/);
  await page.getByText("Как получена оценка").click();
  await expect(page.getByText(/Версия правил/)).toBeVisible();
  await expect(page.getByText(/Объяснение —/)).toBeVisible();
  const token = await page.evaluate(() => localStorage.getItem("plantguard_access_token"));
  await page.request.delete("/api/v1/users/me", { headers: { Authorization: `Bearer ${token}` } });
});
