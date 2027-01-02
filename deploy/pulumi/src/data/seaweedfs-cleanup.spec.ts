import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FILE_STORE_CLEANUP, fileStoreCleanupScript } from "./seaweedfs-cleanup";

const WGET = `#!/usr/bin/env bash
if [ -n "$DOWN" ]; then echo "wget: can't connect to remote host: Connection refused" >&2; exit 1; fi
url="\${@: -1}"
dir="$STORE/\${url#http://filer:8888/}"
dir="\${dir%%/\\?*}"
last="\${url##*lastFileName=}"
if [ ! -d "$dir" ]; then echo "wget: server returned error: HTTP/1.1 404 Not Found" >&2; exit 1; fi
case "$*" in *"-O /dev/null"*) exit 0 ;; esac
shown=0
for entry in "$dir"/*; do
  [ -e "$entry" ] && [[ "\${entry##*/}" > "$last" ]] || continue
  if [ "$shown" = 2 ]; then printf '"ShouldDisplayLoadMore":true'; exit 0; fi
  printf '{"FullPath":"%s","Mtime":"%s"}' "\${entry#"$STORE"}" "$(date -u -r "$entry" +%Y-%m-%dT%H:%M:%SZ)"
  shown=$((shown + 1))
done
`;
const WEED = `#!/usr/bin/env bash
while read -r line; do
  echo "$line" >> "$STORE/../commands"
  case "$line" in
    "$BROKEN"*) echo "> $SAYS" ;;
    "fs.rm -rf "*) for path in \${line#fs.rm -rf }; do [ -n "$STUCK" ] || rm -rf "$STORE$path"; done ;;
  esac
done
`;

describe("the file store's nightly clean-up", () => {
  let root: string;
  const store = () => join(root, "store");
  const AGES = [400, 31, 30, 1, 0];
  const day = (daysAgo: number): string => {
    const [y, m, d] = new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10).split("-");
    return `${FILE_STORE_CLEANUP.rawFiles}/otel/grid-oib/${y}/${m}/${d}`;
  };
  const score = (daysAgo: number): string => `${FILE_STORE_CLEANUP.rawFiles}/grid-oib/score/score-${daysAgo}`;
  const put = (path: string, daysAgo = 0) => {
    mkdirSync(join(store(), path), { recursive: true });
    const at = Date.now() / 1000 - daysAgo * 86_400;
    utimesSync(join(store(), path), at, at);
  };
  const kept = (of: (age: number) => string) => AGES.filter((age) => existsSync(join(store(), of(age))));
  const run = (env: Record<string, string> = {}) =>
    spawnSync("bash", ["-c", fileStoreCleanupScript()], {
      encoding: "utf8",
      env: {
        PATH: `${join(root, "bin")}:${process.env.PATH}`,
        STORE: store(),
        STUCK: "",
        DOWN: "",
        BROKEN: "nothing",
        SAYS: "error: no such thing",
        MASTER: "master:9333",
        FILER: "filer:8888",
        RAW_FILES: FILE_STORE_CLEANUP.rawFiles,
        RETENTION_DAYS: "30",
        PAUSE_SECONDS: "0",
        UPLOAD_AGE: FILE_STORE_CLEANUP.abandonedUploadAge,
        ...env,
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

  it("deletes raw traces and ratings past the retention, over several pages, and nothing else", () => {
    for (const age of AGES) put(`${day(age)}/00`);
    for (const age of AGES) put(score(age), age);
    put("/buckets/grid-documents/2020/01/01", 400);

    expect(run()).toMatchObject({ status: 0 });

    expect(readFileSync(join(root, "commands"), "utf8")).toContain("s3.clean.uploads -timeAgo 24h\n");
    expect(kept(day)).toEqual([30, 1, 0]);
    expect(kept(score)).toEqual([30, 1, 0]);
    expect(existsSync(join(store(), "buckets/grid-documents/2020/01/01"))).toBe(true);
  });

  it.each([
    ["an expired day is still there afterwards", { STUCK: "yes" }, "FAILED: still there"],
    ["the store cannot be reached", { DOWN: "yes" }, "FAILED: wget: can't connect"],
    ["the store refuses to delete", { BROKEN: "fs.rm" }, "error: no such thing"],
  ])("fails when %s, so the failed job is reported", (_when, env, said) => {
    put(day(40));
    expect(run(env)).toMatchObject({ status: 1, stdout: expect.stringContaining(said) });
  });

  it.each(["error: no such thing", "failed cleanup uploads for bucket b: timeout"])(
    "still deletes the raw files, then fails, when clearing uploads says %s",
    (said) => {
      put(day(40));
      expect(run({ BROKEN: "s3.clean.uploads", SAYS: said })).toMatchObject({
        status: 1,
        stdout: expect.stringContaining("FAILED: abandoned uploads"),
      });
      expect(existsSync(join(store(), day(40)))).toBe(false);
    },
  );

  it("fails on a stack without traces when clearing uploads fails", () => {
    expect(run({ BROKEN: "s3.clean.uploads" })).toMatchObject({ status: 1 });
  });

  it("succeeds on a stack that has no traces yet", () => {
    expect(run()).toMatchObject({ status: 0 });
  });
});
