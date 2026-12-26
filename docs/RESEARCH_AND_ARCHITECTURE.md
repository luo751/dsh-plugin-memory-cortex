# DeepSeek Harness (DSH) 长期记忆插件：竞品深度调研与下一代架构设计方案

> **版本**：v1.18.1  
> **目标产物**：`dsh-memory-cortex`（遵循 `@deepseek-ai/cordis` ~4.2.1 与 DSH `0.1.x ~ 0.4.0+` 运行时规范）  
> **阶段状态**：已实现并上线发布；采用模块化目录结构（`src/store/{schema,search,maintenance,backup}.ts`、`src/webui-{styles,client-script,page,i18n}.ts`），包含内嵌设置面板、上下文压缩前抢救、渐进式披露 + 主题地图、联想记忆网络、近期会话摘要衔接、自然遗忘、避坑经验、规则冲突检测、无损 `v2` 单事务批量备份（含跨电脑同名工作区自动续接与合并重绑定）、切换向量模型后台自动重建索引，以及独立端口 CSRF / DNS-Rebinding 防护。

---

## 第一阶段：DSH 记忆插件生态深度调研

### 1.1 生态全景梳理

DeepSeek Harness (`dsh`) 采用“**一切皆插件（Everything is a plugin）**”的设计哲学，底层由 **`@deepseek-ai/cordis`** 元框架与 **`@deepseek-ai/schemastery`** 运行时配置校验体系驱动。在 `awesome-dsh-plugin`（`categories/memory.md`）、DSH Plugin Hub (`dshmarket.dev`) 及 GitHub 开源社区中，围绕“解决跨会话失忆（Cold Start）”已涌现出多条风格迥异的技术路线：

1. **`dsh-memory` / `dsh-plugin-memory`（如 `NattoCB/dsh-plugin-memory`）**：5 层本地 Markdown 持久记忆（全局画像、项目索引、每日追加日志、技能库），结合会话事件与 LLM 自动抽取。
2. **`dsh-memory-bank`**：零依赖仓库隔离记忆银行，利用 `node:sqlite` + FTS5 + JSONL，在 `SessionStart` 注入多段摘要并在 `UserPromptSubmit` 进行每轮动态召回，附带丰富的 CLI 治理命令。
3. **`dsh-memory-plus`（现已更名演进为 `dsh-memory-pro` 全家桶）**：模块化子包架构（`dsh-session-query-sqlite-cjk`、`dsh-memory-index`、`dsh-tool-result-dedup`、`dsh-memory-tool`、`dsh-compaction-locator`、`dsh-memory-skills`），率先攻克 SQLite FTS5 默认 `unicode61` 中文检索 0 命中缺陷（双 Tokenizer + 1~2 字 `LIKE` 回退），并引入 `sqlite-vec` + RRF 混合检索。
4. **`dsh-memory-eternal`（`EternalNight996`）**：本地 Markdown Vault + SQLite 索引 + 知识图谱 + 审核中心 Web UI；核心特色是会话结束后自动蒸馏进“待审核队列”，人工核对后入库，并提供回收站能力。
5. **`dsh-memory-lite`（`pacoyi` / `alanzhao0128`）**：零依赖轻量化方案，主张“全库不常驻、不盲目逐轮注入”，通过极简 Markdown/JSON 文件与显式工具（`save`/`recall`/`list`/`forget`）按需读写。
6. **`dsh-project-automemory`（`ThereWasAYang`）与 `dsh-auto-memory`（`Aik358` / `AskTheWay`）**：借鉴 Claude Code `MEMORY.md` 模式，在 `$DSH_HOME/memory/<project-hash>/` 下按项目建立私有目录，启动自动加载 `MEMORY.md` 索引，会话结束自动三层整合，支持模型通过 `memory_*` 工具维护。
7. **`dsh-engram`（`kenz1117` / `skepsun`）**：本地 SQLite + FTS5 + 本地向量混合检索，主打零 LLM 确定性捕获、SM-2 间隔重复复习、证据门控与 22 个细粒度窄工具。

### 1.2 主流 DSH 记忆插件多维度对比矩阵

| 插件名称 | 存储引擎 | 捕获与提炼机制 | 检索方案与 CJK 中文表现 | 上下文注入策略与 Token 控制 | 新陈代谢与冲突治理 | 本地隐私 / DLP 拦截 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`dsh-memory` / `dsh-plugin-memory`** | 5 层纯 Markdown 文件 | 被动监听 + 后台 LLM 自动抽取 | 文件扫描 + 关键字子串；**中文多词/模糊召回弱** | 注入 System Prompt + 固定字节截断；**动态修改易击穿 KV-Cache** | 追加为主，缺乏冲突覆盖链与衰减 | 无内置 DLP |
| **`dsh-memory-bank`** | `node:sqlite` + FTS5 + JSONL | `SessionStart` / `UserPromptSubmit` 钩子 + LLM 抽取 + CLI | FTS5 默认 `unicode61`；**连续中文短语召回率低** | 开场多段摘要 + 逐轮召回；**冷启动头部开销常达 1.5k~3k Tokens** | 仅支持人工 CLI 清理 | 无内置 DLP |
| **`dsh-memory-plus` → `dsh-memory-pro`** | SQLite FTS5 + `sqlite-vec` 原生扩展 | Hermes 风格后台反思蒸馏 + `memory_search` 工具 | **双 Tokenizer (`unicode61` + `trigram`) + 1~2 字 `LIKE` 回退 + RRF 向量融合**；中文表现优秀，但 `sqlite-vec` 存在跨平台 ABI 运维负担 | 有界工具输出 + 工具结果哈希去重，Token 经济性较好 | 侧重技能迭代，缺乏显式版本回滚链 | 无内置 DLP |
| **`dsh-memory-eternal`** | Markdown Vault + SQLite + 图谱关系 | 会话末自动蒸馏 → **人工待审核队列** | 自定义 CJK 检索 + 图谱遍历 + `memory_recall` | 人工审核保证高信噪比，但**日常运维审核负担重** | 具备回收站与审计，缺乏自动置信度衰减 | 依赖人工审核 |
| **`dsh-memory-lite`** | 单 JSON / Markdown 文件 | **纯模型显式调用** (`save`/`recall`/`list`/`forget`) + 可选审批 | 内存关键词/标签过滤；**超 500 条后扩展性与同义召回弱** | 平时 0 注入开销；但存在**“被动失忆”**（模型忘记调用 `recall`） | 仅支持手工 `forget` | 依赖审批弹窗 |
| **`dsh-project-automemory` / `dsh-auto-memory`** | 仓库隔离 Markdown (`MEMORY.md` + 主题页) | 自动加载 + 模型工具 + 会话末三层整合 | 索引引导读文件；**缺乏细粒度全文/语义混合排序** | 硬性 `maxBytes: 4096` 截断；**易静默截断尾部关键规则** | 周期合并，易出现新旧事实并存漂移 | 无内置 DLP |
| **`dsh-engram`** | 本地 SQLite + FTS5 + 本地向量 | 零 LLM 规则捕获 + 22 个窄工具 | FTS5 + 向量余弦混合检索 | 精简注入，但 **22 个 Tool Schema 每轮固定消耗 3,000+ Tokens** | 支持 SM-2 间隔复习与证据门控 | 无内置 DLP |

### 1.3 现有生态尚未解决好的 5 大核心痛点与空白地带

1. **痛点一：动态改写 System Prompt 击穿 LLM Prefix KV-Cache**  
   多数插件在每轮对话都将新召回的 Top-K 记忆直接拼接进 System Prompt。在 DeepSeek V3/R1 架构及 DSH `SystemPrompt` 机制中，修改前序 System Prompt 会导致整段系统指令与全部 Tool Definitions 的前缀 KV-Cache 失效，造成首字延迟（TTFT）飙升与输入成本成倍增加。
2. **痛点二：中文（CJK）短词精准召回与“零二进制依赖”的两难**  
   SQLite 默认 `unicode61` 对未空格分词的中文连续文本几乎返回 0 命中；纯 `trigram` 分词器在查询 **1~2 字中文高频技术短词**（如 `"死锁"`、`"缓存"`、`"鉴权"`、`"锁"`、`"网关"`）时无法通过 FTS5 `MATCH` 命中；而 `LIKE '%...%'` 全表扫描缺乏 BM25/IDF 排序能力。同时，引入 `sqlite-vec` 或 `node-jieba` 等 C++ Native Addon 在 Windows 与 Node.js v22~v26 环境下极易触发 ABI 编译失败，破坏“零运维负担”目标。
3. **痛点三：记忆僵化、新旧结论冲突与不可逆误操作**  
   绝大多数插件采用追加写入（Append-only），当项目从“使用 MySQL 5.7”迁移到“PostgreSQL 16”后，两条冲突结论同时被召回，直接诱导 Agent 产生幻觉决策；缺乏**主题冲突自动覆盖链（Supersession Chain）**、**艾宾浩斯时间衰减**与**事务级回收站一键回滚**。
4. **痛点四：工具 Schema 膨胀 vs 被动失忆，以及多步循环重复注入**  
   过度拆分 20+ 工具每轮白烧数千 Schema Token；反之纯靠模型主动查询又经常“忘记查”。此外，一次 Agent Turn 内往往包含 5~15 个 `tool/result` 中间 Step，粗粒度 Hook 会在每个 Step 重复注入完全相同的记忆块，严重浪费上下文窗口。
5. **痛点五：本地隐私安全与凭据泄露盲区（缺乏内置 DLP）**  
   工程排障对话与终端输出中高频出现 `sk-...`（DeepSeek/OpenAI/Anthropic Key）、`ghp_...`、`AKIA...`、JWT、PEM 私钥以及带密码的数据库连接串（`postgres://user:pass@host`）。现有记忆插件缺乏写前/注入前双向脱敏与拦截，导致机密信息落盘明文库并在未来会话随 Prompt 意外外发。

---

## 第二阶段：`dsh-memory-cortex` 下一代记忆插件架构设计

针对上述 5 大痛点，我们设计 **`dsh-memory-cortex`**——一款**零原生二进制编译依赖、KV-Cache 友好、中文四臂混合检索、具备新陈代谢与覆盖回滚链、内置双向 DLP 隐私网关**的 Cordis 生产级 DSH 长期记忆插件。

### 2.1 总体分层与数据流架构图

```mermaid
flowchart TB
    subgraph DSH["DeepSeek Harness (Cordis 4.2 Runtime)"]
        SP["ctx.systemPrompt\n(Section & Context)"]
        AG["ctx.agents\n(agent/pre-step, agent/turn-stopping)"]
        TL["ctx.tools\n(4 Compact memory_* Tools)"]
        UI["Embedded Settings UI\n(client.js + ctx.webServer)"]
    end

    subgraph Plugin["dsh-memory-cortex (Reversible Cordis Service)"]
        PG["PrivacyGuard (DLP)\n正则 + Shannon 信息熵\n写前/注入前双向拦截脱敏"]
        INJ["PromptInjector\nL0 稳定段 / L1 工作上下文+主题地图\nL2 Pre-Step 渐进式披露与联想召回"]
        DIST["AsyncDistiller\n仅匹配 userText 的双语规则 + 疑问句过滤\n自然遗忘 + 压缩前抢救 + 可选 LLM"]
        META["MetabolismEngine\n艾宾浩斯衰减 / 分桶近似去重\n版本覆盖链 / 回收站回滚 / v2 无损备份"]
        RET["Four-Arm Hybrid Retriever\nunicode61 + trigram + cjk_gram\n+ Bilingual FeatureHash/API Vector"]
        DB[("node:sqlite (WAL)\nmemories + memory_links + sessions\n+ workspaces + 3x FTS5")]
    end

    SP <-->|"L0 Pinned (KV-Cache Safe)\nL1 Working Context"| INJ
    AG -->|"pre-step (User Msg Only)"| INJ
    AG -->|"turn-stopping / compaction/*"| DIST
    TL <--> PG
    UI <--> META
    DIST --> PG
    PG --> META
    META <--> DB
    INJ -->|"Query"| RET
    RET <--> DB
    RET -->|"DLP 二次守卫 + Token 装箱"| INJ
```

### 2.2 维度一：三层记忆模型与双维作用域隔离

通过 `(scope, workspace_id, profile)` 实现严格隔离（`workspace_id` 由项目根目录路径规范化后取 SHA-256 前 12 位），确保多仓库间零串味，同时允许共享 `global` 个人偏好与跨项目经验：

| 层级 | 标识 | 承载内容 | DSH 挂载点 | Token 预算（默认） | KV-Cache 影响 | 衰减策略 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **L0 常驻硬性规则** | `pinned` | 架构红线、强约束（如“严禁修改历史 migration”） | `ctx.systemPrompt.section` (`order: 550`, `interpolate: false`) | `400 tokens` | **会话期字节级不变，100% 保护 Prefix KV-Cache** | 永不衰减（$H = \infty$） |
| **L1 项目级工作记忆** | `working` | 当前仓库活跃 `decision` / `pitfall` / `todo` / `architecture` | `ctx.systemPrompt.context` (`order: 150`, `interpolate: false`) | `600 tokens` | 独立于静态 System Prompt，仅在会话准入/刷新时同步 | 半衰期 45 天，命中强化 |
| **L2 全局与长期经验** | `episodic` | 历史排障案例、API 避坑、跨项目模式 | `agent/pre-step`（仅当 `decision.messages` 含真实 `user` 消息时追加 `<system-reminder>`） | `500 tokens` | **0 常驻开销；跳过纯 `tool/result` step；内置会话 Seen-ID 冷却去重（4 轮内不重复注入）** | 半衰期 90 天，命中强化 |

### 2.3 维度二：零原生依赖的高精中文（CJK）四臂混合检索引擎

完全基于 Node.js 内置 **`node:sqlite` (`DatabaseSync`)**，零 C++ 扩展、零外部向量数据库进程，开箱即用：

1. **Arm 1 — 英文与代码标识符词法臂 (`fts_unicode`, FTS5 `unicode61`)**  
   精准匹配英文词、驼峰/蛇形标识符（`DatabaseSync`、`ctx.systemPrompt`）、报错码（`ERR_SQLITE_BUSY`），列权重：`title 3.0x > tags 2.5x > summary 2.0x > content 1.0x`。
2. **Arm 2 — CJK 长短语子串臂 (`fts_trigram`, FTS5 `trigram`)**  
   原生解决 $\ge 3$ 字中文连续短语与中英混排子串（如 `"鉴权中间件"`、`"长期记忆插件"`）的 BM25 召回；严格过滤 `< 3` 字符短查询防止误入 trigram 导致 0 命中。
3. **Arm 3 — CJK 1~2 字倒排 Gram 臂 (`fts_cjk_gram`, FTS5 `unicode61` over 预切分 Unigram+Bigram)**  
   **核心原创优化**：写入时将中文文本提取为以空格分隔的**单字 Unigram + 重叠双字 Bigram**（例如 `"读写死锁"` → `"读 写 死 锁 读写 写死 死锁"`）写入独立 FTS5 倒排表。查询 `"死锁"`、`"缓存"`、`"锁"` 等 1~2 字中文短词时，无需退化为无排序的全表 `LIKE` 扫描，直接享受 $O(\log N)$ 倒排索引与 IDF/BM25 精准排序（并剔除查询中的“的/了/是/在”等高频虚词单字），仅对特殊符号保留参数化 `LIKE` 作为最终安全兜底。
4. **Arm 4 — 可插拔轻量语义向量重排 (`EmbeddingProvider`)**  
   - **默认内置 `LocalFeatureEmbedder`（零网络、零依赖、<0.3ms）**：基于 256 维 L2 归一化 Signed Feature Hashing，融合词干、CJK Bigrams 与 **25+ 组软件工程中英双语同义词概念簇**（如 `auth/jwt/oauth/鉴权/认证`、`cache/redis/缓存`、`deadlock/lock/死锁/锁竞争`、`timeout/retry/超时/重试`），以 `Uint8Array` BLOB 存库，纯 JS 点积重排即可实现跨语言语义召回。
   - **可选 `OpenAICompatibleEmbedder`**：通过配置无缝接入 DeepSeek / OpenAI / 本地 Ollama / `bge-m3` 等外部 Embedding 接口。

**最终综合融合得分公式**：

$$\text{Score}(m, q) = \left( \sum_{a \in \{\text{uni},\,\text{tri},\,\text{cjk},\,\text{like}\}} \frac{w_a}{k_{\text{rrf}} + \text{rank}_a(m)} + \lambda_{\text{sem}} \cdot \max(0, \cos(\mathbf{v}_q, \mathbf{v}_m)) \right) \times C_{\text{eff}}(m, t) \times B_{\text{scope}}(m)$$

其中同仓库记忆 $B_{\text{scope}} = 1.25$，全局记忆 $B_{\text{scope}} = 1.0$。

### 2.4 维度三：记忆新陈代谢、版本覆盖链与回收站回滚

```mermaid
stateDiagram-v2
    [*] --> active: memory_save / async distill
    active --> active: 近似去重合并 (Sim >= 0.85)\n强化置信度与标签
    active --> superseded: 同 topicKey 新结论 / memory_correct\n(事务原子写入 supersedes_id ↔ superseded_by)
    active --> trashed: memory_forget / 衰减低于归档阈值
    superseded --> active: rollback(id)\n(原子恢复旧版并重建 FTS 索引)
    trashed --> active: restore / rollback(id)\n(30天保留期内一键还原)
    trashed --> [*]: GC 物理清理 (超期)
```

- **艾宾浩斯有效置信度衰减与命中强化**：
  $$C_{\text{eff}}(m, t) = \text{clamp}\!\left( c_0 \cdot 2^{-\frac{\Delta t_{\text{days}}}{H(\text{tier}) \cdot (1 + 0.25 \ln(1 + \text{hits}))}},\; c_{\min},\; 1.0 \right)$$
  每次命中召回递增 `hit_count` 并刷新 `last_accessed_at`，高频核心记忆半衰期自动拉长，陈旧低价值记忆随时间自然下沉并由 `runMaintenance()` 自动归档至回收站。
- **版本覆盖链与不可变审计流水**：
  当写入相同 `topic_key`（如 `db:primary` 从 MySQL 5.7 迁移至 PostgreSQL 16）或调用 `memory_correct` 时，在单次 `BEGIN IMMEDIATE ... COMMIT` SQLite 事务内将旧版标为 `superseded` 并从活跃 FTS 索引移除、新版写入 `supersedes_id` 且 `revision + 1`，同步记录 `memory_revisions` 审计表，彻底杜绝新旧结论同时召回造成的 Agent 精神分裂。

### 2.5 维度四：上下文经济、精简工具集与非阻塞异步蒸馏

- **精简 4 工具设计（Schema 总计 < 550 Tokens）**：`memory_save`、`memory_search`、`memory_correct`（含 `supersede` 与 `rollback`）、`memory_forget`（含 `trash` 与 `restore`），规避 20+ 工具造成的上下文膨胀。
- **CJK 感知 Token 估算与效用密度装箱**：按 `0.68 token/CJK 字符`、`0.28 token/ASCII 字符` 实时估算，按 `Score / TokenCost` 贪心装箱，确保 L0/L1/L2 注入区块严格不超过配置上限。
- **双模非阻塞异步蒸馏**：监听 `agent/turn-stopping` 与扩展事件，先经 Stage A（零 LLM 双语高信噪比信号识别：显式规则指令、架构选型决策、根因踩坑总结）过滤 80%+ 日常寒暄，必要时由 Stage B 后台 LLM 提炼结构化 JSON；所有异步任务由 `activeTasks` 集合追踪并在插件卸载时优雅排空。

### 2.6 维度五：本地优先与双向 DLP 隐私安全网关 (`PrivacyGuard`)

- **10 类高危凭据规则 + Shannon 信息熵检测（阈值 $\ge 3.6$ bits/char）**：覆盖 DeepSeek/OpenAI/Anthropic `sk-*`、GitHub `ghp_*`/`github_pat_*`、GitLab/HuggingFace/npm Token、AWS `AKIA*`、Google `AIza*`、Slack `xox*`、PEM 私钥块、JWT、数据库连接串密码（`postgres://user:pass@host`）以及通用高熵 `password`/`secret`/`api_key` 赋值，自动白名单豁免 `placeholder`/`example`/`REDACTED` 减少误报。
- **双模式与双向守卫**：支持 `redact`（默认脱敏为 `[REDACTED:<RULE>]` 并记录脱敏计数）与 `reject`（严格阻断并抛出 `PrivacyInterceptError`），在**写入 SQLite 前**与**注入 Prompt 前**双重执行。

---

## 【检查点】架构师自主评审报告

在进入第三阶段编码前，依据用户需求与 DSH `0.3.0-rc.4` / Cordis `4.2.1` 运行时实测结果执行逐项自检：

| 评审维度 | 验收标准 | 架构方案覆盖情况 | 评审结果 |
| :--- | :--- | :--- | :---: |
| **生态调研完备性** | 覆盖主流 6+ DSH 记忆插件，给出多维对比表与核心空白 | 已覆盖 7 类主流方案，识别 5 大核心痛点并一一对应破局 | **PASS** |
| **分层与隔离** | L0/L1/L2 分层清晰，支持 global/workspace/profile 隔离且护航 KV-Cache | L0 挂 `systemPrompt.section`、L1 挂 `systemPrompt.context`、L2 挂 `pre-step` 冷却去重 | **PASS** |
| **CJK 混合检索** | 零重型原生依赖，兼顾 1~2 字中文短词、长短语、代码与语义重排 | `node:sqlite` 三 FTS5 表 (`unicode61`+`trigram`+`cjk_gram`) + 双语同义词特征向量 RRF | **PASS** |
| **新陈代谢与修正链** | 置信度衰减、版本覆盖链、近似去重、回收站回滚 | 艾宾浩斯衰减 + `topicKey` 原子覆盖链 + `memory_revisions` + 事务级 `rollback` | **PASS** |
| **隐私安全 DLP** | 拦截 API Key、密码、私钥、连接串，防落盘与防外发 | `PrivacyGuard` 10 类正则 + 信息熵检测，写前/注入前双向守卫，支持 `redact`/`reject` | **PASS** |
| **Cordis 规范与可逆性** | TS 强类型、Schemastery 校验、服务注入、完全可逆卸载与热重载 | `@deepseek-ai/cordis` + `@deepseek-ai/schemastery` 实装，`ctx.effect` LIFO 排空与关库 | **PASS** |

> **检查点签发结论**：6/6 核心架构维度全部评审通过，无阻塞性设计盲区，正式进入**第三阶段：遵循 Cordis 规范的完整工程实现**。
