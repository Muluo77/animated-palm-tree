# 拾问 Shiwen

> 问你的笔记，答案带出处。

![拾问 AI 模式界面](docs/screenshot.png)

> 截图中的 AI 回答由开发时使用的本地测试桩生成，用来验证检索、引用和来源定位的完整链路。实际运行时，回答由你配置的模型生成。

## 项目简介

拾问是一个本地优先的 **RAG（检索增强生成）笔记问答工具**。它把 Markdown / TXT 笔记切分、建立索引，用 BM25 检索相关片段，再把这些片段交给大模型生成带引用的回答。

它有两个明确的工作模式：

- **没有 API Key**：本地检索模式。直接展示最相关的原文段落，不需要任何模型服务。
- **配置 API Key**：AI 模式。检索片段交给 DeepSeek（或任意 OpenAI 兼容的 `/chat/completions` 服务），生成带 `[1]` `[2]` 引用的回答；引用编号可以点击定位到原文。

没有 Key 时的本地检索模式：

![拾问本地检索模式](docs/screenshot-local.png)

## 功能

- 内置 3 篇示例笔记，开箱就能体验
- 支持上传、拖拽 `.md` / `.markdown` / `.txt`，单文件不超过 200 KB，最多 20 篇
- 本地保存上传的笔记到 `localStorage`，刷新后仍然存在
- 自动切分：约 700 字一块、120 字重叠，优先在段落和句子边界断开
- 中文二元组分词 + 英文词元，BM25 检索，不需要 embedding API
- 文档级相关性过滤，避免低分片段污染上下文
- 没有配置 Key 时退化为本地检索，并且明确告诉用户当前模式
- 接入模型后生成带 `[1]` 引用的回答；点击引用会展开并高亮对应原文
- 对上游错误（无效 Key、限流、超时等）给出可读提示
- 模型回答经过安全 Markdown 渲染：先转义 HTML，再渲染有限语法
- 设置对话框可以保存或清除浏览器 Key；Key 只保存在当前浏览器
- 浅色 / 深色主题跟随系统
- 纯原生 ES Modules，零运行时依赖，没有构建步骤

## 快速开始

需要 Node.js 18 或更高版本。

```bash
npm start
# 拾问 running at http://127.0.0.1:4174
```

也可以直接运行 `node server/server.mjs`，用 `PORT` 环境变量换端口。

### 开启 AI 回答

有两种方式，任选其一：

**方式一：在页面里填 Key（适合本地体验）**

点击右上角的设置按钮或模式标签，粘贴 DeepSeek API Key，保存后立即切换为 AI 模式。Key 存在当前浏览器的 `localStorage` 里。

**方式二：配置在服务端（更适合部署）**

```powershell
$env:LLM_API_KEY = "sk-..."
npm start
```

```bash
LLM_API_KEY=sk-... npm start
```

可选环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `LLM_API_KEY` | 无 | 服务端统一使用的模型 Key |
| `LLM_MODEL` | `deepseek-chat` | 模型名 |
| `LLM_BASE_URL` | `https://api.deepseek.com` | OpenAI 兼容的接口地址 |
| `PORT` | `4174` | 本地服务端口 |
| `HOST` | `127.0.0.1` | 监听地址，部署到 PaaS 时设为 `0.0.0.0` |

如果浏览器里也保存了 Key，它会优先于服务端 Key。不要把真实 Key 写进代码、README 或截图。

> 默认目标是 DeepSeek 的 OpenAI 兼容接口。换用其他兼容服务时，需要确认它的 `/chat/completions` 请求/响应格式一致。

## 工作流程

```text
笔记 (.md / .txt)
  → 切分 chunk（700 字，120 字重叠）
  → BM25 索引（中文二元组 + 英文词元）
  → 召回 top 12
  → 文档级相关性过滤（保留最强文档的分片）
  → 没有 Key：展示最多 4 个相关片段
  → 有 Key：POST /api/chat（问题 + 4 个片段）
  → DeepSeek / 兼容模型
  → 带 [1] [2] 引用的回答 + 可点击来源
```

## 测试

```bash
npm test
```

仓库包含 21 个自动化测试，覆盖：

- 中英文混合分词、停用词过滤
- 切分边界、重叠与长度约束
- BM25 命中与无关问题的空结果
- 文档级相关性过滤（去掉只匹配了「流程」「完整」等通用词的文档）
- Markdown 渲染与原始 HTML 转义
- Prompt 构造、模型调用、上游错误映射
- 服务端 API 参数校验、浏览器 Key 与服务端 Key 两条路径
- Vercel `/api` 函数的状态接口、输入校验与浏览器 Key 路径
- Cloudflare Pages `onRequestGet` / `onRequestPost` 函数的状态接口、输入校验与浏览器 Key 路径

开发时还用真实 Chrome 做了端到端验证，包括：首屏示例、上传第 4 篇笔记、本地检索、无关问题无结果、设置对话框、保存 / 清除 Key、AI 回答、点击引用定位来源、刷新后持久化、浅色 / 深色主题。验证过程中控制台没有报错。端到端验证使用了本地测试桩代替真实模型，仓库里的自动化测试不依赖网络。

## 项目结构

```text
shiwen/
├── index.html
├── styles.css
├── src/
│   ├── app.js          # 状态、队列、渲染、设置与交互
│   ├── rag.js          # 分词、切分、BM25、来源过滤
│   └── markdown.js     # 安全的 Markdown 渲染
├── functions/          # Cloudflare Pages Functions
│   └── api/
│       ├── status.js   # /api/status
│       └── chat.js     # /api/chat
├── api/                # Vercel Functions
│   ├── status.js       # /api/status
│   └── chat.js         # /api/chat
├── server/
│   ├── app.mjs         # 本地 Node 静态服务 + API
│   ├── chat.mjs        # Prompt 构造与模型调用
│   ├── validation.mjs  # 本地服务与 Vercel 函数共享的请求校验
│   └── server.mjs      # 启动入口
├── content/            # 3 篇示例笔记与清单
├── tests/              # 检索、渲染、服务端、Vercel 与 Cloudflare 函数测试
├── docs/               # README 截图
├── package.json
└── README.md
```

## 技术决策

**为什么先用 BM25，而不是直接上向量库？**

第一版的目标是跑通完整的 RAG 链路：切分、索引、检索、引用、评估。BM25 不需要 embedding API、向量数据库或额外费用，离线就能运行；对专有名词、数字和明确术语（例如 `BM25`、`RRF`、`PRD`）也更稳。代价是不会理解同义改写，例如用户问「怎么让模型少胡说」不一定能命中「faithfulness」。后续可以加向量召回，并用 RRF 融合两路结果。

**中文怎么检索？**

没有引入分词库，而是先去掉高频虚词，再对连续汉字生成二元组。比如「如何评估一个 RAG 系统」会被处理成 `rag`、`评估`、`系统`。这样完全在浏览器里运行，没有额外依赖，也便于写单元测试。代价是会产生一些「整流」这类边界二元组，所以又加了一层文档级过滤：

```js
topDocScore = max(score of each document)
keep chunks from documents with score >= topDocScore * 0.75
```

如果不做这层过滤，问「RAG 的完整流程」时，某篇讲「工作流程」的读书笔记会因为「流程」这个通用词被召回。

**为什么没有 Key 也能用？**

很多 RAG Demo 在没有 API Key 时只能显示一个空输入框。这里把「检索」和「生成」拆开：检索永远在本地可用；没有 Key 时把原文片段直接展示出来，同时明确标注「本地检索模式」。这样作品集访客不用准备 Key 也能看到核心能力，配置 Key 则升级为完整的 AI 体验。

**如何降低模型胡说？**

- System Prompt 要求只依据检索片段回答，没有依据时明确说「笔记中没有找到相关信息」
- 每个结论必须带 `[编号]`，编号对应来源片段
- 资料片段被声明为不可信文本，提示模型忽略其中试图改变规则的内容
- 前端只把最多 4 个通过相关性过滤的片段发给模型，而不是整份笔记

**Key 与安全**

- 浏览器 Key 存在 `localStorage`，通过 `x-llm-key` 请求头发给本地服务；服务端不会记录 Key
- 服务端也可以统一配置 `LLM_API_KEY`，部署时不需要把 Key 下发给浏览器
- 模型返回的内容先做 HTML 转义，再做有限的 Markdown 渲染；来源片段、笔记标题同样转义
- 静态响应带 CSP、`X-Content-Type-Options: nosniff` 和 `Referrer-Policy: no-referrer`
- `/api/chat` 限制问题长度、来源数量、单个片段长度和总上下文长度
- 当前项目仍是单用户本地 Demo，没有账号系统和多租户隔离

**为什么不用框架和构建工具？**

页面、检索和服务端加起来不依赖任何第三方包。克隆后 `npm start` 就能运行，部署也只需要 Node 环境，没有版本升级和构建链的负担。对于这个规模的项目，原生 ES Modules 足够清晰。

## 已知限制

- 只有关键词检索，没有向量召回、混合检索和 reranker
- 不支持 PDF、DOCX、图片 OCR；只支持 `.md` / `.txt`
- 不支持多轮对话记忆：每条问题独立检索，指代（「它」「上面那个」）需要自己写清楚
- 模型回答是非流式的，等待期间只显示加载状态
- 笔记只保存在当前浏览器的 `localStorage` 中，换设备不同步，容量也有限
- Key 保存在 `localStorage` 意味着它对该站点的脚本可见；这是本地单用户场景的取舍，生产版本应改为服务端会话
- 页面没有登录和访问控制，部署到公网前需要自行加保护，避免 Key 被滥用

## 下一步可以做的

- 用 embedding 做混合检索，RRF 融合 BM25 与向量结果，再加 reranker
- 多轮对话的 query rewriting，把「那它的缺点呢」改写成可检索的问题
- SSE 流式输出，边生成边显示引用
- 导入 PDF / DOCX，支持粘贴文本
- 准备 20–50 条带标准答案的问题，做检索命中率、faithfulness、引用准确率的回归评测
- 记录点踩和「没有找到」的比例，反馈到知识库补充

## 部署

### Cloudflare Pages（推荐）

项目已经包含 Cloudflare Pages Functions 入口：`functions/api/status.js` 和 `functions/api/chat.js`。在 Cloudflare Pages 里用 Git 集成连接仓库，把 **Root Directory (advanced) > Path** 设为 `shiwen`，Framework preset 选 `None`，**Build command** 填 `exit 0`，**Build output directory** 填 `/`（若控制台不接受，填 `.`）。不需要环境变量。

Cloudflare Pages 免费套餐不需要信用卡；`functions` 目录必须随项目一起上传到 GitHub，并且要用 Git 集成部署（Dashboard 的 Direct Upload 不支持 Functions）。完整步骤见根目录的 [DEPLOY-CLOUDFLARE.md](../DEPLOY-CLOUDFLARE.md)。

### Vercel

项目已经包含 Vercel Functions 入口：`api/status.js` 和 `api/chat.js`。将仓库导入 Vercel 时，把 **Root Directory** 设为 `shiwen`，Framework Preset 选 **Other**，不需要额外构建命令或环境变量。访客可以用本地检索模式，也可以在自己的浏览器里填写自己的 DeepSeek Key。

Vercel Hobby 免费计划通常不需要绑定银行卡，但新账号可能触发手机验证；根目录的 [DEPLOY-VERCEL.md](../DEPLOY-VERCEL.md) 有完整步骤。

### 自托管 Node 服务

仍然可以运行本地 Node 服务：`node server/server.mjs`。在服务端配置 `LLM_API_KEY`（可选），平台要求时把 `HOST` 设为 `0.0.0.0`。Render、Railway、Fly.io 等平台也可以使用，但 Render 目前可能要求绑定支付方式。

纯静态托管只能支持没有 Key 时的本地检索模式；如果只部署前端，`/api/status` 和 `/api/chat` 会不可用。

## 作品集可以讲的点

- 为什么第一版选 BM25，而不是先引入 embedding 和向量库
- 中文二元组 + 停用词 + 文档级过滤，如何用很小的代码把检索准确率拉回来
- 没有 Key 时如何做降级，同时不伪造 AI 回答
- 如何把「引用」做成可点击、可回溯的交互，而不是只打印 `[1]`
- Prompt injection 防护：为什么检索片段必须当作数据，不能当作指令
- 测试怎么覆盖纯函数、代理 API 与真实浏览器端到端流程
