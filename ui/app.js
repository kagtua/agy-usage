const params = new URLSearchParams(location.search);
const zh = params.get("lang")?.toLowerCase().startsWith("zh");
document.documentElement.lang = zh ? "zh" : "en";
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";

const words = zh ? {
  refresh: "刷新额度", reading: "正在读取…", updated: "上次读取", reset: "重置于",
  missing: "找不到 agy。请确认本机已安装 Antigravity CLI。",
  timeout: "agy usage 超时。", format: "无法识别 agy 返回的额度。",
  failed: "agy usage 执行失败。请在终端检查命令输出。",
  local: "无法连接本地额度服务。",
} : {
  refresh: "Refresh quota", reading: "Reading…", updated: "Last read", reset: "Resets at",
  missing: "agy was not found. Check that Antigravity CLI is installed locally.",
  timeout: "agy usage timed out.", format: "The quota output from agy could not be read.",
  failed: "agy usage failed. Check the command output in your terminal.",
  local: "Could not reach the local quota service.",
};

const refresh = document.querySelector("#refresh");
const status = document.querySelector("#status");
const groups = document.querySelector("#groups");
const nonce = document.querySelector('meta[name="usage-nonce"]').content;
const dateTime = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: "medium", timeStyle: "short" });
let readAt;

refresh.textContent = words.refresh;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function render(rows) {
  const cards = new Map();
  for (const row of rows) {
    if (!cards.has(row.group)) {
      const card = node("section");
      card.append(node("h2", row.group));
      cards.set(row.group, card);
    }
    const line = node("div");
    const label = node("div", undefined, "label");
    label.append(node("span", row.window), node("strong", `${row.remaining}%`));
    const meter = node("meter");
    meter.max = 100;
    meter.value = row.remaining;
    meter.setAttribute("aria-label", `${row.group} · ${row.window}`);
    line.append(label, meter);
    if (row.reset !== null) line.append(node("small", `${words.reset} ${dateTime.format(row.reset)}`));
    cards.get(row.group).append(line);
  }
  groups.replaceChildren(...cards.values());
}

refresh.addEventListener("click", async () => {
  refresh.disabled = true;
  status.textContent = words.reading;
  let error;
  try {
    const response = await fetch("./usage", {
      method: "POST",
      headers: { "X-Usage-Nonce": nonce },
      credentials: "omit",
    });
    if (!response.ok) throw new Error();
    const usage = await response.json();
    if (usage.error) {
      error = words[usage.error];
    } else {
      render(usage.rows);
      readAt = usage.readAt;
    }
  } catch {
    error = words.local;
  } finally {
    const lastRead = readAt ? `${words.updated} ${dateTime.format(readAt)}` : "";
    status.textContent = [error, lastRead].filter(Boolean).join(" · ");
    refresh.disabled = false;
  }
});

const reportSize = () => parent.postMessage({
  magpie: 1, method: "size", params: { height: document.body.offsetHeight },
}, "*");
new ResizeObserver(reportSize).observe(document.body);
reportSize();
