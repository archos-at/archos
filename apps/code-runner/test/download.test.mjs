import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { download } from "../build/download.mjs";

async function answering(t, answers) {
  let asked = 0;
  const server = createServer((request, response) => {
    const answer = answers[Math.min(asked, answers.length - 1)];
    asked += 1;
    if (answer === "drop") return request.socket.destroy();
    response.writeHead(answer).end("package");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${server.address().port}/a.tar.gz`, asked: () => asked };
}

test("a dropped connection and a busy registry are asked again", async (t) => {
  const registry = await answering(t, ["drop", 503, 200]);
  assert.equal(String(await download(registry.url, [0, 0, 0])), "package");
  assert.equal(registry.asked(), 3);
});

test("a package that is not there fails at once", async (t) => {
  const registry = await answering(t, [404]);
  await assert.rejects(download(registry.url, [0, 0, 0]), /answered 404/);
  assert.equal(registry.asked(), 1);
});

test("a registry that stays away fails after the last attempt", async (t) => {
  const registry = await answering(t, ["drop"]);
  await assert.rejects(download(registry.url, [0, 0]), /in 3 attempts/);
  assert.equal(registry.asked(), 3);
});
