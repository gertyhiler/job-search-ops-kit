import { it, expect, vi } from "vitest";
import { scrapeHhVacancies } from "../packages/browser/src/hh-search.ts";
import {
  launchContext,
  closeQuietly,
} from "../packages/browser/src/browser.ts";
import { HH } from "../packages/browser/src/selectors.ts";
import { searchStrategySchema } from "@job-search/core";
vi.mock("../packages/browser/src/browser.ts", () => ({
  launchContext: vi.fn(),
  closeQuietly: vi.fn(),
}));
it.each([
  ["VPN мешает работе сайта", "", "", /blocked access/],
  ["", "Я не использую VPN", "", /blocked access/],
  ["", "", "VPN мешает работе сайта", /blocked access/],
  ["", "", HH.captchaText[0], /captcha detected/],
  ["", "", "", /451/],
] as const)(
  "diagnoses the home, search and HTTP 451 pages (%s, %s, %s)",
  async (home, probe, retry, error) => {
    const pages = [home, probe, retry];
    let body = "";
    const page = {
      goto: vi.fn(async () => {
        body = pages.shift() ?? "";
      }),
      locator: () => ({ innerText: async () => body, count: async () => 0 }),
      context: () => ({
        cookies: async () => [
          { name: HH.authCookieName, value: "test" },
          { name: HH.authRoleCookieName, value: HH.authApplicantRole },
        ],
      }),
    };
    const get = vi.fn(async () => ({
      ok: () => false,
      status: () => 451,
      statusText: () => "Unavailable",
    }));
    const browser = {};
    vi.mocked(launchContext).mockResolvedValueOnce({
      browser,
      context: { newPage: async () => page, request: { get } },
    } as any);
    await expect(
      scrapeHhVacancies({
        storageStatePath: "package.json",
        strategy: searchStrategySchema.parse({
          queries: ["React"],
          areas: [113],
        }),
        since: null,
      }),
    ).rejects.toThrow(error);
    expect(get).toHaveBeenCalledTimes(home || probe ? 0 : 1);
    expect(closeQuietly).toHaveBeenCalledWith(browser);
  },
);
