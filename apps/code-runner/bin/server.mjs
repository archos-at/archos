import { createServer } from "node:http";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { WebSocketServer } from "ws";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Slot, collector } from "./slot.mjs";
import { sweep } from "./sweep.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MiB = 1024 * 1024;
const MAX_BODY_BYTES = 72 * MiB;
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 180_000;
const SWEEP_EVERY_MS = 60_000;

const WATCHDOG_GRACE_MS = 10_000;
const BODY_TIMEOUT_MS = 30_000;
const DEFAULT_SLOT_MEMORY_MIB = 768;
const RECYCLE_ABOVE_MIB = 128;
const MEMORY_POLL_MS = 25;
const MAX_TOOL_ARGS_BYTES = 1 * MiB;
const CLOSE_GRACE_MS = 2_000;
const DELIVERY_LIMIT_MS = 30_000;
const MAX_TOOL_RESULT_BYTES = 16 * MiB;
const MAX_TOOL_FILE_BYTES = 50 * MiB;
const MAX_TOOL_ONE_FILE_BYTES = 30 * MiB;
const FILE_FRAME_HEADER = 6;
const FILES_ANSWER_TYPE = "application/x-tool-files";

function log(entry) {
  console.error(JSON.stringify(entry));
}

class RequestRefused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body, type = "application/json") {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  res.writeHead(status, { "content-type": type, "content-length": payload.length });
  res.end(payload);
}

function readBody(req, { timeoutMs, budget }) {
  return new Promise((resolve, reject) => {
    const declared = req.headers["content-length"] === undefined ? null : Number(req.headers["content-length"]);
    let reserved = 0;
    let body = null;
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      budget.release(reserved);
      if (error) {
        req.removeAllListeners("data");
        req.resume();
        reject(error);
      } else resolve(value);
    };
    const timer = setTimeout(() => finish(new RequestRefused(408, `The request body did not arrive within ${timeoutMs} ms.`)), timeoutMs);
    const tooLarge = () => finish(new RequestRefused(400, `The request body exceeds ${MAX_BODY_BYTES} bytes.`));
    if (declared !== null && declared > MAX_BODY_BYTES) return tooLarge();
    if (declared !== null && !budget.take(declared)) return finish(new RequestRefused(503, "busy"));
    reserved = declared ?? 0;
    body = collector(req.headers["content-length"]);
    req.on("data", (chunk) => {
      if (settled) return;
      if (body.size + chunk.length > MAX_BODY_BYTES) return tooLarge();
      if (declared === null) {
        if (!budget.take(chunk.length)) return finish(new RequestRefused(503, "busy"));
        reserved += chunk.length;
      }
      body.add(chunk);
    });
    req.on("end", () => finish(null, body.bytes()));
    req.on("error", (error) => finish(error));
  });
}

function byteBudget(limit) {
  let used = 0;
  return {
    take(bytes) {
      if (used + bytes > limit) return false;
      used += bytes;
      return true;
    },
    release(bytes) {
      used -= bytes;
    },
  };
}

function parseRequest(body) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch (error) {
    throw new RequestRefused(400, `The body is not JSON: ${error.message}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new RequestRefused(400, "The body must be a JSON object.");
  const timeoutMs = parsed.timeoutMs;
  return { timeoutMs: typeof timeoutMs === "number" && timeoutMs > 0 && timeoutMs <= MAX_TIMEOUT_MS ? timeoutMs : DEFAULT_TIMEOUT_MS };
}

function stopped(status, started, stderr, fault) {
  const result = { status, value: null, stdout: "", stderr, files: [], durationMs: Date.now() - started, fault };
  return { status: 200, body: Buffer.from(JSON.stringify(result)) };
}

function watchMemory(slot, limitBytes) {
  let timer;
  const exceeded = new Promise((resolve) => {
    timer = setInterval(() => {
      if ((slot.memoryBytes() ?? 0) > limitBytes) resolve("memory");
    }, MEMORY_POLL_MS);
  });
  return { exceeded, stop: () => clearInterval(timer) };
}

async function runOn(slot, body, deadlineMs, limitBytes, cancelled = new Promise(() => {})) {
  const started = Date.now();
  let timer;
  const watchdog = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), deadlineMs);
  });
  const memory = watchMemory(slot, limitBytes);
  try {
    const answer = await Promise.race([slot.run(body), watchdog, memory.exceeded, cancelled]).catch(async () => ((await slot.diedOfMemory()) ? "memory" : "stopped"));
    if (typeof answer === "object") return { answer, failed: false };
    const limitMiB = Math.round(limitBytes / MiB);
    const messages = {
      timeout: ["timeout", "The run did not stop at its time limit, so its runtime was stopped.\n"],
      memory: ["error", `The run used more memory than allowed (${limitMiB} MiB), so its runtime was stopped.\n`],
      stopped: ["error", "The runtime stopped during the run.\n", "runner"],
      cancelled: ["error", "The caller closed the connection, so the run was stopped.\n"],
    };
    const [status, stderr, fault] = messages[answer];
    log({ message: "run stopped", slot: slot.index, reason: answer });
    return { answer: stopped(status, started, stderr, fault), failed: true };
  } finally {
    clearTimeout(timer);
    memory.stop();
  }
}

function relayAnswer(res, status, body) {
  send(res, status, body);
}

/** The files of one answer as one body: the length of the JSON (4 bytes), the JSON, then the files in its order. */
function filesAnswer(value, files) {
  const head = Buffer.from(JSON.stringify({ value, files: files.map(({ meta, bytes }) => ({ ...meta, size: bytes.length })) }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(head.length);
  return Buffer.concat([length, head, ...files.map((file) => file.bytes)]);
}

function relayCallAnswer(res, answer) {
  if (!answer.files) return relayAnswer(res, 200, answer);
  send(res, 200, filesAnswer(answer.value, answer.files), FILES_ANSWER_TYPE);
}

function serveToolRelay(slot) {
  const relay = createServer((req, res) => {
    if (req.method !== "POST" || req.url !== "/call") return relayAnswer(res, 404, { error: "Not found." });
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_TOOL_ARGS_BYTES) {
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", async () => {
      const call = slot.toolCall;
      if (!call) return relayAnswer(res, 200, { ok: false, error: "This run can call no tools." });
      let request;
      try {
        request = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return relayAnswer(res, 400, { error: "The tool call is not JSON." });
      }
      const answer = await call({ name: String(request?.name ?? ""), args: request?.args ?? {} });
      relayCallAnswer(res, answer);
    });
  });
  return new Promise((resolve, reject) => {
    relay.once("error", reject);
    rm(slot.relaySocket, { force: true })
      .then(() => relay.listen(slot.relaySocket, () => resolve(relay)))
      .catch(reject);
  });
}

function socketCaller(ws, maxResultBytes) {
  const pending = new Map();
  let next = 0;
  let closed = false;
  const arriving = new Map();
  let fileBytes = 0;
  let cancel;
  const cancelled = new Promise((resolve) => {
    cancel = () => resolve("cancelled");
  });
  const takeFrame = (frame) => {
    if (frame.length < FILE_FRAME_HEADER) return;
    const id = frame.readUInt32BE(0);
    if (!pending.has(id)) return;
    const chunk = frame.subarray(FILE_FRAME_HEADER);
    fileBytes += chunk.length;
    if (fileBytes > MAX_TOOL_FILE_BYTES) return;
    const files = arriving.get(id) ?? [];
    arriving.set(id, files);
    (files[frame.readUInt16BE(4)] ??= []).push(chunk);
  };
  const filesOf = (id, metas) => {
    const chunks = arriving.get(id) ?? [];
    const files = metas.map((meta, index) => ({ meta, bytes: Buffer.concat(chunks[index] ?? []) }));
    return files.every(({ meta, bytes }) => bytes.length === meta?.size && bytes.length <= MAX_TOOL_ONE_FILE_BYTES) ? files : null;
  };
  ws.on("message", (data, isBinary) => {
    if (isBinary) return takeFrame(data);
    let message;
    try {
      message = JSON.parse(data.toString("utf8"));
    } catch {
      return;
    }
    if (message?.type !== "tool_result") return;
    const resolve = pending.get(message.id);
    if (!resolve) return;
    pending.delete(message.id);
    if (data.length > maxResultBytes) return resolve({ ok: false, error: `The tool answered more than ${maxResultBytes} bytes. Ask for less per call.` });
    const files = message.ok === true && Array.isArray(message.files) ? filesOf(message.id, message.files) : undefined;
    arriving.delete(message.id);
    if (message.ok !== true) return resolve({ ok: false, error: String(message.error ?? "the tool failed") });
    if (files === null) {
      return resolve({ ok: false, error: `A run reads at most ${MAX_TOOL_ONE_FILE_BYTES} bytes a file and ${MAX_TOOL_FILE_BYTES} of files over all its calls.` });
    }
    resolve({ ok: true, value: message.value ?? null, ...(files ? { files } : {}) });
  });
  ws.on("close", () => {
    closed = true;
    cancel();
    for (const resolve of pending.values()) resolve({ ok: false, error: "The caller went away." });
    pending.clear();
  });
  return {
    cancelled,
    get closed() {
      return closed;
    },
    call({ name, args }) {
      if (closed) return Promise.resolve({ ok: false, error: "The caller went away." });
      next += 1;
      const id = next;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        ws.send(JSON.stringify({ type: "tool_call", id, name, args, takesFiles: true }));
      });
    },
    settle() {
      for (const resolve of pending.values()) resolve({ ok: false, error: "The run ended." });
      pending.clear();
    },
  };
}

function jsonOf(text) {
  try {
    JSON.parse(text);
    return text;
  } catch {
    return JSON.stringify({ error: text.slice(0, 1000) || "The run ended without an answer." });
  }
}

function firstMessage(ws, timeoutMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(null), timeoutMs);
    const finish = (data) => {
      clearTimeout(timer);
      ws.off("message", onMessage);
      ws.off("close", onClose);
      resolve(data);
    };
    const onMessage = (data) => finish(Buffer.isBuffer(data) ? data : Buffer.from(data));
    const onClose = () => finish(null);
    ws.on("message", onMessage);
    ws.on("close", onClose);
  });
}

export async function startServer({
  port,
  host,
  slots: count,
  storage,
  watchdogGraceMs = WATCHDOG_GRACE_MS,
  bodyTimeoutMs = BODY_TIMEOUT_MS,
  slotMemoryMiB = DEFAULT_SLOT_MEMORY_MIB,
  browserAddr,
}) {
  await mkdir(storage, { recursive: true });
  const sockets = await mkdtemp(join(tmpdir(), "code-runner-"));
  const config = join(ROOT, "config.capnp");
  const slots = Array.from({ length: count }, (_, index) => new Slot({ index, root: sockets, config, storageRoot: storage, log, browserAddr }));
  const relays = await Promise.all(slots.map((slot) => serveToolRelay(slot)));
  await Promise.all(slots.map((slot) => slot.start()));
  const limitBytes = slotMemoryMiB * MiB;
  const recycleBytes = RECYCLE_ABOVE_MIB * MiB;
  const budget = byteBudget(2 * MAX_BODY_BYTES);
  const freeSlot = () => slots.find((candidate) => !candidate.busy && candidate.ready);
  const healthy = () => slots.filter((slot) => slot.ready).length >= Math.ceil(count / 2);

  async function restart(slot) {
    await slot.restart().catch(() => undefined);
  }

  async function handleRun(req, res) {
    if (!freeSlot()) return send(res, 503, { error: "busy" });
    let request;
    let body;
    try {
      body = await readBody(req, { timeoutMs: bodyTimeoutMs, budget });
      request = parseRequest(body);
    } catch (error) {
      if (!(error instanceof RequestRefused)) throw error;
      res.once("finish", () => req.destroy());
      return send(res, error.status, { error: error.message });
    }
    const slot = freeSlot();
    if (!slot) return send(res, 503, { error: "busy" });
    slot.busy = true;
    try {
      const outcome = await runOn(slot, body, request.timeoutMs + watchdogGraceMs, limitBytes);
      if (outcome.failed) await restart(slot);
      send(res, outcome.answer.status, outcome.answer.body);
      if (!outcome.failed && (slot.memoryBytes() ?? 0) > (slot.baselineBytes ?? 0) + recycleBytes) await restart(slot);
    } finally {
      slot.busy = false;
    }
  }

  function finishSocket(ws, status, body) {
    if (ws.readyState !== ws.OPEN) return;
    const payload = Buffer.isBuffer(body) ? jsonOf(body.toString("utf8")) : JSON.stringify(body);
    setTimeout(() => ws.terminate(), DELIVERY_LIMIT_MS).unref();
    ws.send(`{"type":"result","status":${status},"body":${payload}}`, () => {
      ws.close(1000);
      setTimeout(() => ws.terminate(), CLOSE_GRACE_MS).unref();
    });
  }

  async function handleSocketRun(ws, received) {
    try {
      const first = await firstMessage(ws, bodyTimeoutMs);
      if (first === null) return finishSocket(ws, 408, { error: `The run did not arrive within ${bodyTimeoutMs} ms.` });
      received();
      let message;
      try {
        message = JSON.parse(first.toString("utf8"));
      } catch (error) {
        return finishSocket(ws, 400, { error: `The run is not JSON: ${error.message}` });
      }
      if (message === null || typeof message !== "object" || message.type !== "run") {
        return finishSocket(ws, 400, { error: 'The first message must be {"type":"run", ...the run}.' });
      }
      const { type: _type, ...run } = message;
      const body = Buffer.from(JSON.stringify(run));
      const request = parseRequest(body);
      const slot = freeSlot();
      if (!slot) return finishSocket(ws, 503, { error: "busy" });
      slot.busy = true;
      const caller = socketCaller(ws, MAX_TOOL_RESULT_BYTES);
      slot.toolCall = (call) => caller.call(call);
      try {
        const outcome = await runOn(slot, body, request.timeoutMs + watchdogGraceMs, limitBytes, caller.cancelled);
        slot.toolCall = null;
        caller.settle();
        if (outcome.failed) await restart(slot);
        finishSocket(ws, outcome.answer.status, outcome.answer.body);
        if (!outcome.failed && (slot.memoryBytes() ?? 0) > (slot.baselineBytes ?? 0) + recycleBytes) await restart(slot);
      } finally {
        slot.toolCall = null;
        slot.busy = false;
      }
    } catch (error) {
      if (!(error instanceof RequestRefused)) throw error;
      finishSocket(ws, error.status, { error: error.message });
    }
  }

  const runSockets = new WebSocketServer({ noServer: true, maxPayload: MAX_BODY_BYTES });

  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://runner");
    if (pathname === "/health") {
      if (req.method !== "GET") return send(res, 405, { error: "Use GET." });
      return healthy() ? send(res, 200, "ok", "text/plain") : send(res, 503, "unavailable", "text/plain");
    }
    if (pathname !== "/run") return send(res, 404, { error: "Not found. POST /run or GET /health." });
    if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
    handleRun(req, res).catch((error) => {
      console.error(JSON.stringify({ message: "run failed", error: String(error) }));
      if (!res.headersSent) send(res, 500, { error: "internal" });
    });
  });
  server.on("upgrade", (req, socket, head) => {
    const { pathname } = new URL(req.url, "http://runner");
    if (pathname !== "/run") return socket.end("HTTP/1.1 404 Not Found\r\nconnection: close\r\ncontent-length: 0\r\n\r\n");
    const busy = 'HTTP/1.1 503 Service Unavailable\r\nconnection: close\r\ncontent-type: application/json\r\ncontent-length: 16\r\n\r\n{"error":"busy"}';
    if (!freeSlot() || !budget.take(MAX_BODY_BYTES)) return socket.end(busy);
    let accepted = false;
    socket.once("close", () => {
      if (!accepted) budget.release(MAX_BODY_BYTES);
    });
    runSockets.handleUpgrade(req, socket, head, (ws) => {
      accepted = true;
      let held = MAX_BODY_BYTES;
      const received = () => {
        budget.release(held - MAX_TOOL_RESULT_BYTES);
        held = MAX_TOOL_RESULT_BYTES;
      };
      ws.once("close", () => {
        budget.release(held);
        held = MAX_TOOL_RESULT_BYTES;
      });
      ws.on("error", () => ws.terminate());
      handleSocketRun(ws, received).catch((error) => {
        console.error(JSON.stringify({ message: "run failed", error: String(error) }));
        finishSocket(ws, 500, { error: "internal" });
      });
    });
  });
  server.headersTimeout = Math.min(bodyTimeoutMs, 60_000);
  server.requestTimeout = bodyTimeoutMs + 1000;
  await new Promise((resolve) => server.listen(port, host, resolve));
  const sweeper = setInterval(() => {
    sweep(storage).catch((error) => console.error(JSON.stringify({ message: "sweep failed", error: String(error) })));
  }, SWEEP_EVERY_MS);

  return {
    port: server.address().port,
    slots,
    async close() {
      clearInterval(sweeper);
      for (const ws of runSockets.clients) ws.terminate();
      await new Promise((resolve) => server.close(resolve));
      await Promise.all(slots.map((slot) => slot.stop()));
      await Promise.all(relays.map((relay) => new Promise((resolve) => relay.close(resolve))));
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await startServer({
    port: Number(process.env.PORT ?? 8080),
    host: process.env.HOST ?? "0.0.0.0",
    slots: Number(process.env.CODE_RUNNER_SLOTS ?? 4),
    slotMemoryMiB: Number(process.env.CODE_RUNNER_SLOT_MEMORY_MIB ?? DEFAULT_SLOT_MEMORY_MIB),
    storage: process.env.CODE_RUNNER_STORAGE_DIR ?? "/run/code-runner/do",
    browserAddr: process.env.BROWSER_RENDERER_ADDR,
  });
  console.log(JSON.stringify({ message: "code runner listening", port: server.port }));
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, async () => {
      await server.close();
      process.exit(0);
    });
  }
}
