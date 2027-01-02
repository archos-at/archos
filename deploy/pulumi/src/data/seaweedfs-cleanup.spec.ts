import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FILE_STORE_CLEANUP, fileStoreCleanupScript } from "./seaweedfs-cleanup";

const WGET = `#!/usr/bin/env bash
url="\${@: -1}"
dir="$STORE/\${url#http://filer:8888/}"
dir="\${dir%%/\\?*}"
[ -d "$dir" ] || exit 1
case "$*" in *"-O /dev/null"*) exit 0 ;; esac
for entry in "$dir"/*; do [ -e "$entry" ] && printf '{"FullPath": "%s"}' "\${entry#"$STORE"}"; done
exit 0
`;
const WEED = `#!/usr/bin/env bash
while read -r line; do
  echo "$line" >> "$STORE.commands"
  case "$line" in "fs.rm -rf "*) [ -n "$STUCK" ] || rm -rf "$STORE\${line#fs.rm -rf }" ;; esac
done
`;

describe("the file store's nightly clean-up", () => {
  let root: string;
  const store = () => join(root, "store");
  const day = (daysAgo: number): string => {
    const [y, m, d] = new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10).split("-");
    return `${FILE_STORE_CLEANUP.rawTraceRoot}/grid-oib/${y}/${m}/${d}`;
  };
  const run = (stuck = "") =>
    spawnSync("bash", ["-c", fileStoreCleanupScript()], {
      encoding: "utf8",
      env: {
        PATH: `${join(root, "bin")}:${process.env.PATH}`,
        STORE: store(),
        STUCK: stuck,
        MASTER: "master:9333",
        FILER: "filer:8888",
        RAW_TRACES: FILE_STORE_CLEANUP.rawTraceRoot,
        RETENTION_DAYS: "30",
        PAUSE_SECONDS: "0",
        UPLOAD_AGE: FILE_STORE_CLEANUP.abandonedUploadAge,
      },
    });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "file-store-"));
    mkdirSync(join(root, "bin"));
    mkdirSync(store());
    for (const [name, body] of [["wget", WGET], ["weed", WEED]]) {
      writeFileSync(join(root, "bin", name), body);
      chmodSync(join(root, "bin", name), 0o755);
    }
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("deletes the raw trace days past the retention and nothing else", () => {
    for (const age of [400, 31, 30, 1, 0]) mkdirSync(join(store(), day(age), "00"), { recursive: true });
    mkdirSync(join(store(), "buckets/grid-documents/2020/01/01"), { recursive: true });

    expect(run()).toMatchObject({ status: 0 });

    expect([400, 31, 30, 1, 0].filter((age) => existsSync(join(store(), day(age))))).toEqual([30, 1, 0]);
    expect(existsSync(join(store(), "buckets/grid-documents/2020/01/01"))).toBe(true);
  });

  it("fails when an expired day is still there afterwards, so the failed job is reported", () => {
    mkdirSync(join(store(), day(40)), { recursive: true });
    expect(run("stuck")).toMatchObject({ status: 1, stdout: expect.stringContaining("FAILED: still there") });
  });

  it("clears abandoned uploads on a stack that has no traces yet", () => {
    expect(run()).toMatchObject({ status: 0 });
    expect(readdirSync(root)).toContain("store.commands");
  });
});
