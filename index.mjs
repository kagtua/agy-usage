import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const providerId = "agy-usage";
const periods = new Map([
  ["Weekly Limit Remaining", { name: "7 days", span: 7 * 24 * 3600 }],
  ["Five Hour Limit Remaining", { name: "5 hours", span: 5 * 3600 }],
]);

function runUsage(executable, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(executable, ["usage"], {
      cwd: homedir(),
      env: {
        ...process.env,
        AGY_CLI_NONINTERACTIVE_HEADLESS: "1",
        AGY_CLI_DISABLE_AUTO_UPDATE: "true",
      },
      signal,
      timeout: 30_000,
      killSignal: "SIGKILL",
      maxBuffer: 64 * 1024,
      windowsHide: true,
    }, (error, stdout) => error ? reject(error) : resolve(stdout));
    child.stdin?.end();
  });
}

function parseWindows(stdout) {
  return stripVTControlCharacters(stdout).trim().split(/\r?\n/).map((line) => {
    const [pool, label, percent, timestamp, extra] = line.split("\t");
    const reset = Date.parse(timestamp);
    const remaining = Number(percent?.slice(0, -1));
    if (!pool || !label || !/^\d{1,3}(\.\d+)?%$/.test(percent) || remaining > 100 ||
        !Number.isFinite(reset) || extra !== undefined) {
      throw new Error("Unrecognized quota output from agy usage.");
    }
    return {
      pool,
      ...(periods.get(label) ?? { name: label }),
      used: 100 - remaining,
      aside: true,
      ...(reset > 0 && { resetsAt: new Date(reset).toISOString() }),
    };
  });
}

async function readUsage(signal) {
  let stdout;
  try {
    stdout = await runUsage("agy", signal).catch((error) => {
      if (error.code !== "ENOENT" || process.platform === "win32") throw error;
      return runUsage(join(homedir(), ".local", "bin", "agy"), signal);
    });
  } catch (error) {
    const message = error.code === "ENOENT" ? "Antigravity CLI (agy) was not found."
      : error.killed ? "agy usage timed out or was cancelled."
      : "agy usage failed. Check the command in your terminal.";
    return { error: message, windows: [] };
  }
  try {
    return { windows: parseWindows(stdout) };
  } catch (error) {
    return { error: error.message, windows: [] };
  }
}

export default {
  id: providerId,
  async server({ client, magpie }) {
    if (!magpie) return {};
    // Magpie keys native quota cards and their history by provider and account.
    // This local label contains no vendor credential. Re-registering is idempotent.
    await client.auth.set({
      path: { id: providerId },
      body: { type: "api", key: "", accountId: "Local CLI" },
    });
    let pending;
    return {
      config(config) {
        config.provider[providerId] = { name: "Antigravity CLI (agy)", models: {} };
      },
      // Keep the model list empty even if a catalog supplies defaults.
      provider: { id: providerId, models: () => ({}) },
      auth: {
        provider: providerId,
        single: true,
        methods: [],
        usage(_getAuth, _provider, { signal } = {}) {
          pending ??= readUsage(signal).finally(() => { pending = undefined; });
          return pending;
        },
      },
    };
  },
};
