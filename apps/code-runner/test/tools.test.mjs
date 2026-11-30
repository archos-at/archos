import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startRunner } from "./harness.mjs";

let runner;
before(async () => {
  runner = await startRunner({ slots: 2 });
});
after(async () => {
  await runner?.stop();
});

const rooms = { Erdgeschoss: [{ name: "Wohnen", area: 32.4 }, { name: "Bad", area: 4.1 }], Obergeschoss: [{ name: "Zimmer", area: 9.8 }] };

test("a run calls a tool per storey and computes on the data", async () => {
  const { http, body, calls } = await runner.runWithTools(
    {
      tools: ["ifc_query"],
      source: `import tools from "agent-tools";
        export default async () => {
          const storeys = ["Erdgeschoss", "Obergeschoss"];
          const answers = await Promise.all(storeys.map((storey) => tools.ifc_query({ operation: "schedule", storey })));
          return answers.flatMap((answer) => answer.data.rooms).filter((room) => room.area < 10).map((room) => room.name);
        };`,
    },
    async (call) => ({ ok: true, value: { text: "ok", data: { rooms: rooms[call.args.storey] } } }),
  );
  assert.equal(http, 200);
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value.sort(), ["Bad", "Zimmer"]);
  assert.deepEqual(calls.map((call) => call.name), ["ifc_query", "ifc_query"]);
});

test("a tool's refusal is a thrown error the script can catch", async () => {
  const { body } = await runner.runWithTools(
    {
      tools: ["ifc_query"],
      source: `import { callTool } from "agent-tools";
        export default async () => { try { await callTool("ifc_query", {}); return "no"; } catch (error) { return error.message; } };`,
    },
    async () => ({ ok: false, error: "operation is required" }),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.match(body.value, /ifc_query: operation is required/);
});

test("a tool the run was not started with is refused without reaching the caller", async () => {
  const { body, calls } = await runner.runWithTools(
    {
      tools: ["ifc_query"],
      source: `import tools from "agent-tools";
        export default async () => tools.execute({ code: "" }).catch((error) => error.message);`,
    },
    async () => ({ ok: true, value: null }),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.match(body.value, /cannot call "execute"/);
  assert.equal(calls.length, 0);
});

test("a run calls tools at most 50 times", async () => {
  const { body, calls } = await runner.runWithTools(
    {
      tools: ["ifc_measure"],
      source: `import tools from "agent-tools";
        export default async () => {
          let done = 0;
          try { for (;;) { await tools.ifc_measure({}); done += 1; } } catch (error) { return { done, message: error.message }; }
        };`,
    },
    async () => ({ ok: true, value: { text: "", data: null } }),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.equal(body.value.done, 50);
  assert.match(body.value.message, /at most 50 times/);
  assert.equal(calls.length, 50);
});

test("a plain POST run that imports the tools gets a clear refusal", async () => {
  const { body } = await runner.run({
    source: `import tools from "agent-tools";
      export default async () => tools.ifc_query({}).catch((error) => error.message);`,
  });
  assert.equal(body.status, "ok", body.stderr);
  assert.match(body.value, /can call no tools/);
});

test("a caller that goes away stops the run and the slot serves the next run", async () => {
  const { http } = await runner.runWithTools(
    { tools: ["ifc_query"], source: `import tools from "agent-tools"; export default async () => tools.ifc_query({});` },
    async () => "close",
  );
  assert.equal(http, null);
  const { body } = await runner.runWhenFree({ source: "export default () => 42" });
  assert.equal(body.status, "ok", body.stderr);
  assert.equal(body.value, 42);
});

test("a malformed first message is a 400 result", async () => {
  const result = await new Promise((resolve) => {
    const ws = new WebSocket(`${runner.url.replace("http", "ws")}/run`);
    ws.addEventListener("open", () => ws.send(JSON.stringify({ source: "export default () => 1" })));
    ws.addEventListener("message", (event) => resolve(JSON.parse(event.data)));
  });
  assert.equal(result.type, "result");
  assert.equal(result.status, 400);
});
