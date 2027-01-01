import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../src/server.mjs", import.meta.url));

export async function startProcess({ sessions = 2 } = {}) {
  const work = await mkdtemp(join(tmpdir(), "browser-renderer-"));
  const child = spawn(process.execPath, [SERVER], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: "0",
      BROWSER_RENDERER_CHROME: process.env.BROWSER_RENDERER_CHROME,
      BROWSER_RENDERER_SESSIONS: String(sessions),
      BROWSER_RENDERER_WORK_DIR: work,
    },
  });
  const exited = new Promise((resolve) => child.once("close", resolve));
  const lines = [];
  let errors = "";
  child.stderr.on("data", (chunk) => {
    errors = (errors + chunk).slice(-2000);
  });
  const stop = async () => {
    child.kill("SIGTERM");
    await exited;
    await rm(work, { recursive: true, force: true });
  };
  const listening = new Promise((resolve, reject) => {
    createInterface({ input: child.stdout }).on("line", (line) => {
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        return;
      }
      lines.push(entry);
      if (entry.message === "browser renderer listening") resolve(entry.port);
    });
    void exited.then(() => reject(new Error(`the browser renderer did not start: ${errors || JSON.stringify(lines.at(-1))}`)));
    setTimeout(() => reject(new Error("the browser renderer did not become ready in 30 s")), 30_000).unref();
  });
  const port = await listening.catch(async (error) => {
    await stop();
    throw error;
  });
  return { addr: `127.0.0.1:${port}`, url: `http://127.0.0.1:${port}`, logs: async () => [...lines], stop };
}
