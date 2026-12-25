import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import WS from "ws";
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

test("a script that imports nothing still has tools", async () => {
  const { body, calls } = await runner.runWithTools(
    { tools: ["ifc_query"], source: "export default async () => (await tools.ifc_query({ storey: 1 })).found;" },
    async () => ({ ok: true, value: { found: 7 } }),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.equal(body.value, 7);
  assert.equal(calls.length, 1);
});

test("a script with its own tools keeps them", async () => {
  const { body } = await runner.runWithTools(
    { tools: ["ifc_query"], source: 'const tools = ["Hammer"]; export default async () => tools[0];' },
    async () => ({ ok: true, value: null }),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.equal(body.value, "Hammer");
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

test("all 50 calls may be sent off together", async () => {
  let open = 0;
  let most = 0;
  const { body } = await runner.runWithTools(
    {
      tools: ["ifc_query"],
      source: `import tools from "agent-tools";
        export default async () => {
          const answers = await Promise.allSettled(Array.from({ length: 50 }, (_, at) => tools.ifc_query({ at })));
          return answers.map((answer) => answer.value ?? String(answer.reason));
        };`,
    },
    async (call) => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 20));
      open -= 1;
      return call.args.at === 7 ? { ok: false, error: "refused" } : { ok: true, value: call.args.at };
    },
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, Array.from({ length: 50 }, (_, at) => (at === 7 ? "Error: ifc_query: refused" : at)));
  assert.ok(most > 1, "side by side");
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
  assert.match(body.value.message, /A run may call tools at most 50 times/);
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

test("a caller that goes away stops the run and its slot restarts for the next run", async () => {
  const single = await startRunner({ slots: 1 });
  try {
    const before = single.slots[0].pid;
    const { http } = await single.runWithTools(
      { tools: ["ifc_query"], source: `import tools from "agent-tools"; export default async () => tools.ifc_query({});` },
      async () => "close",
    );
    assert.equal(http, null);
    const { body } = await single.runWhenFree({ source: "export default () => 42" });
    assert.equal(body.status, "ok", body.stderr);
    assert.equal(body.value, 42);
    assert.notEqual(single.slots[0].pid, before, "the cancelled run's workerd was replaced");
  } finally {
    await single.stop();
  }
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

test("an invalid frame closes that connection and leaves the runner serving", async () => {
  const { connect } = await import("node:net");
  const port = new URL(runner.url).port;
  await new Promise((resolve) => {
    const socket = connect(Number(port), "127.0.0.1", () => {
      socket.write(
        "GET /run HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
          "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
      );
      setTimeout(() => socket.write(Buffer.from([0x8f, 0x80, 0, 0, 0, 0])), 100);
    });
    socket.on("close", resolve);
    socket.on("error", resolve);
    setTimeout(() => socket.destroy(), 2000);
  });
  const { body } = await runner.runWhenFree({ source: "export default () => 7" });
  assert.equal(body.value, 7);
  const again = await runner.runWithTools({ tools: ["ifc_query"], source: "export default () => 8" }, async () => ({ ok: true }));
  assert.equal(again.body.value, 8);
});

function rawUpgrade(url) {
  return new Promise((resolve, reject) => {
    import("node:net").then(({ connect }) => {
      const { port } = new URL(url);
      const socket = connect(Number(port), "127.0.0.1", () => {
        socket.write(
          "GET /run HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
        );
      });
      socket.once("data", (chunk) => resolve({ socket, status: chunk.toString("latin1").split(" ")[1] }));
      socket.on("error", reject);
    }, reject);
  });
}

test("a caller that leaves a message unfinished and never closes holds its budget until the socket is gone", async () => {
  const held = await startRunner({ slots: 1, bodyTimeoutMs: 300 });
  try {
    const unfinished = Buffer.from([0x01, 0x85, 0, 0, 0, 0, ...Buffer.from("hello")]);
    const first = await rawUpgrade(held.url);
    const second = await rawUpgrade(held.url);
    assert.deepEqual([first.status, second.status], ["101", "101"]);
    first.socket.write(unfinished);
    second.socket.write(unfinished);
    assert.equal((await rawUpgrade(held.url)).status, "503", "two unfinished messages hold the whole receive budget");
    await new Promise((resolve) => setTimeout(resolve, 900));
    assert.equal(
      (await rawUpgrade(held.url)).status,
      "503",
      "after the timeout answer, the budget stays held while the callers leave the close unanswered",
    );
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    const { body } = await held.runWithTools({ tools: ["ifc_query"], source: "export default () => 9" }, async () => ({ ok: true }));
    assert.equal(body.value, 9, "the budget comes back once the server has terminated both sockets");
  } finally {
    await held.stop();
  }
});

const waiting = "import tools from \"agent-tools\"; export default async () => (await tools.ifc_query({})).found;";

test("two runs that wait on a tool leave the other slots free for other callers", async () => {
  const shared = await startRunner({ slots: 4 });
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let reached = 0;
  const answer = async () => {
    reached += 1;
    await held;
    return { ok: true, value: { found: 7 } };
  };
  try {
    const long = [1, 2].map(() => shared.runWithTools({ tools: ["ifc_query"], source: waiting }, answer));
    while (reached < 2) await new Promise((resolve) => setTimeout(resolve, 20));
    const plain = await shared.run({ source: "export default () => 1" });
    assert.equal(plain.http, 200, JSON.stringify(plain.body));
    const third = await shared.runWithTools({ tools: ["ifc_query"], source: "export default () => 3" }, answer);
    assert.equal(third.body.value, 3);
    release();
    for (const { body } of await Promise.all(long)) assert.equal(body.value, 7);
  } finally {
    release();
    await shared.stop();
  }
});

test("a caller that is slow to read still gets the whole result", async () => {
  const source = `import fs from "node:fs/promises"; import tools from "agent-tools";
    export default async () => { await tools.ifc_query({}); await fs.writeFile("/workspace/big.bin", new Uint8Array(20 * 1024 * 1024)); return 1; };`;
  const socket = new WS(`${runner.url.replace("http", "ws")}/run`, { maxPayload: 64 * 1024 * 1024 });
  const result = await new Promise((resolve, reject) => {
    socket.on("open", () => socket.send(JSON.stringify({ type: "run", tools: ["ifc_query"], source })));
    socket.on("message", (data) => {
      const message = JSON.parse(String(data));
      if (message.type === "result") return resolve(message);
      socket.send(JSON.stringify({ type: "tool_result", id: message.id, ok: true, value: 1 }));
      setTimeout(() => socket.pause(), 20);
      setTimeout(() => socket.resume(), 5_000);
    });
    socket.on("close", (code) => reject(new Error(`closed with ${code} before the result`)));
  });
  assert.equal(result.body.files[0].size, 20 * 1024 * 1024);
});

test("a run that removes its own folder answers as an error the script made", async () => {
  const { http, body } = await runner.runWithTools(
    {
      tools: ["ifc_query"],
      source: `import fs from "node:fs/promises"; import tools from "agent-tools";
        export default async () => { await tools.ifc_query({}); await fs.rm("/workspace", { recursive: true, force: true }); return 1; };`,
    },
    async () => ({ ok: true, value: 1 }),
  );
  assert.equal(http, 200);
  assert.equal(body.status, "error");
  assert.match(body.stderr, /could not be read after the run/);
  assert.equal(body.fault, undefined);
});

test("a tool error that says timed out is an error, not the run's own time limit", async () => {
  const { body } = await runner.runWithTools({ tools: ["ifc_query"], source: waiting }, async () => ({ ok: false, error: "the search timed out" }));
  assert.equal(body.status, "error");
});

const answeredFiles = (files) => async () => ({ ok: true, value: {}, files });

test("files a call answers are on disk, and come back only when the script changed them", async () => {
  const bytes = Buffer.alloc(3 * 1024 * 1024, 7);
  const { body } = await runner.runWithTools(
    {
      tools: ["document_get"],
      source: `import { tools } from "agent-tools";
        import { readFile, writeFile } from "node:fs/promises";
        export default async () => {
          const [a, b] = await Promise.all([tools.document_get({}), tools.document_get({})]);
          const [first] = a.files;
          await writeFile(b.files[0].path, "changed");
          return { paths: [first.path, b.files[0].path], name: first.name, size: (await readFile(first.path)).length };
        };`,
    },
    answeredFiles([{ name: "../Plan ü.pdf", mimeType: "application/pdf", bytes }]),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, { paths: ["/workspace/files/1/Plan ü.pdf", "/workspace/files/2/Plan ü.pdf"], name: "../Plan ü.pdf", size: bytes.length });
  assert.deepEqual(body.files.map((file) => file.path), ["/workspace/files/2/Plan ü.pdf"]);
  assert.deepEqual(body.deleted, []);
});

test("files past what a run takes are refused in the script", async () => {
  const { body } = await runner.runWithTools(
    {
      tools: ["document_get"],
      source: `import { tools } from "agent-tools";
        export default async () => {
          await tools.document_get({});
          return tools.document_get({}).catch((error) => error.message);
        };`,
    },
    answeredFiles([{ name: "gross.bin", mimeType: "application/octet-stream", bytes: Buffer.alloc(30 * 1024 * 1024, 1) }]),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.match(body.value, /document_get: A run reads at most/);
});

const MiB = 1024 * 1024;

test("a file at the cap is read whole, and one above it is refused", async () => {
  const { body } = await runner.runWithTools(
    {
      tools: ["document_get"],
      source: `import { tools } from "agent-tools";
        import { readFile } from "node:fs/promises";
        export default async () => (await readFile((await tools.document_get({})).files[0].path)).byteLength;`,
    },
    answeredFiles([{ name: "plan.pdf", mimeType: "application/pdf", bytes: Buffer.alloc(30 * MiB, 7) }]),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.equal(body.value, 30 * MiB);

  const above = await runner.runWithTools(
    {
      tools: ["document_get"],
      source: `import { tools } from "agent-tools";
        export default async () => tools.document_get({}).catch((error) => error.message);`,
    },
    answeredFiles([{ name: "plan.pdf", mimeType: "application/pdf", bytes: Buffer.alloc(30 * MiB + 1, 7) }]),
  );
  assert.match(above.body.value, /document_get: A run reads at most/);
});

test("names that still collide after numbering do not overwrite each other", async () => {
  const { body } = await runner.runWithTools(
    {
      tools: ["document_get"],
      source: `import { tools } from "agent-tools";
        import { readFile } from "node:fs/promises";
        export default async () => Promise.all((await tools.document_get({})).files.map(async (file) => String.fromCharCode(...(await readFile(file.path)))));`,
    },
    answeredFiles(["a", "3-a", "a"].map((name, at) => ({ name, mimeType: "text/plain", bytes: Buffer.from(String(at)) }))),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.value, ["0", "1", "2"]);
});

test("a picture a call answered comes back when the returned value names it, and not otherwise", async () => {
  const picture = answeredFiles([{ name: "page.png", mimeType: "image/png", bytes: Buffer.from("png") }]);
  const look = (returned) => ({
    tools: ["document_look"],
    source: `import { tools } from "agent-tools";
      export default async () => { const look = await tools.document_look({}); return ${returned}; };`,
  });
  const named = await runner.runWithTools(look("look"), picture);
  assert.deepEqual(named.body.files.map((file) => [file.path, file.fetched]), [["/workspace/files/1/page.png", true]]);
  const unnamed = await runner.runWithTools(look("look.files.length"), picture);
  assert.deepEqual(unnamed.body.files, []);
});

test("a picture of a call is one by the type the call declared, not by its name", async () => {
  const { body } = await runner.runWithTools(
    { tools: ["document_get"], source: 'import { tools } from "agent-tools"; export default async () => tools.document_get({});' },
    answeredFiles([
      { name: "scan", mimeType: "image/png", bytes: Buffer.from("png") },
      { name: "notes.png", mimeType: "text/plain", bytes: Buffer.from("text") },
    ]),
  );
  assert.deepEqual(body.files.map((file) => [file.path, file.mimeType]), [["/workspace/files/1/scan", "image/png"]]);
});

test("a returned picture of a call never costs the script its own files", async () => {
  const { body } = await runner.runWithTools(
    {
      tools: ["document_get"],
      source: `import { tools } from "agent-tools";
        import { writeFile } from "node:fs/promises";
        export default async () => { const got = await tools.document_get({}); await writeFile("/workspace/out.bin", new Uint8Array(30 * 1024 * 1024)); return got; };`,
    },
    answeredFiles([{ name: "plan.png", mimeType: "image/png", bytes: Buffer.alloc(25 * MiB, 7) }]),
  );
  assert.equal(body.status, "ok", body.stderr);
  assert.deepEqual(body.files.map((file) => file.path), ["/workspace/out.bin"]);
});

test("an uncaught refusal is in stderr with the tool's name", async () => {
  const { body } = await runner.runWithTools(
    { tools: ["ifc_query"], source: 'export default async () => { console.error("noted"); await tools.ifc_query({}); };' },
    async () => ({ ok: false, error: "operation is required\nSend: {}" }),
  );
  assert.ok(body.stderr.trimEnd().endsWith("ifc_query: operation is required\nSend: {}"), body.stderr);
});

test("a file call the sandbox lacks is refused with the one that works", async () => {
  const { body } = await runner.runWithTools(
    { tools: [], source: `import fs from "node:fs"; export default async () => fs.readFileSync("/workspace/a");` },
    async () => ({ ok: true }),
  );
  assert.equal(body.status, "error");
  assert.match(body.stderr, /await readFile\(path\)/);
});
