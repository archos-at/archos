import { Buffer } from "node:buffer";
import { DurableObject } from "cloudflare:workers";
import { Workspace } from "@cloudflare/computer";
import { CodemodeBackend } from "@cloudflare/computer/backends/codemode";
import { transform } from "sucrase";
import { LIBRARY_MODULES, LIBRARY_SPECIFIERS, TYPST, WASM_MODULES } from "#libraries";
import { browserHost } from "./browser/host.js";
import { toolsHost } from "./tools/host.js";
import TYPST_COMPILER from "./typst-compiler.wasm";
import TYPST_FILES from "./typst-files.bin";
import { LIMITS, WORKSPACE_ROOT } from "./limits.js";
import { BadRequest, parseRunRequest } from "./request.js";
import { isOfficeFile, withoutDirectoryEntries } from "./zip.js";

const MiB = 1024 * 1024;
const SCRIPT_FILE = /\.(c|m)?(j|t)sx?$/;
const BROWSER_MODULE = "cloudflare-puppeteer";
const TOOLS_MODULE = "agent-tools";
const decoder = new TextDecoder();

const quoted = (text, name) => text.includes(`"${name}"`) || text.includes(`'${name}'`) || text.includes(`\`${name}\``);

export function librariesFor(source, files) {
  const texts = [source, ...files.filter((file) => SCRIPT_FILE.test(file.path)).map((file) => decoder.decode(file.bytes))];
  const aliases = Object.entries(LIBRARY_SPECIFIERS);
  const modules = {};
  for (const [name, code] of Object.entries(LIBRARY_MODULES)) {
    const names = [name, ...aliases.filter(([, module]) => module === name).map(([specifier]) => specifier)];
    if (texts.some((text) => names.some((candidate) => quoted(text, candidate)))) modules[name] = code;
  }
  return modules;
}

export function renameSpecifiers(source) {
  let renamed = source;
  for (const [specifier, name] of Object.entries(LIBRARY_SPECIFIERS)) {
    if (specifier === name) continue;
    const escaped = specifier.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    renamed = renamed.replace(new RegExp(`(\\bfrom\\s*|\\bimport\\s*\\(\\s*|\\bimport\\s+)(["'\`])${escaped}\\2`, "g"), `$1$2${name}$2`);
  }
  return renamed;
}

const OWN_TOOLS = /\b(?:const|let|var|function|class)\s+(?:tools\b|\{[^}]*\btools\b[^}]*\}\s*=)/;

export function withTools(source, tools) {
  if (tools.length === 0 || quoted(source, TOOLS_MODULE) || OWN_TOOLS.test(source) || !/\btools\b/.test(source)) return source;
  return `import { tools } from "${TOOLS_MODULE}"; ${source}`;
}

export function importable(file) {
  if (!SCRIPT_FILE.test(file.path)) return file.bytes;
  const text = decoder.decode(file.bytes);
  const renamed = renameSpecifiers(text);
  return renamed === text ? file.bytes : new TextEncoder().encode(renamed);
}

const BINARY_MODULE = "export default null;";

export function withBinaryModules(loader, binaries) {
  if (Object.keys(binaries).length === 0) return loader;
  return {
    load(config) {
      const modules = { ...config.modules };
      for (const [name, module] of Object.entries(binaries)) {
        const stored = Object.keys(modules).find((key) => key === name || key.endsWith(`/${name}`));
        if (stored !== undefined) modules[stored] = module;
      }
      return loader.load({ ...config, modules });
    },
  };
}

const BINARIES = {
  ...WASM_MODULES,
  [TYPST.module]: { [TYPST.compiler]: { wasm: TYPST_COMPILER }, [TYPST.files]: { data: TYPST_FILES } },
};

function binariesFor(modules) {
  const binaries = {};
  for (const [library, files] of Object.entries(BINARIES)) {
    if (!Object.hasOwn(modules, library)) continue;
    for (const [name, module] of Object.entries(files)) {
      modules[name] = BINARY_MODULE;
      binaries[name] = module;
    }
  }
  return binaries;
}

function hostModules(modules, browser, tools) {
  return {
    ...modules,
    ...(modules[BROWSER_MODULE] ? { "codemode:browser": browser.module } : {}),
    ...(modules[TOOLS_MODULE] ? { "codemode:tools": tools.module } : {}),
  };
}

function backend(env, modules, browser, tools) {
  const binaries = binariesFor(modules);
  return new CodemodeBackend({
    loader: withBinaryModules(env.LOADER, binaries),
    globalOutbound: null,
    modules: hostModules(modules, browser, tools),
    defaultTimeoutMs: LIMITS.defaultTimeoutMs,
    maxTimeoutMs: LIMITS.maxTimeoutMs,
    maxCpuMs: LIMITS.maxTimeoutMs,
    maxSourceBytes: 32 * MiB,
    maxInputBytes: LIMITS.maxInputBytes,
    maxResultBytes: LIMITS.maxValueBytes,
    maxStdioBytes: 1 * MiB,
    maxCapabilityBytes: LIMITS.maxInputBytes,
    maxCapabilityRequestBytes: LIMITS.maxInputBytes + LIMITS.maxOutputBytes,
    maxCapabilityResponseBytes: LIMITS.maxInputBytes + LIMITS.maxOutputBytes,
    maxCapabilityCalls: 4096,
    maxHostCallMs: LIMITS.maxTimeoutMs,
    keepAliveIntervalMs: 0,
  });
}

function json(status, body) {
  return Response.json(body, { status });
}

function truncate(text, limit = LIMITS.maxStdioBytes) {
  const value = text ?? "";
  const bytes = new TextEncoder().encode(value);
  if (bytes.byteLength <= limit) return value;
  const marker = "\n...[truncated]";
  return decoder.decode(bytes.subarray(0, limit - marker.length)).replace(/\ufffd$/, "") + marker;
}

function keepTail(text, limit) {
  const bytes = new TextEncoder().encode(text);
  if (bytes.byteLength <= limit) return text;
  const marker = "[truncated]...\n";
  return marker + decoder.decode(bytes.subarray(bytes.byteLength - (limit - marker.length))).replace(/^\ufffd/, "");
}

async function sha256(bytes) {
  return Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
}

const VALUE_NOT_JSON = /Workspace code inputs and results (must be JSON-compatible values|must use plain objects)/;
const VALUE_HINT =
  "The returned value must be plain JSON: no undefined in an array (exceljs row.values and getSheetValues leave holes for empty cells), no Date, Decimal, Map, Set or other class instance. Map holes to null, dates to ISO strings, decimals with toNumber(), Maps with Object.fromEntries and Sets with Array.from.";

const FILE_CALL_NOT_THERE =
  /\b\w+Sync\b.*(is not a function|is not defined)|does not provide an export named '\w+Sync'|Module "fs(\/promises)?" is not configured|require is not defined/;
const FILE_HINT =
  'Files are read with async calls only, imported as `import { readFile, writeFile, readdir } from "node:fs/promises"`: there is no readFileSync, no require and no bare "fs". `await readFile(path)` answers a Uint8Array.';

function explainedStderr(stderr) {
  const text = stderr ?? "";
  if (FILE_CALL_NOT_THERE.test(text)) return keepTail(`${text.trimEnd()}\n${FILE_HINT}\n`, LIMITS.maxStdioBytes);
  if (!VALUE_NOT_JSON.test(text)) return truncate(text);
  const hint = `\n${VALUE_HINT}\n`;
  const log = text.split(VALUE_HINT).join("").trimEnd();
  return keepTail(log, LIMITS.maxStdioBytes - new TextEncoder().encode(hint).byteLength) + hint;
}

function stripTypes(source) {
  return transform(source, { transforms: ["typescript"], disableESTransforms: true }).code;
}

function statusOf(result) {
  if (result.status === "completed" && result.exitCode === 0) return "ok";
  if (/execution timed out|exceeded (its )?CPU|CPU time limit/i.test(String(result.stderr))) return "timeout";
  return "error";
}

const REFUSED_BEFORE_RUNNING = /is not configured for the codemode backend|but no default|^Workspace (code|runtime|capability) .*(exceeds|must|cannot)/;

function ofTheSource(error) {
  return error?.name === "SyntaxError" || REFUSED_BEFORE_RUNNING.test(String(error?.message));
}

export class Runner extends DurableObject {
  async fetch(request) {
    let run;
    try {
      const asked = parseRunRequest(await request.json());
      run = { ...asked, source: withTools(asked.source, asked.tools) };
    } catch (error) {
      if (error instanceof BadRequest || error instanceof SyntaxError) return json(400, { error: error.message });
      throw error;
    }
    const started = Date.now();
    const browser = browserHost(this.env);
    const fetched = new Map();
    const tools = toolsHost(this.env, run.tools, async (path, bytes, mimeType) => {
      await ws.fs.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
      await ws.fs.writeFile(path, bytes);
      fetched.set(path, { hash: await sha256(bytes), mimeType });
    });
    const ws = new Workspace({ storage: this.ctx.storage, backends: [backend(this.env, librariesFor(run.source, run.files), browser, tools)] });
    try {
      await ws.ready();
      const result = await runIn(ws.stub(), run, fetched);
      if (browser.state.busy && result.status === "error") return json(503, { error: "busy" });
      return json(200, { ...result, durationMs: Date.now() - started });
    } finally {
      browser.closeAll();
      await ws.close().catch(() => undefined);
      await this.ctx.storage.deleteAll();
    }
  }
}

async function runIn(ws, run, fetched) {
  const sent = new Map();
  await ws.fs.mkdir(WORKSPACE_ROOT, { recursive: true });
  for (const file of run.files) {
    const bytes = importable(file);
    await ws.fs.mkdir(file.path.slice(0, file.path.lastIndexOf("/")), { recursive: true });
    await ws.fs.writeFile(file.path, bytes);
    sent.set(file.path, await sha256(bytes));
  }
  const outcome = await execute(ws, run);
  const collected = await collectChanged(ws, sent, fetched, stringsIn(outcome.value)).catch((error) => ({
    fault: error?.code === "ENOENT" ? undefined : "runner",
    error: `The files under ${WORKSPACE_ROOT}/ could not be read after the run: ${error instanceof Error ? error.message : String(error)}`,
  }));
  if (collected.error) {
    const stderr = explainedStderr(`${outcome.stderr}${outcome.stderr ? "\n" : ""}${collected.error}`);
    return { ...outcome, status: "error", stderr, files: [], fault: collected.fault ?? outcome.fault };
  }
  return { ...outcome, files: collected.files, deleted: collected.deleted };
}

async function execute(ws, run) {
  const failed = { status: "error", value: null, stdout: "" };
  let source;
  try {
    source = renameSpecifiers(run.language === "ts" ? stripTypes(run.source) : run.source);
  } catch (error) {
    return { ...failed, stderr: truncate(`TypeScript: ${error.message}`) };
  }
  let started = false;
  try {
    const handle = await ws.runtime.exec(source, {
      backend: "codemode",
      encoding: "utf8",
      input: run.input,
      timeoutMs: run.timeoutMs,
    });
    started = true;
    const result = await handle.result();
    return {
      status: statusOf(result),
      value: result.value === undefined ? null : result.value,
      stdout: truncate(result.stdout),
      stderr: explainedStderr(result.stderr),
    };
  } catch (error) {
    const fault = started || !ofTheSource(error) ? "runner" : undefined;
    return { ...failed, stderr: explainedStderr(error instanceof Error ? error.message : String(error)), fault };
  }
}

/** Every string the returned value holds: a picture the script returns by its path is one it wants seen. */
function stringsIn(value, found = new Set()) {
  if (typeof value === "string") found.add(value);
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) stringsIn(item, found);
  return found;
}

const PICTURE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

const outputFile = (path, bytes) => ({ path, base64: Buffer.from(bytes).toString("base64"), size: bytes.byteLength });

/** What the script wrote comes first; a returned picture a call answered rides along only while there is room. */
async function collectChanged(ws, sent, fetched, returned) {
  const entries = await ws.fs.find(WORKSPACE_ROOT, "**", { limit: LIMITS.maxEntries + 1 });
  if (entries.length > LIMITS.maxEntries) return { error: `The run left more than ${LIMITS.maxEntries} entries under ${WORKSPACE_ROOT}/.` };
  const files = [];
  const pictures = [];
  const present = new Set();
  let total = 0;
  for (const entry of entries) {
    if (entry.type !== "file") continue;
    const path = entry.path.startsWith("/") ? entry.path : `${WORKSPACE_ROOT}/${entry.path}`;
    present.add(path);
    const stored = new Uint8Array(await new Response(await ws.fs.readFile(path)).arrayBuffer());
    if ((sent.get(path) ?? fetched.get(path)?.hash) === (await sha256(stored))) {
      const mimeType = fetched.get(path)?.mimeType;
      if (PICTURE_TYPES.has(mimeType) && returned.has(path)) pictures.push({ path, bytes: stored, mimeType });
      continue;
    }
    const bytes = isOfficeFile(path) ? withoutDirectoryEntries(stored) : stored;
    total += bytes.byteLength;
    if (total > LIMITS.maxOutputBytes) {
      return { error: `The files the run wrote exceed ${LIMITS.maxOutputBytes} bytes; none are returned.` };
    }
    files.push(outputFile(path, bytes));
  }
  for (const { path, bytes, mimeType } of pictures) {
    if (total + bytes.byteLength > LIMITS.maxOutputBytes) continue;
    total += bytes.byteLength;
    files.push({ ...outputFile(path, bytes), fetched: true, mimeType });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const deleted = [...sent.keys()].filter((path) => !present.has(path)).sort();
  return { files, deleted };
}
