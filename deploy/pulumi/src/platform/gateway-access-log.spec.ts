import { describe, expect, it } from "vitest";
import { EDGE_ACCESS_LOG_FIELDS_WITHOUT_QUERY, EDGE_TELEMETRY } from "./gateway";

describe("the edge access log", () => {
  it("logs the path without its query, so an upload link token never lands in a log line", () => {
    expect(EDGE_ACCESS_LOG_FIELDS_WITHOUT_QUERY["x-envoy-origin-path"]).toBe("%REQ_WITHOUT_QUERY(X-ENVOY-ORIGINAL-PATH?:PATH)%");
    for (const operator of Object.values(EDGE_ACCESS_LOG_FIELDS_WITHOUT_QUERY)) {
      expect(operator).not.toMatch(/%REQ\((:PATH|X-ENVOY-ORIGINAL-PATH)/);
      expect(operator).not.toMatch(/%(DOWNSTREAM_)?REQUEST_URI%|%PATH%/);
    }
  });

  it("is the format the EnvoyProxy writes to stdout", () => {
    const [everything] = EDGE_TELEMETRY.accessLog?.settings ?? [];
    expect(everything?.format).toEqual({ type: "JSON", json: EDGE_ACCESS_LOG_FIELDS_WITHOUT_QUERY });
    expect(EDGE_TELEMETRY.accessLog?.settings?.map((setting) => setting.sinks)).toEqual([
      [{ type: "File", file: { path: "/dev/stdout" } }],
      [{ type: "File", file: { path: "/dev/stdout" } }],
    ]);
  });

  it("logs a guest link without its path, which is the token", () => {
    const [everything, guest] = EDGE_TELEMETRY.accessLog?.settings ?? [];
    const isGuestLink = "request.url_path.startsWith('/g/') || request.url_path.startsWith('/api/guest/enter/')";

    expect(everything?.matches).toEqual([`!(${isGuestLink})`]);
    expect(guest?.matches).toEqual([isGuestLink]);
    expect(guest?.format).toEqual({ type: "JSON", json: { ...EDGE_ACCESS_LOG_FIELDS_WITHOUT_QUERY, "x-envoy-origin-path": "[guest link]" } });
  });
});
