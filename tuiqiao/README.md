# 推敲 Tuiqiao

> 把草稿磨成文章。

![推敲：原稿、本地体检与文字级改动对比](docs/screenshot.png)

> 截图中的模型输出由开发时的本地测试桩生成，用来验证文字级改动对比和审阅交互；真实运行时由你配置的模型生成。

## 项目简介

「推敲」是一个 AI 写作工作台，名字取自「推」「敲」的典故：好文章不是一次写出来的，是反复改出来的。

它把写作拆成三种可以独立使用的工具：

1. **本地写作体检**：不联网、不需要 Key，实时给出字数、句数、平均句长、段落数，并检查长句、长段落、口头禅、模糊限定词和空泛套话。
2. **AI 改写**：按「润色 / 精简 / 扩写」、语气、目标读者和补充要求改写原稿，右侧以「删除红色、新增绿色」标出每一次改动。
3. **AI 审阅**：从总体判断、具体问题、修改建议、最大亮点四个部分给出审稿意见。

## 功能

- 改写目标：润色 / 精简 / 扩写
- 语气：专业 / 友好 / 坚定 / 克制
- 可设置目标读者和补充要求（例如「保留周五内测这个时间点」「不超过 200 字」）
- 本地体检：长句（超过 45 字符）、长段落（超过 160 字符）、口头禅、模糊限定词、空泛套话
- 文字级改动对比：中文按字、英文按词做 LCS diff，连续增删会合并显示
- 可关闭「标出改动」，只看干净的改稿
- 改写与审阅各有一个标签页，可以分别生成；切换标签不会重新请求模型
- 原稿或设置修改后，已有结果会显示「原稿或设置已修改，下面是上一次的结果」
- 复制改稿 / 复制 Markdown 审阅意见，下载 `.txt` / `.md`
- 草稿和改写选项自动保存到 `localStorage`，内置一份可直接体验的示例草稿
- `Ctrl / ⌘ + Enter` 开始改写，`Ctrl / ⌘ + Shift + Enter` 生成审阅意见
- 浅色 / 深色主题跟随系统，窄屏自动改为上下布局
- 纯原生 ES Modules，零运行时依赖，没有构建步骤

审阅意见模式：

![推敲：AI 审阅意见](docs/screenshot-review.png)

## 快速开始

需要 Node.js 18 或更高版本。

```bash
npm start
# 推敲 running at http://127.0.0.1:4175
```

也可以直接运行 `node server/server.mjs`，用 `PORT` 环境变量换端口。

### 开启 AI 改写和审阅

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
| `PORT` | `4175` | 本地服务端口 |
| `HOST` | `127.0.0.1` | 监听地址，部署到 PaaS 时设为 `0.0.0.0` |

浏览器里保存的 Key 优先于服务端 Key。不要把真实 Key 写进代码、README 或截图。

> 没有 Key 时，界面仍然是可用的：可以编辑草稿、看实时指标和本地体检；点击改写或审阅会提示你先配置模型。

## 工作流程

```text
原稿
  → 本地体检（实时、无网络）
  → 选择目标 / 语气 / 读者 / 补充要求
  → 改写：模型只输出正文 → 与原稿做 token 级 LCS diff
  → 审阅：模型输出结构化 Markdown（总体判断 / 具体问题 / 修改建议 / 最大亮点）
  → 复制 / 下载
```

## 测试

```bash
npm test
```

仓库包含 22 个自动化测试，覆盖：

- 中英文句子切分、段落切分
- 字符数、句数、平均句长、长句、长段落
- 口头禅、模糊限定词、空泛套话的识别与聚合
- 本地体检对干净文本返回零问题
- token 级 diff 的增删标记、HTML 转义、超长输入降级
- 安全 Markdown 渲染与原始 HTML 转义
- 改写 / 审阅两种 Prompt 的构造
- 模型调用、代码围栏清理、上游错误映射
- 服务端参数校验、浏览器 Key 与服务端 Key 两条路径
- Vercel `/api` 函数的状态接口、输入校验与浏览器 Key 路径
- Cloudflare Pages `onRequestGet` / `onRequestPost` 函数的状态接口、输入校验与浏览器 Key 路径

开发时还用真实 Chrome 做了端到端验证，覆盖：无 Key 时的设置引导、保存 Key、改写加载态、文字级 diff、关闭改动标记、审阅意见、草稿修改后的过期提示、设置修改后的过期提示、恢复示例、刷新后草稿与选项持久化、清除 Key、浅色 / 深色主题。控制台没有报错。端到端验证用本地测试桩代替真实模型，仓库里的自动化测试不依赖网络。

## 项目结构

```text
tuiqiao/
├── index.html
├── styles.css
├── src/
│   ├── app.js          # 状态、事件、请求、渲染
│   ├── writing.js      # 文本分析、本地体检、LCS diff
│   └── markdown.js     # 安全的 Markdown 渲染
├── functions/          # Cloudflare Pages Functions
│   └── api/
│       ├── status.js   # /api/status
│       └── generate.js # /api/generate
├── api/                # Vercel Functions
│   ├── status.js       # /api/status
│   └── generate.js     # /api/generate
├── server/
│   ├── app.mjs         # 本地 Node 静态服务 + API
│   ├── chat.mjs        # Prompt 构造与模型调用
│   ├── validation.mjs  # 本地服务与 Vercel 函数共享的请求校验
│   └── server.mjs      # 启动入口
├── tests/              # writing / markdown / server / Vercel / Cloudflare 函数测试
├── docs/               # README 截图
├── package.json
└── README.md
```

## 技术决策

**为什么先做本地体检？**

改写类工具的一个常见问题是：没有 API Key 就什么都做不了。但写作检查本身有大量确定性的工作——长句、口头禅、限定词、套话，这些用规则就能发现。推敲把「体检」和「模型」拆开：体检永远在本地实时运行，模型只负责真正需要生成能力的改写和审阅。这样无 Key 也能使用，访客也能立刻看到产品价值。

当然，规则是启发式的，不是写作法律：用户可以用它发现盲点，但不应该被它支配。界面把它标为「本地体检」，而不是「评分」。

**改写为什么只让模型输出正文？**

如果让模型返回 JSON（例如 `{rewrite, suggestions}`），解析失败会变成另一种失败模式。推敲把「改写」和「审阅」做成两个独立任务：改写只输出正文，审阅只输出结构化 Markdown，前端不需要解析模型 JSON，两种能力也可以分开使用、分开重试。

**文字级 diff 怎么做的？**

`src/writing.js` 使用一个简单的 token 级 LCS（最长公共子序列）算法：中文按单字、英文按单词、空白按空白分组，连续同类操作会合并。这样「非常非常多」被删掉时显示为一块删除，而不是几十个小碎片。输入 token 超过 2000 时退化为「不显示 diff，直接展示纯改稿」，避免在主线程上分配过大的 DP 矩阵。

**怎么减少模型编造？**

- 改写 Prompt 要求保留原意、日期、数字、人名和专有名词，不编造初稿中没有的事实、数据或经历
- 改写只输出正文，减少模型加入解释或套话的机会
- 审阅 Prompt 明确要求基于原稿，输出四段结构，不输出完整改写稿

**Key 与安全**

- 浏览器 Key 存在 `localStorage`，通过 `x-llm-key` 请求头发给本地服务；服务端不会记录 Key
- 服务端也可以统一配置 `LLM_API_KEY`
- 模型返回的审阅意见先 HTML 转义再渲染有限 Markdown；diff 输出和用户草稿同样转义
- 静态响应带 CSP、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`
- `/api/generate` 校验任务类型、草稿长度、语气白名单，并限制请求体大小
- 当前项目是单用户本地 Demo，没有账号与多租户隔离

## 已知限制

- 本地体检是基于关键词和长度的启发式规则，不理解语义，可能误判
- diff 上限为 2000 个 token（按当前实现），超长文本会关闭改动标记
- 模型结果是非流式的，等待期间显示加载状态
- 不保存历史版本；改写结果只在当前页面会话里
- 草稿和选项持久化在 `localStorage`，换设备不同步
- 浏览器 Key 对同一站点的脚本可见，生产版本应改为服务端会话
- 模型仍可能编造或改写过度，需要人工复核

## 下一步可以做的

- 流式输出（SSE），边生成边展示改稿
- 逐句接受 / 拒绝改动，或对比多个版本的改写
- 在「改写」里支持「只改这一句」
- 保存历史版本，支持同一篇稿子的前后对比
- 接入向量或规则库，给出行文风格参考
- 把样本草稿与标准改写做成评测集，观察 Prompt 迭代效果

## 部署

### Cloudflare Pages（推荐）

项目已经包含 Cloudflare Pages Functions 入口：`functions/api/status.js` 和 `functions/api/generate.js`。在 Cloudflare Pages 里用 Git 集成连接仓库，把 **Root Directory (advanced) > Path** 设为 `tuiqiao`，Framework preset 选 `None`，**Build command** 填 `exit 0`，**Build output directory** 填 `/`（若控制台不接受，填 `.`）。不需要环境变量。

Cloudflare Pages 免费套餐不需要信用卡；`functions` 目录必须随项目一起上传到 GitHub，并且要用 Git 集成部署（Dashboard 的 Direct Upload 不支持 Functions）。完整步骤见根目录的 [DEPLOY-CLOUDFLARE.md](../DEPLOY-CLOUDFLARE.md)。

### Vercel

项目已经包含 Vercel Functions 入口：`api/status.js` 和 `api/generate.js`。将仓库导入 Vercel 时，把 **Root Directory** 设为 `tuiqiao`，Framework Preset 选 **Other**，不需要额外构建命令或环境变量。访客可以用本地体检模式，也可以在自己的浏览器里填写自己的 DeepSeek Key。

Vercel Hobby 免费计划通常不需要绑定银行卡，但新账号可能触发手机验证；根目录的 [DEPLOY-VERCEL.md](../DEPLOY-VERCEL.md) 有完整步骤。

### 自托管 Node 服务

仍然可以运行本地 Node 服务：`node server/server.mjs`。在服务端配置 `LLM_API_KEY`（可选），平台要求时把 `HOST` 设为 `0.0.0.0`。Render、Railway、Fly.io 等平台也可以使用，但 Render 目前可能要求绑定支付方式。

纯静态托管只能使用本地体检模式，`/api/status` 和 `/api/generate` 不可用。

## 作品集可以讲的点

- 为什么把确定性写作检查和生成式 AI 拆开，无 Key 也能提供价值
- 为什么用 LCS 文字级 diff，以及如何在 readability 和主线程性能之间取舍
- 改写 / 审阅两种任务为什么分开，而不是塞进一个复杂的 JSON 输出
- 如何用断句、本地统计和过期提示，让 AI 结果始终和原稿保持可对照关系
- Prompt 如何约束「不编造事实」，以及 Key 如何避免进入代码库
