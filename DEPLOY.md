# 部署指南：把三个项目变成公网网站

目标是得到三个任何人都能打开的网址：

- **Squeeze** → Render Static Site（纯静态）
- **拾问** → Render Web Service（Node）
- **推敲** → Render Web Service（Node）

整个流程大约 20–30 分钟。需要准备：

- 一个 **GitHub** 账号（存放代码）
- 一个 **Render** 账号（托管服务，可直接用 GitHub 登录）
- 浏览器；不要求本地安装 Node 或 Git

> 你现在的 `http://127.0.0.1:4173` 等地址只在本机有效。部署完成后会得到类似 `https://xxx.onrender.com` 的公网地址。

## 0. 先了解三件事

1. **两个 AI 项目需要 Node 服务**，因为前端要通过后端转发模型请求；Squeeze 是纯静态页面，不需要后端。
2. **Render 免费 Web Service 会在 15 分钟无流量后休眠**，下一次访问需要约 1 分钟启动；静态站点不会休眠。
3. **不要把 DeepSeek API Key 写进 GitHub，也不要直接作为公共 Key 配到公网服务上**。本项目默认不配置服务端 Key：访客可以用无 Key 的本地模式，也可以在自己的浏览器里填入自己的 Key。若以后要让所有人都能直接用 AI，需要先给服务加登录和请求限流。

最终仓库布局应该是：

```text
ai-mini-portfolio/
├── render.yaml
├── DEPLOY.md
├── README.md
├── squeeze/
├── shiwen/
└── tuiqiao/
```

不要上传当前工作区里无关的目录或文件（例如 `.tmp/`、`.pnpm-store/`、`启动 *.cmd`，以及你不打算放进作品集的其他文件夹）。

## 1. 把代码上传到 GitHub

### 方法 A：网页上传（推荐，不需要 Git）

1. 打开 <https://github.com/new>，登录 GitHub。
2. Repository name 填 `ai-mini-portfolio`（可改），选择 **Public**，其余保持默认，点 **Create repository**。
3. 在新建的空仓库页面，点 **uploading an existing file**。
4. 把下面这些**文件夹和文件**一起拖进上传区域：
   - 文件夹：`squeeze`、`shiwen`、`tuiqiao`
   - 文件：`render.yaml`、`DEPLOY.md`、`README.md`、`.gitignore`（如果看不到 `.gitignore`，可以在资源管理器打开“显示隐藏的项目”）

   注意：只拖这几个；不要把整个 `E:\deepseak` 拖进去。
5. 等文件列表全部出现后，底部填 Commit message（例如 `add three portfolio projects`），点 **Commit changes**。
6. 回到仓库首页，确认根目录能看到 `squeeze/`、`shiwen/`、`tuiqiao/` 和 `render.yaml`。

> 如果浏览器没有成功保留文件夹层级，可以改用 GitHub Desktop，或者用下面的 Git 命令行方式。

### 方法 B：Git 命令行（可选）

先安装 [Git for Windows](https://git-scm.com/download/win)，打开 Git Bash 或 PowerShell：

```powershell
cd E:\deepseak
git init
git config user.name "你的名字"
git config user.email "你的邮箱"
git add .gitignore render.yaml DEPLOY.md README.md squeeze shiwen tuiqiao
git commit -m "add three portfolio projects"
git branch -M main
git remote add origin https://github.com/你的GitHub用户名/ai-mini-portfolio.git
git push -u origin main
```

第一次 push 时按提示在浏览器登录 GitHub。这里只 `git add` 明确列出的文件，避免把工作区里无关的目录提交进去。

## 2. 用 Render Blueprint 一键创建三个服务

仓库根目录已经放好了 `render.yaml`，Render 可以一次创建三个服务。

1. 打开 <https://dashboard.render.com>，用 GitHub 登录或注册。
2. 在 Dashboard 点右上角 **New +** → **Blueprint**。
3. 按提示连接 GitHub，授权访问你的仓库，然后选择 `ai-mini-portfolio`。
4. Blueprint Name 可以填 `ai-mini-portfolio`，Branch 选 `main`，继续。
5. Render 会读取仓库根目录的 `render.yaml`，列出三个服务。点 **Apply** / **Deploy Blueprint**。
6. 等待部署完成。每个服务会显示一个 `https://xxx.onrender.com` 地址。

`render.yaml` 会创建：

| 服务 | 类型 | Root Directory | Build Command | Start Command |
| --- | --- | --- | --- | --- |
| `squeeze-image-portfolio` | Static Site | （不设置） | `true` | — |
| `shiwen-rag-portfolio` | Web Service / Node | `shiwen` | `npm install` | `node server/server.mjs` |
| `tuiqiao-writing-portfolio` | Web Service / Node | `tuiqiao` | `npm install` | `node server/server.mjs` |

两个 Node 服务已经在 Blueprint 里设置了环境变量 `HOST=0.0.0.0`，这是 Render 能访问到服务端口的关键。**不要删掉它。** 没有配置 `LLM_API_KEY` 是有意的，见第 0 节第 3 点。

如果 Render 提示服务名已被占用，修改 `render.yaml` 中对应的 `name`（例如加一个你自己的后缀），提交修改后再部署。服务名会影响最终的 `xxx.onrender.com` 地址。

## 3. 手动创建（Blueprint 不可用时的备用方案）

如果 Blueprint 按钮找不到或部署失败，可以逐个手动创建。

### Squeeze：Static Site

**New +** → **Static Site** → 选择仓库：

| 字段 | 填什么 |
| --- | --- |
| Name | `squeeze-image-portfolio`（或自定义） |
| Branch | `main` |
| Root Directory | 留空 |
| Build Command | `true` |
| Publish Directory | `squeeze` |

点 **Create Static Site**。

### 拾问：Web Service

**New +** → **Web Service** → 选择仓库：

| 字段 | 填什么 |
| --- | --- |
| Name | `shiwen-rag-portfolio` |
| Runtime | Node |
| Branch | `main` |
| Root Directory | `shiwen` |
| Build Command | `npm install` |
| Start Command | `node server/server.mjs` |
| Instance Type | Free |

在 **Environment Variables** 里添加：

- Key：`HOST`
- Value：`0.0.0.0`

点 **Create Web Service**。

### 推敲：Web Service

和拾问相同：

| 字段 | 填什么 |
| --- | --- |
| Name | `tuiqiao-writing-portfolio` |
| Runtime | Node |
| Branch | `main` |
| Root Directory | `tuiqiao` |
| Build Command | `npm install` |
| Start Command | `node server/server.mjs` |
| Instance Type | Free |

同样添加环境变量 `HOST=0.0.0.0`。

## 4. 部署后检查

打开三个服务的 `https://xxx.onrender.com` 地址：

1. **Squeeze**：页面能打开；拖一张图片进去，能压缩并对比。
2. **拾问**：页面能打开；不填 Key 时能点击示例问题并看到本地检索片段；点击右上角设置，填入自己的 DeepSeek Key 后可以测试 AI 回答，测试完点“清除浏览器 Key”。
3. **推敲**：页面能打开；左侧示例草稿能看到本地体检结果；填入自己的 DeepSeek Key 后可以测试“开始推敲”和“审阅意见”。
4. 健康检查接口（可直接在浏览器地址栏打开）：
   - `https://<拾问地址>/api/status` 应返回 `{"aiReady":false,"provider":"deepseek","model":"deepseek-chat"}`
   - `https://<推敲地址>/api/status` 也应返回类似 JSON

两个 Node 服务第一次打开可能等约 1 分钟，这是免费套餐休眠后的正常启动时间。静态站 Squeeze 不会休眠。

## 5. 上线之后

- 把三个地址复制到你的简历、作品集页面或 GitHub 仓库的 README 里。
- 修改代码后提交到 GitHub 的 `main` 分支，Render 会自动重新部署对应服务。
- 需要自定义域名时，在 Render 对应服务的 **Settings → Custom Domains** 里添加；这一步可以以后再做。
- 如果只想在公开演示里让 AI 功能直接可用，建议先加登录、调用次数限制或预算提醒，再配置服务端 `LLM_API_KEY`；当前的公开部署默认使用“无 Key 本地模式 + 访客自带 Key”。

## 6. 常见问题

**部署后页面显示 502 / 应用长时间打不开**

先看 Render 服务的 Logs。Node 服务的 Start Command 必须是 `node server/server.mjs`，Root Directory 分别是 `shiwen` / `tuiqiao`。第一次冷启动等约 1 分钟再刷新。

**日志提示无法绑定端口 / 服务未打开端口**

检查 Node 服务的环境变量 `HOST=0.0.0.0` 是否配置；也确认没有把 `PORT` 写死为 4174 或 4175。

**Squeeze 打开是 404**

Publish Directory 应为 `squeeze`（Root Directory 留空）。如果使用 Git 命令提交，确认仓库根目录有 `squeeze/index.html`。

**Blueprint 找不到 render.yaml**

`render.yaml` 必须在仓库的**根目录**，不能放在子目录里。注意文件名大小写和拼写。

**Render 提示服务名冲突**

修改 `render.yaml` 里的 `name`（例如加上自己的用户名后缀），提交后重新部署。

**AI 按钮提示需要配置 Key**

这是预期行为：公开部署没有放共享 Key。点击右上角设置，填入你自己的 DeepSeek Key，或继续使用无 Key 的本地模式。

**想更新作品集内容怎么办**

直接改本地文件，再上传/提交到 GitHub。Render 会自动部署。不要在 GitHub 里提交 `.env` 或任何 API Key。

## 参考文档

- Render Blueprint 配置：[Blueprint YAML Reference](https://render.com/docs/blueprint-spec)
- 一个仓库多个服务：Root Directory / Monorepo：[Monorepo Support](https://render.com/docs/monorepo-support)
- 免费套餐与休眠：[Free instances](https://render.com/docs/free)、[Do Render apps sleep?](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts)
