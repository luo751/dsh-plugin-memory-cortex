# dsh-memory-cortex

面向 **DeepSeek Harness (DSH 0.1.x ~ 0.4.0+)** 的本地长期记忆插件。  
内置原生风格管理面板，直接嵌入在 **插件 → 我的 → `dsh-memory-cortex` → 设置** 中使用，无需额外打开浏览器端口。

## 主要功能

- **分层记忆**：分为「必守规矩」「备忘与待办」「经验积累」「避坑记录」「回收站」五栏，支持全局与工作区隔离。
- **独立记忆配置**：默认只有 1 套「默认配置」，可随时新建「配置二」等自定义配置（切换后完全隔离、互不串台，也可随时删除自定义配置，删除时记录自动归回默认配置）。
- **单对话控制**：顶部可按某一条对话筛选，支持停用单对话记忆、覆盖当前对话配置，或保存仅该对话可见的记录。
- **记忆总开关与单条暂停**：随时全局暂停记忆带入与自动记录；也可以只暂停某一条规矩而不删除它。
- **整理方式、模型选择与用量统计**：默认「本地」模式（0 消耗）；切换「智能」模式后，可直接选择「跟随当前对话」或指定任意已配置模型，并在顶部和弹窗中查看累计消耗 Token、按模型汇总及每次调用明细（支持实测/估算标记与清空记录）。
- **避坑记录与冲突检测**：自动从工具报错→修复轨迹记录做法；发现方向相反的规则时提示二选一。
- **最近动态**：操作记录按时间列出，方便确认是否生效。
- **隐私脱敏与备份**：写入前自动脱敏密码/密钥（或启用严格拦截）；支持 JSON 备份导入导出与 Markdown 笔记导出。
- **历史版本**：修改自动留档，可随时对比并恢复旧版本。

## 安装方式

在 DeepSeek Harness 中打开 **插件 → 添加插件**，输入以下任一地址（仓库已包含预编译 `dist/`）：

- `github:luo751/dsh-plugin-memory-cortex`
- `https://github.com/luo751/dsh-plugin-memory-cortex`

启用后打开 **插件 → 我的 → `dsh-memory-cortex` → 设置** 即可管理记忆。

> 若需要独立浏览器端口访问，可在插件配置中设置 `webUi.standalone: true`（默认监听 `127.0.0.1:7999`）。

## 数据与工作机制

- 默认存储于 `$DSH_HOME/data/memory-cortex/memories.sqlite`（使用 Node 内置 `node:sqlite` + FTS5 索引），零外部数据库依赖。
- 每回合开始前按当前工作区、场景与对话设置自动带入必守规矩、项目备忘与相关经验。
- 提供 `memory_save`、`memory_search`、`memory_correct`、`memory_forget` 四个工具供模型按需调用。
- 回合结束时异步监听 `session/event`，提取有价值的信息并更新偏好统计与避坑记录。

## DSH 兼容范围

| 版本 | 说明 |
| --- | --- |
| `0.1.x ~ 0.2.2` | 兼容 `connection.requestRejection`、`ctx.llm.complete` 与 `ctx.sessions` |
| `0.2.3 ~ 0.3.x` | 适配 `auth: 'required'` 路由鉴权、`ctx.llm.stream()` |
| `0.4.0+` | 适配 `host: 'independent'`、`ctx.sessionQuery` 历史对话同步、`plugins.bundle.config` 内嵌面板与主题同步 |

## 开发与测试

```bash
npm install
npm run typecheck
npm test
```

## License

MIT
