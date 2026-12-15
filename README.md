# 拾页 · 本地优先的 HTML 笔记软件

拾页是一个不需要构建、不需要后端、不需要第三方运行库的纯 HTML 笔记应用。界面采用左右分栏：左侧管理笔记列表，右侧专注阅读与书写。所有内容默认保存在浏览器 `localStorage` 中。

![拾页桌面端预览](screenshots/desktop-preview.png)

## 功能

- 左右分栏：桌面端左侧为搜索、筛选和笔记列表，右侧为标题、标签、正文编辑与预览。
- 笔记管理：新建、编辑、删除、撤销、恢复、永久删除、清空回收站。
- 自动保存：标题、正文、标签和偏好设置会即时写入本机，刷新后仍然保留。
- 整理与检索：按标题、正文和标签实时搜索；支持收藏、置顶和自定义标签。
- Markdown 预览：支持标题、列表、任务清单、引用、代码块、链接、粗体、斜体与删除线；用户 HTML 会被安全转义。
- 导出：将当前笔记导出为 `.md` 文件。
- 响应式布局：窄屏下先显示列表，点击笔记后进入内容区，并可返回列表。
- 容错：本地数据损坏时自动恢复示例笔记；存储不可用时给出明确提示。
- 键盘操作：`Ctrl/⌘ + K` 搜索、`Alt + N` 新建、`Ctrl/⌘ + S` 保存、`Esc` 清空搜索、`/` 聚焦搜索。

## 直接运行

最简单的方式是双击项目目录中的 **`打开拾页.cmd`**，它会直接使用默认浏览器打开应用，不需要终端或 Node.js。

也可以直接用现代浏览器打开 [`index.html`](index.html)，无需安装依赖。

如果终端里可以使用 Node.js，也可以启动随项目附带的小型静态服务器：

```powershell
node scripts/serve.js
```

然后访问 `http://127.0.0.1:4173`。可用 `PORT` 和 `HOST` 环境变量调整监听地址。

> 笔记保存在当前浏览器、当前文件路径对应的本地存储中。清理浏览器站点数据会同时清除笔记，重要内容请使用 Markdown 导出备份。

## 自动化测试

项目共有 29 个自动化测试，覆盖数据层、Markdown 渲染器以及真实 Chromium 浏览器交互。

```powershell
# 全部测试
node --test tests/note-store.test.js tests/markdown.test.js tests/e2e.test.js

# 仅单元测试
node --test tests/note-store.test.js tests/markdown.test.js

# 仅浏览器端到端测试
node --test tests/e2e.test.js
```

如果环境里可以使用 npm，也可以运行 `npm test`、`npm run test:unit`、`npm run test:e2e`。

测试覆盖：

- 数据层：首次载入、排序、新建、编辑、收藏、置顶、标签清洗、多词搜索、筛选与选中项同步、回收站完整生命周期、偏好持久化、损坏数据恢复、写入失败降级。
- Markdown：块级与行内语法、任务列表、围栏代码块、未闭合围栏、XSS 与危险协议拦截。
- 端到端：左右分栏几何布局、自动保存与刷新恢复、搜索与空状态、标签与导出下载、回收站及确认弹窗、快捷键、本地数据损坏恢复、390×844 移动端交互与横向溢出。

端到端测试会按以下顺序寻找 Chromium 内核浏览器：`BROWSER_PATH` 环境变量、系统已安装的 Chrome/Edge、Playwright 自带浏览器。Playwright 会从 `PLAYWRIGHT_PATH`、当前 Node 安装目录的相邻 `node_modules` 或常规模块解析路径加载；未安装 Playwright 时，可先执行 `npm install --no-save playwright` 或设置 `PLAYWRIGHT_PATH`。

## 项目结构

```text
.
├── index.html                 页面结构与无障碍语义
├── styles.css                 视觉系统和响应式布局
├── note-store.js              本地笔记数据层（浏览器 / Node 通用）
├── markdown.js                安全的轻量 Markdown 渲染器
├── app.js                     界面状态、交互和持久化衔接
├── scripts/serve.js           零依赖静态服务器
├── tests/
│   ├── note-store.test.js     数据层单元测试
│   ├── markdown.test.js       Markdown 与安全测试
│   └── e2e.test.js            Playwright 浏览器端到端测试
└── screenshots/               桌面端与移动端界面截图
```

## 数据模型

本地存储键为 `shiye.notes.v1`，核心结构如下：

```json
{
  "version": 1,
  "notes": [
    {
      "id": "seed-welcome",
      "title": "欢迎来到拾页",
      "content": "Markdown 正文",
      "tags": ["指南"],
      "createdAt": "2026-12-15T02:00:00.000Z",
      "updatedAt": "2026-12-15T05:48:00.000Z",
      "pinned": true,
      "favorite": true,
      "deletedAt": null
    }
  ],
  "preferences": {
    "filter": "all",
    "selectedId": "seed-welcome"
  }
}
```
