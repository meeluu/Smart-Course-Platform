# 《大数据分析实践》智慧课程平台 · AI 项目顾问

以**项目当前状态**为核心的课程项目推进平台。

学生创建项目、上传实验手册与数据集说明后，AI 项目顾问按项目所在阶段给出 **1~3 步建议**——
每步都写清「为什么现在做」和「完成标志」；学生认领步骤、做完后提交证据，平台据此更新里程碑状态，
并给出下一步建议。论文推荐走 OpenAlex 真实检索，返回真实文献条目。

> AI 不给现成答案，也不给现成的文献链接。它给的是**检索提示词**与**下一步该做什么**；
> 判断和文献阅读仍然由学生完成。

## 页面（一页一件事，hash 路由）

| 路由 | 页面 | 内容 |
| --- | --- | --- |
| `/` | 总览 | 项目进度链路、「下一步」动作卡、资料与任务摘要 |
| `/plan` | 计划 | 阶段与任务结构、AI 候选任务 |
| `/records` | 记录 | 工作记录、最近进展、更正历史 |
| `/materials` | 资料 | 项目基本信息、材料上传与解析、要点逐条确认 |
| `/advisor` | 顾问 | AI 建议、提问答疑、依据来源标注（模型 / 服务端规则 / 本地规则） |
| `/account` | 账号与数据 | 登录注册、来源切换（云端/本地）、导出 |
| `/map` | 项目地图 | 阶段-项目-当前步骤关系图（SVG，按内容计算画布，支持缩放） |
| `/papers` | 论文推荐 | 云端 OpenAlex 真实检索 + 本地提示词路径 |

旧地址（`/#/map`、`/#/papers`、`/#/`）全部保留；未知路径回总览。
未登录时渲染登录页，本地模式（不登录用本地项目）入口保留。

## 运行

```bash
npm install
npm run dev        # 打开 http://localhost:5173/
npm run build      # 产物到 dist/
npm run typecheck
npm test           # 前端 Vitest 测试（本机 threads pool 有环境问题，用 npx vitest run --pool=vmThreads）
npm run test:integration:v3-local   # 可选：本地真实后端集成测试（需要本机 V3 后端）
```

Node 20.19+ 或 22.12+（Vite 8 的要求）。

后端是独立的 `server/` 服务（账号 + SQLite + 建议聊天论文接口），配置见
[部署文档](docs/deployment/backend-sqlite.md)；前端通过 `VITE_API_BASE_URL` 指向 API 域名（不含 `/api`）。
**生产构建必须带 `VITE_API_BASE_URL`**，否则产物指向 127.0.0.1:8080。

验收期间，`.env.production` 中的 `VITE_CLOUD_ENABLED=false` 让生产前端直接进入本地工作台。
恢复云端入口时改为 `true`，重新构建并发布前端。

`npm test` 只跑离线单测。本地真实后端集成测试是 opt-in 的，见
[本地 V3 后端集成测试](docs/integration-v3-local.md)。

## 数据

- 本地模式提供 **9 个课程题目名称**，也可自定义。项目空白创建，课程示例仅供内容验收与测试。
- **云端模式**（默认）：账号 + SQLite，项目/任务/证据/材料/聊天都在服务端，Cookie 会话跨设备。
- **本地模式**：不登录也能用，数据存浏览器 `localStorage`，换设备不同步（刻意保留的能力）。
- 模型不可用时，建议与聊天按服务端规则兜底，回答逐条标注来源。

接口字段与错误码以 [接口契约](docs/contracts.md) 为准；部署与运维见
[部署文档](docs/deployment/backend-sqlite.md)；V5 验收记录见 [验收文档](docs/v5-acceptance.md)。

## 目录

```
src/
├── views/                             每个路由一个入口视图（Overview/Plan/Records/Materials/Advisor/Account/…）
│   └── WorkbenchView.vue              本地工作台核心（section 分区渲染，被多个路由复用）
├── components/                        CloudProjectWorkbench（云端工作台，section 化）、ProjectMindMap（SVG 地图）等
├── composables/                       useAppMode（门禁/本地模式）、useActiveProject、useScrollReveal
├── stores/                            workbench（本地）、platform/session/cloud（云端）
├── services/http.ts                   HTTP 封装（VITE_API_BASE_URL 解析）
├── services/advisorApi.ts             建议/聊天/论文接口适配（聊天带 credentials:'include'）
├── domain/                            进度、活动与建议领域逻辑
├── data/topics.ts                     9 个课程题目名称
├── types/platform.ts                  领域类型
└── styles/platform.css                设计系统（token、布局、动效降级）

server/                                独立后端：v3 账号/项目/材料/聊天/论文 + SQLite
tests/                                 前端 Vitest（60 文件，含 XSS 回归与 UI 测试）
docs/                                  契约、部署、验收记录
```

## 说明

- 界面参照 `platform-ui-mockup(3).html`（设计稿，本地保留，未纳入版本库）。
- `legacy-v0/`、`legacy-v1/` 是前两版的界面代码归档，**未纳入版本库**（本地保留）。
  需要取回时用 `git show 05c5eb1:<路径>`。
- `public/images/` 是往届项目缩略图与教师照片，当前界面未使用，**未纳入版本库**（本地保留）。
- 真实会议记录、需求文档等课程素材同样不进版本库，见 `.gitignore`。
- **智能体接手先读 `智慧课程平台-交接文档.md`**（当前状态、部署流程、核验约定都在那里，本 README 只讲项目本身）。
