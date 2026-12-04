import fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { availablePort } from "../../src/authoring/browserSession.mjs";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function visit({ executable, url, screenshot, save = false, node, timeoutMs = 45e3 }, owners = { availablePort, spawn, mkdtemp: fs.mkdtemp.bind(fs) }) {
  const profile = await owners.mkdtemp(path.join(tmpdir(), "map-acceptance-"));
  let child, socket;
  const pageErrors = [];
  const pending = /* @__PURE__ */ new Map();
  let serial = 0;
  const deadline = Date.now() + timeoutMs;
  const wait = async (fn) => {
    while (Date.now() < deadline) {
      const result = await fn();
      if (result) return result;
      await delay(100);
    }
    throw new Error("Acceptance browser deadline exceeded");
  };
  try {
    const port = await owners.availablePort();
    child = owners.spawn(executable, ["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--password-store=basic", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
    let launchError;
    child.once("error", (e) => {
      launchError = e;
    });
    const target = await wait(async () => {
      if (launchError) throw launchError;
      if (child.exitCode !== null) throw new Error("Browser exited before CDP");
      try {
        return (await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(1e3) })).json()).find((t) => t.type === "page");
      } catch {
        return null;
      }
    });
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
      setTimeout(() => reject(new Error("CDP connection timeout")), 5e3).unref();
    });
    socket.addEventListener("message", (event) => {
      const m = JSON.parse(event.data);
      if (m.method === "Runtime.exceptionThrown") pageErrors.push(String(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).split(url).join("[viewer]"));
      if (pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
      }
    });
    const command = async (method, params = {}) => {
      const id = ++serial;
      const reply = await Promise.race([new Promise((resolve) => {
        pending.set(id, resolve);
        socket.send(JSON.stringify({ id, method, params }));
      }), delay(5e3).then(() => {
        throw new Error("CDP command timeout: " + method);
      })]);
      if (reply.error) throw new Error(reply.error.message);
      return reply.result;
    };
    const evaluate = async (expression) => {
      const r = await command("Runtime.evaluate", { expression, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
      return r.result?.value;
    };
    await command("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1e3, deviceScaleFactor: 1, mobile: false });
    await command("Runtime.enable");
    await command("Page.navigate", { url });
    await wait(() => evaluate(`Boolean(document.querySelector('select[aria-label="Inspect a diagram item"]:not(:disabled)') && document.querySelector('canvas'))`));
    if (node) {
      await evaluate(`(()=>{const s=document.querySelector('select[aria-label="Inspect a diagram item"]');s.value=${JSON.stringify("node:" + node.id)};s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
      await wait(() => evaluate(`document.body.innerText.includes(${JSON.stringify(node.body)})`));
    }
    await fs.writeFile(screenshot, Buffer.from((await command("Page.captureScreenshot", { format: "png" })).data, "base64"));
    if (save) {
      await wait(() => evaluate(`Boolean(document.querySelector('button[aria-label="Save chain file"]:not(:disabled)'))`));
      await evaluate(`document.querySelector('button[aria-label="Save chain file"]').click()`);
      await wait(() => evaluate(`document.body.innerText.includes('\u0421\u043E\u0445\u0440\u0430\u043D\u0435\u043D\u043E \u0432 \u0444\u0430\u0439\u043B')`));
    }
    if (pageErrors.length) throw new Error("Viewer JavaScript exception: " + pageErrors.join("\n"));
    return { status: "passed", viewport: { width: 1600, height: 1e3 }, card: node?.id, saveConfirmed: save };
  } finally {
    try { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({id: ++serial, method: 'Browser.close'})); } catch { /* Closing a disconnected socket must not skip process cleanup. */ }
    socket?.close();
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await Promise.race([exited, delay(2e3)]);
      if (child.exitCode === null) {
        child.kill("SIGKILL");
        await exited;
      }
    }
    if (child?.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch (error) { if (!['ESRCH','EPERM'].includes(error.code)) throw error; } }
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    await fs.writeFile(screenshot.replace(/\.png$/, ".errors.json"), JSON.stringify(pageErrors, null, 2));
  }
}
export {
  visit
};
