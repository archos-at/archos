import { call } from "codemode:tools";

const MAX_IN_FLIGHT = 24;

let inFlight = 0;
const waiting = [];

async function freeSlot() {
  if (inFlight < MAX_IN_FLIGHT) inFlight += 1;
  else await new Promise((resolve) => waiting.push(resolve));
}

function release() {
  const next = waiting.shift();
  if (next) next();
  else inFlight -= 1;
}

export async function callTool(name, args = {}) {
  await freeSlot();
  try {
    return await call(String(name), args ?? {});
  } finally {
    release();
  }
}

export const tools = new Proxy(Object.freeze({}), {
  get(_, name) {
    if (typeof name !== "string" || name === "then") return undefined;
    return (args) => callTool(name, args);
  },
});

export default tools;
