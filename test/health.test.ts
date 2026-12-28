import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

interface HealthReport {
  status: string;
  environment: string;
  commit: string;
  version: { id: string; deployedAt: string };
}

describe("GET /api/health", () => {
  it("reports that the app is up, with its environment, the commit it was built from and its version", async () => {
    const response = await exports.default.fetch("https://hiking.test/api/health");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const report = await response.json<HealthReport>();
    expect(report.status).toBe("ok");
    expect(report.environment).toBe("production");
    expect(report.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(report.version).toHaveProperty("id");
  });
});
