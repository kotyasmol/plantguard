import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a manual reading reaches the owner through Kafka and ksqlDB", async ({ page, request }) => {
  test.skip(process.env.PLANTGUARD_STREAMS_E2E !== "1", "Requires the full Compose stack");
  const account = await request.post("/api/v1/users", {
    data: { display_name: "Владелец", email: `alerts-${randomUUID()}@example.com`, password: randomUUID() },
  });
  expect(account.status()).toBe(201);
  const token = (await account.json()).access_token;
  const headers = { Authorization: `Bearer ${token}` };
  try {
    const plant = await request.post("/api/v1/plants", { headers, data: { nickname: "Толстянка" } });
    expect(plant.status()).toBe(201);
    await page.addInitScript(value => localStorage.setItem("plantguard_access_token", value), token);
    await page.goto("/");
    await page.getByText("Показания среды", { exact: true }).click();
    await page.getByLabel("Влажность, %").fill("8");
    await page.getByRole("button", { name: "Сохранить показания" }).click();
    await expect(page.getByRole("cell", { name: "8", exact: true })).toBeVisible();
    const alerts = page.getByRole("button", { name: /Уведомления/ });
    await alerts.click();
    await expect(page.getByText("Низкая влажность")).toBeVisible({ timeout: 75_000 });
    await expect(page.getByText("8 %", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Отметить прочитанным" }).click();
    await expect(page.getByText("Прочитано")).toBeVisible();
    await page.getByRole("button", { name: "Показать на графике" }).click();
    await expect(page.getByRole("img", { name: "График влажности" })).toBeVisible();
    await page.reload();
    await alerts.click();
    await expect(page.getByText("Прочитано")).toBeVisible();
  } finally {
    await request.delete("/api/v1/users/me", { headers });
  }
});
