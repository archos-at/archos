import { call } from "codemode:tools";

export async function callTool(name, args = {}) {
  return call(String(name), args ?? {});
}

export const tools = new Proxy(Object.freeze({}), {
  get(_, name) {
    if (typeof name !== "string" || name === "then") return undefined;
    return (args) => callTool(name, args);
  },
});

export default tools;
