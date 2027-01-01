import { startContainer } from "../../browser-renderer/test/container.mjs";
import { startProcess } from "../../browser-renderer/test/process.mjs";

export async function startBrowserRenderer({ sessions = 2 } = {}) {
  const start = process.env.BROWSER_RENDERER_CHROME ? startProcess : startContainer;
  const renderer = await start({ sessions });
  return {
    addr: renderer.addr,
    logs: renderer.logs,
    stop: renderer.stop,
  };
}
