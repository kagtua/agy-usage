# Magpie · Antigravity CLI 额度

把 Antigravity CLI 当前会话的剩余额度显示在 Magpie 的「用量 → 概览」底部。面板显示各额度池的每周与 5 小时剩余百分比，以及 CLI 报告的重置时间。

点击「刷新额度」时，插件只运行本机的 `agy usage`。它使用 CLI 已有的会话，以非交互模式执行。插件无登录流程、凭据读取、模型注册、反代或定时刷新。面板与命令之间只使用本机回环地址 `127.0.0.1:39371`。

需要本机已安装支持 `agy usage` 的 Antigravity CLI，以及支持 `usage` 面板的 Magpie。已在 Magpie `0.1.4916` 的本机 Web 界面实测。

在 Magpie 的「插件 → 发现」搜索 `Antigravity CLI Quota`，也可直接从 GitHub 安装。

```sh
magpie plugin add github:kagtua/agy-usage
```

安装后打开「用量 → 概览」，滚动到「Antigravity CLI 额度」并点击「刷新额度」。
