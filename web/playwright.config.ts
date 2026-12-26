import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: "line",
  use: { baseURL: process.env.BASE_URL ?? "http://127.0.0.1:8080", channel: "chrome", contextOptions: { reducedMotion: "reduce" }, trace: "retain-on-failure" },
});
