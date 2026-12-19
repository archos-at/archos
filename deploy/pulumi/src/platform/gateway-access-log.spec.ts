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
    expect(EDGE_TELEMETRY.accessLog?.settings).toEqual([
      { format: { type: "JSON", json: EDGE_ACCESS_LOG_FIELDS_WITHOUT_QUERY }, sinks: [{ type: "File", file: { path: "/dev/stdout" } }] },
    ]);
  });
});
