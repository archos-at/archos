/** Self-contained: its source text runs inside the script's isolate. */
export function plain(value, holders = []) {
  if (value === null || value === undefined) return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return String(value);
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (typeof value !== "object") return value;
  if (holders.includes(value)) return "[circular]";
  const within = [...holders, value];
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (value instanceof Promise) return "[a promise the script did not await]";
  if (typeof value.toJSON === "function") return plain(value.toJSON(), within);
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return `[${value.byteLength} bytes: write them to a file under /workspace]`;
  if (Array.isArray(value) || value instanceof Set) return Array.from(value, (item) => plain(item, within) ?? null);
  const entries = value instanceof Map ? [...value].map(([key, item]) => [String(key), item]) : Object.entries(value);
  return Object.fromEntries(entries.map(([key, item]) => [key, plain(item, within)]).filter(([, item]) => item !== undefined));
}

const RUNNER = "workspace-runtime-runner.js";
const ENTRY_IMPORT = /await import\("([^"]+)"\)/;

/** Loads the script behind a module that answers its value as plain JSON, so that no returned value ends a run. */
export function withPlainValue(loader) {
  return {
    load(config) {
      const runner = config.modules[RUNNER];
      const entry = ENTRY_IMPORT.exec(runner)?.[1];
      if (entry === undefined) throw new Error("The sandbox's runner imports no script.");
      const answering = `import * as script from ${JSON.stringify(`./${entry}`)};
const plain = ${plain};
export default async (input) => plain(typeof script.default === "function" ? await script.default(input) : script.default);`;
      const modules = { ...config.modules, [RUNNER]: runner.replace(ENTRY_IMPORT, () => 'await import("./plain-answer.js")'), "plain-answer.js": answering };
      return loader.load({ ...config, modules });
    },
  };
}
