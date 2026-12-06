import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const host = "127.0.0.1";
const port = 39371;
const address = `http://${host}:${port}`;
const panelPath = "/magpie-agy-usage/";
const serviceHeader = "X-Magpie-Agy-Usage";

function runUsage(executable) {
  return new Promise((resolve, reject) => {
    const child = execFile(executable, ["usage"], {
      cwd: homedir(),
      // A missing or expired CLI session should fail instead of opening OAuth.
      env: {
        ...process.env,
        AGY_CLI_NONINTERACTIVE_HEADLESS: "1",
        AGY_CLI_DISABLE_AUTO_UPDATE: "true",
      },
      timeout: 30_000,
      killSignal: "SIGKILL",
      maxBuffer: 64 * 1024,
      windowsHide: true,
    }, (error, stdout) => error ? reject(error) : resolve(stdout));
    child.stdin?.end();
  });
}

function parseUsage(stdout) {
  const lines = stripVTControlCharacters(stdout).trim().split(/\r?\n/);
  return lines.map((line) => {
    const [group, window, percent, timestamp, extra] = line.split("\t");
    const reset = Date.parse(timestamp);
    if (!group || !window || !/^\d{1,3}(\.\d+)?%$/.test(percent) || !Number.isFinite(reset) || extra !== undefined) {
      throw new Error("format");
    }

    const remaining = Number(percent.slice(0, -1));
    if (remaining > 100) throw new Error("format");
    return { group, window, remaining, reset: reset > 0 ? reset : null };
  });
}

async function readUsage() {
  try {
    const stdout = await runUsage("agy").catch((error) => {
      if (error.code !== "ENOENT" || process.platform === "win32") throw error;
      return runUsage(join(homedir(), ".local", "bin", "agy"));
    });
    return { rows: parseUsage(stdout), readAt: Date.now() };
  } catch (error) {
    if (error.code === "ENOENT") return { error: "missing" };
    if (error.killed) return { error: "timeout" };
    if (error.message === "format") return { error: "format" };
    return { error: "failed" };
  }
}

function listen(server) {
  return new Promise((resolve, reject) => {
    const failed = (error) => {
      server.off("listening", listening);
      reject(error);
    };
    const listening = () => {
      server.off("error", failed);
      resolve();
    };
    server.once("error", failed);
    server.once("listening", listening);
    server.listen(port, host);
  });
}

function takeOverWhenFree(server) {
  // Magpie may launch a new host before stopping the old one.
  setTimeout(async () => {
    try {
      await listen(server);
    } catch (error) {
      if (error.code === "EADDRINUSE") takeOverWhenFree(server);
      else console.error("agy-usage could not start its local panel", error.message);
    }
  }, 1000).unref();
}

async function start() {
  const [html, script] = await Promise.all([
    readFile(new URL("./ui/index.html", import.meta.url), "utf8"),
    readFile(new URL("./ui/app.js", import.meta.url), "utf8"),
  ]);
  // A sandboxed panel sends Origin: null. Require a nonce delivered in the
  // loopback HTML so other sites cannot request a quota refresh.
  const nonce = randomBytes(32).toString("hex");
  const document = html.replace("__USAGE_NONCE__", nonce);
  const csp = `default-src 'none'; script-src ${address}; style-src 'unsafe-inline'; connect-src ${address}; base-uri 'none'; form-action 'none'; frame-ancestors wails://localhost http://wails.localhost http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:*`;
  let pending;

  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.headers.host !== `${host}:${port}`) {
      res.writeHead(403).end();
      return;
    }

    const path = req.url?.split("?", 1)[0];
    if ((req.method === "GET" || req.method === "HEAD") && path === panelPath) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": csp,
        [serviceHeader]: "1",
      }).end(req.method === "GET" ? document : undefined);
      return;
    }
    if (req.method === "GET" && path === `${panelPath}app.js`) {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" }).end(script);
      return;
    }
    if (path !== `${panelPath}usage`) {
      res.writeHead(404).end();
      return;
    }

    const origin = req.headers.origin;
    if (origin !== "null" && origin !== address) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "X-Usage-Nonce" }).end();
      return;
    }
    if (req.method !== "POST" || req.headers["x-usage-nonce"] !== nonce) {
      res.writeHead(403).end();
      return;
    }

    pending ??= readUsage().finally(() => { pending = undefined; });
    const usage = await pending;
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(usage));
  });

  try {
    await listen(server);
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    const existing = await fetch(address + panelPath, {
      method: "HEAD", redirect: "error", signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (existing?.headers.get(serviceHeader) !== "1") throw error;
    takeOverWhenFree(server);
  }
}

let ready;
export default {
  id: "agy-usage",
  async server() {
    ready ??= start().catch((error) => {
      ready = undefined;
      throw error;
    });
    await ready;
    return {};
  },
};
