import { LIMITS, WORKSPACE_ROOT } from "../limits.js";

const ORIGIN = "http://tool-relay";
const FILES_ANSWER_TYPE = "application/x-tool-files";
const FILES_ROOT = `${WORKSPACE_ROOT}/files`;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function fileName(name) {
  const last = String(name ?? "").split(/[/\\]/).pop().replace(/[\x00-\x1f]/g, "").trim();
  const bytes = encoder.encode(last);
  const short = bytes.length <= 200 ? last : decoder.decode(bytes.subarray(bytes.length - 200)).replace(/^\ufffd+/, "");
  return short === "" || short === "." || short === ".." ? "file" : short;
}

/** Writes what a call answered to disk and resolves the call with where each file is. */
async function keptFiles(body, folder, keep) {
  const bytes = new Uint8Array(body);
  const headLength = new DataView(body).getUint32(0);
  const { value, files } = JSON.parse(decoder.decode(bytes.subarray(4, 4 + headLength)));
  let at = 4 + headLength;
  const taken = new Set();
  const placed = [];
  for (const { name, mimeType, size } of files) {
    let kept = fileName(name);
    for (let n = 2; taken.has(kept); n += 1) kept = `${n}-${fileName(name)}`;
    taken.add(kept);
    const path = `${folder}/${kept}`;
    await keep(path, bytes.slice(at, at + size), mimeType);
    at += size;
    placed.push({ path, name, mimeType, size });
  }
  return { ...value, files: placed };
}

export function toolsHost(env, allowed, keep) {
  const names = new Set(allowed);
  const state = { calls: 0 };

  async function call([name, args]) {
    const tool = String(name);
    if (names.size === 0) {
      throw new Error("This run can call no tools: the agent started it without any. Call the tool directly instead of from the script.");
    }
    if (!names.has(tool)) throw new Error(`This run cannot call "${tool}". It can call: ${[...names].join(", ")}.`);
    if (state.calls >= LIMITS.maxToolCalls) {
      throw new Error(`A run may call tools at most ${LIMITS.maxToolCalls} times. Ask more broadly per call, or finish the rest in a second run.`);
    }
    const body = JSON.stringify({ name: tool, args: args ?? {} });
    if (body === undefined || encoder.encode(body).byteLength > LIMITS.maxToolArgsBytes) {
      throw new Error(`The arguments for ${tool} must be plain JSON of at most ${LIMITS.maxToolArgsBytes} bytes.`);
    }
    state.calls += 1;
    const folder = `${FILES_ROOT}/${state.calls}`;
    const response = await env.TOOL_RELAY.fetch(`${ORIGIN}/call`, { method: "POST", headers: { "content-type": "application/json" }, body });
    if (response.headers.get("content-type") === FILES_ANSWER_TYPE) return keptFiles(await response.arrayBuffer(), folder, keep);
    const answer = await response.json().catch(() => null);
    if (!response.ok || answer === null || typeof answer !== "object") {
      throw new Error(answer?.error ?? `The call to ${tool} did not come back (${response.status}).`);
    }
    if (answer.ok !== true) throw new Error(`${tool}: ${String(answer.error ?? "the tool failed")}`);
    return answer.value ?? null;
  }

  return { state, module: { call } };
}
