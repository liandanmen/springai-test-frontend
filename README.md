# 星河知识库 · 前端

文档问答系统的 Web 前端，配套后端：[springai-test](https://github.com/liandanmen/springai-test)

Vue 3 + Vite + Element Plus，三个页面：知识库、AI 对话、海龟汤。

---

## 功能页面

| 页面 | 内容 |
|---|---|
| 知识库 | 拖拽上传、文档列表（分块数 / 字符数 / 索引状态）、删除、提问区、SSE 流式回答、引用卡片跳转 |
| AI 对话 | 左侧会话列表，右侧流式聊天，支持多会话切换与删除 |
| 海龟汤 | 出题、多轮提问、AI 判定、揭底、历史局 |

---

## 快速开始

```bash
npm install
npm run dev        # http://localhost:5173
```

默认请求 `http://localhost:8081`（后端）。要改地址就建 `.env.local`：

```bash
VITE_API_BASE_URL=http://192.168.88.50:8081
```

生产构建时**不要设** `VITE_API_BASE_URL`，让它走空字符串 + 同源相对路径，由 Nginx 反向代理到后端——这样换域名、换 IP 都不用重新打包。

```bash
npm run build      # 产物在 dist/
```

---

## 目录结构

```
src/
├── api/          # axios 实例、接口封装（含 token 轮换与错误透传）
├── views/        # KbView / ChatView / SoupView / LoginView
├── components/   # 通用组件
├── router/       # 路由与登录守卫
└── assets/       # 样式
deploy/
└── nginx.conf    # 生产 Nginx 配置（SPA 回退、SSE 不缓冲、后端动态解析）
Dockerfile        # 多阶段构建：node 打包 → nginx 托管
```

---

## 两个值得注意的实现

**1. token 轮换**

后端每次响应都会在 `Authorization` 响应头下发新 token，旧的随即失效。axios 响应拦截器负责把它写回 `localStorage`：

```js
const rotatedToken = response.headers.authorization
if (rotatedToken) localStorage.setItem(TOKEN_KEY, rotatedToken.replace(/^Bearer\s+/i, ''))
```

后端为此保留了 60 秒宽限期，所以并发请求不会互相把对方挤成 401。

**2. 业务错误透传**

后端业务失败返回的是 HTTP 200 + `code: 0`，axios 不会走 reject 分支。`unwrapResult` 会把响应体挂回 `error.response.data`，这样页面里统一的 `err.response?.data?.msg` 才能显示后端的中文提示（如"文件内容不能为空"），而不是退化成"上传失败"。

---

## 部署

```bash
docker build -t kb-web .
docker run -d -p 8080:80 kb-web
```

生产环境的 Nginx 配置见 `deploy/nginx.conf`，要点：

- `resolver 127.0.0.11 valid=10s` + 变量形式 `proxy_pass`：后端容器重建换 IP 后不会 502
- `proxy_buffering off`：SSE 流式输出不被缓冲
- `try_files $uri $uri/ /index.html`：前端路由刷新不 404
- `client_max_body_size 12m`：与后端上传上限对齐

整套服务（前端 + 后端 + MySQL + Redis + pgvector）用后端仓库的 `docker-compose.prod.yml` 一键启动。