import { LIMITS } from "../limits.js";

const ORIGIN = "http://tool-relay";
const encoder = new TextEncoder();

export function toolsHost(env, allowed) {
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
    const response = await env.TOOL_RELAY.fetch(`${ORIGIN}/call`, { method: "POST", headers: { "content-type": "application/json" }, body });
    const answer = await response.json().catch(() => null);
    if (!response.ok || answer === null || typeof answer !== "object") {
      throw new Error(answer?.error ?? `The call to ${tool} did not come back (${response.status}).`);
    }
    if (answer.ok !== true) throw new Error(`${tool}: ${String(answer.error ?? "the tool failed")}`);
    return answer.value ?? null;
  }

  return { state, module: { call } };
}
