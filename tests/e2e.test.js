const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.resolve(__dirname, "..");
const INDEX_URL = pathToFileURL(path.join(ROOT, "index.html")).href;

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_PATH,
    path.join(path.dirname(process.execPath), "..", "node_modules", "playwright"),
    "playwright",
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (error) {
      // Try the next location.
    }
  }
  throw new Error("找不到 Playwright。请设置 PLAYWRIGHT_PATH，或先安装 Playwright。");
}

function browserExecutableCandidates() {
  const candidates = [
    process.env.BROWSER_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  return candidates.filter((candidate) => fs.existsSync(candidate));
}

const { chromium } = loadPlaywright();
let browser;

before(async () => {
  let lastError;
  for (const executablePath of browserExecutableCandidates()) {
    try {
      browser = await chromium.launch({ headless: true, executablePath });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    lastError = error;
  }
  if (!browser) throw lastError || new Error("无法启动 Chromium 浏览器");
});

after(async () => {
  if (browser) await browser.close();
});

async function openApp(options) {
  const config = options || {};
  const context = await browser.newContext({
    viewport: config.viewport || { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  await page.goto(INDEX_URL, { waitUntil: "load" });
  await page.waitForSelector(".note-card");
  return { context, page, errors };
}

async function createNote(page, title, content) {
  await page.locator("#new-note-button").click();
  if (title !== undefined) await page.locator("#note-title").fill(title);
  if (content !== undefined) await page.locator("#note-body").fill(content);
}

async function waitForSaved(page) {
  await page.waitForFunction(
    () => document.querySelector("#save-state-text")?.textContent === "已保存",
    null,
    { timeout: 3000 },
  );
}

test("桌面端初始布局：左侧笔记列表、右侧笔记内容，示例数据可见", async () => {
  const { context, page, errors } = await openApp();
  try {
    const sidebar = page.locator(".sidebar");
    const editor = page.locator(".editor-shell");
    assert.equal(await sidebar.isVisible(), true);
    assert.equal(await editor.isVisible(), true);

    const sidebarBox = await sidebar.boundingBox();
    const editorBox = await editor.boundingBox();
    assert.ok(sidebarBox.x < editorBox.x, "侧栏应位于编辑区左侧");
    assert.ok(Math.abs(sidebarBox.x + sidebarBox.width - editorBox.x) <= 1, "两个区域应左右紧邻");
    assert.ok(Math.abs(sidebarBox.y - editorBox.y) <= 1, "两个区域应从同一顶部位置开始");
    assert.ok(Math.abs(sidebarBox.height - 900) <= 1);
    assert.ok(editorBox.width > sidebarBox.width * 2, "右侧内容区应占主要宽度");

    assert.equal(await page.locator(".note-card").count(), 5);
    assert.equal(await page.locator(".note-card.is-active .card-title").textContent(), "欢迎来到拾页");
    assert.equal(await page.locator("#note-title").inputValue(), "欢迎来到拾页");
    assert.match(await page.locator("#note-body").inputValue(), /你好，欢迎来到拾页/);
    assert.equal(await page.locator("#count-all").textContent(), "5");
    assert.equal(await page.locator("#count-favorites").textContent(), "2");
    assert.equal(await page.locator("#count-trash").textContent(), "0");
    assert.equal(await page.locator("#theme-toggle").count(), 0, "顶部不应再显示主题切换按钮");
    assert.equal(await page.locator(".header-actions button").count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("新建与自动保存：编辑标题、正文后即时更新列表，刷新页面仍保留", async () => {
  const { context, page, errors } = await openApp();
  try {
    await createNote(page);
    assert.equal(await page.locator(".note-card").count(), 6);
    assert.equal(await page.locator("#note-title").inputValue(), "");
    assert.equal(await page.locator("#note-title").evaluate((node) => node === document.activeElement), true);

    const body = "## 今天要记住的事\n\n把复杂的问题写清楚，答案就会慢慢浮现。\n\n- 先完成，再完善";
    await page.locator("#note-title").fill("测试驱动笔记");
    await page.locator("#note-body").fill(body);

    assert.equal(await page.locator("#save-state-text").textContent(), "正在保存…");
    await waitForSaved(page);
    assert.equal(await page.locator(".note-card.is-active .card-title").textContent(), "测试驱动笔记");
    assert.match(await page.locator(".note-card.is-active .card-excerpt").textContent(), /把复杂的问题写清楚/);
    assert.match(await page.locator("#note-stats").textContent(), /字 · 约 1 分钟阅读/);
    assert.ok(await page.locator("#note-date").textContent().then((text) => text.startsWith("最后编辑于")));

    const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("shiye.notes.v1")));
    const newNote = persisted.notes.find((note) => note.title === "测试驱动笔记");
    assert.ok(newNote);
    assert.equal(newNote.content, body);
    assert.equal(persisted.notes.length, 6);

    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".note-card");
    assert.equal(await page.locator(".note-card").count(), 6);
    assert.equal(await page.locator(".note-card.is-active .card-title").textContent(), "测试驱动笔记");
    assert.equal(await page.locator("#note-title").inputValue(), "测试驱动笔记");
    assert.equal(await page.locator("#note-body").inputValue(), body);

    await page.keyboard.press("Control+s");
    await page.waitForSelector("#toast.is-visible");
    assert.equal(await page.locator("#toast-message").textContent(), "已保存到本机");
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("搜索、收藏筛选与空状态：结果会同步更新左侧列表和右侧内容", async () => {
  const { context, page, errors } = await openApp();
  try {
    const search = page.locator("#search-input");
    await search.fill("土地财政");
    assert.equal(await page.locator(".note-card").count(), 1);
    assert.equal(await page.locator(".note-card .card-title").textContent(), "阅读摘录 · 《置身事内》");
    assert.equal(await page.locator("#note-title").inputValue(), "阅读摘录 · 《置身事内》");
    assert.match(await page.locator("#list-title").textContent(), /土地财政/);
    assert.equal(await page.locator("#clear-search").isVisible(), true);

    await search.press("Escape");
    assert.equal(await search.inputValue(), "");
    assert.equal(await page.locator(".note-card").count(), 5);
    assert.equal(await search.evaluate((node) => node === document.activeElement), true);

    await page.locator('[data-filter="favorites"]').click();
    assert.equal(await page.locator(".note-card").count(), 2);
    assert.equal(await page.locator(".filter-tab.is-active").getAttribute("data-filter"), "favorites");
    assert.deepEqual(
      await page.locator(".note-card .card-title").allTextContents(),
      ["欢迎来到拾页", "阅读摘录 · 《置身事内》"],
    );

    await page.locator('[data-note-id="seed-reading"]').click();
    assert.equal(await page.locator("#note-title").inputValue(), "阅读摘录 · 《置身事内》");
    await page.locator("#favorite-button").click();
    assert.equal(await page.locator(".note-card").count(), 1);
    assert.equal(await page.locator("#note-title").inputValue(), "欢迎来到拾页");
    assert.equal(await page.locator("#toast-message").textContent(), "已取消收藏");

    await page.locator('[data-filter="all"]').click();
    await page.locator('[data-note-id="seed-reading"]').click();
    await page.locator("#favorite-button").click();
    assert.equal(await page.locator("#favorite-button").getAttribute("aria-pressed"), "true");

    await search.fill("zzzz-no-result");
    assert.equal(await page.locator(".note-card").count(), 0);
    assert.equal(await page.locator("#note-list .list-empty strong").textContent(), "没有找到相关笔记");
    assert.equal(await page.locator("#empty-title").textContent(), "没有匹配的笔记");
    await page.locator("#empty-action-button").click();
    assert.equal(await search.inputValue(), "");
    assert.equal(await page.locator(".note-card").count(), 5);

    await page.locator('[data-filter="trash"]').click();
    assert.equal(await page.locator("#note-list .list-empty strong").textContent(), "回收站是空的");
    assert.equal(await page.locator("#empty-title").textContent(), "回收站是空的");
    assert.equal(await page.locator("#empty-action-button").isVisible(), false);
    assert.equal(await page.locator("#active-note-actions").isVisible(), false);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("搜索中继续编辑：笔记改名后不会误写到其他笔记，清空搜索后结果正确", async () => {
  const { context, page, errors } = await openApp();
  try {
    const search = page.locator("#search-input");
    await search.fill("欢迎");
    assert.equal(await page.locator(".note-card").count(), 1);
    assert.equal(await page.locator("#note-title").inputValue(), "欢迎来到拾页");

    await page.locator("#note-title").fill("写给自己的第一封信");
    await page.locator("#note-body").fill("搜索词消失后，我仍然在编辑原来那篇笔记。");
    await waitForSaved(page);
    assert.equal(await page.locator(".note-card").count(), 0);
    assert.equal(await page.locator("#note-title").inputValue(), "写给自己的第一封信");
    assert.equal(await page.locator("#note-body").inputValue(), "搜索词消失后，我仍然在编辑原来那篇笔记。");

    const notes = await page.evaluate(() => JSON.parse(localStorage.getItem("shiye.notes.v1")).notes);
    const changed = notes.find((note) => note.id === "seed-welcome");
    const other = notes.find((note) => note.id === "seed-thinking");
    assert.equal(changed.title, "写给自己的第一封信");
    assert.equal(changed.content, "搜索词消失后，我仍然在编辑原来那篇笔记。");
    assert.equal(other.title, "把想法写成可以生长的笔记");
    assert.match(other.content, /让笔记成为思考的容器/);

    await page.locator("#clear-search").click();
    assert.equal(await page.locator(".note-card").count(), 5);
    assert.equal(await page.locator(".note-card.is-active .card-title").textContent(), "写给自己的第一封信");
    assert.equal(await page.locator("#note-body").inputValue(), "搜索词消失后，我仍然在编辑原来那篇笔记。");
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("标签、收藏、置顶、Markdown 预览与导出：完整编辑体验", async () => {
  const { context, page, errors } = await openApp();
  try {
    await createNote(page, "项目灵感", "先记录一个念头。");

    await page.locator("#tag-input").fill("设计");
    await page.locator("#tag-input").press("Enter");
    await page.locator("#tag-input").fill("#工作");
    await page.locator("#tag-input").press("Enter");
    assert.match(await page.locator(".tag-chip").nth(0).textContent(), /#设计/);
    assert.match(await page.locator(".tag-chip").nth(1).textContent(), /#工作/);
    assert.equal(await page.locator(".note-card.is-active .card-tag").count(), 2);

    await page.locator("#tag-input").fill("设计");
    await page.locator("#tag-input").press("Enter");
    assert.equal(await page.locator(".tag-chip").count(), 2);
    assert.equal(await page.locator("#toast-message").textContent(), "这个标签已经存在了");
    await page.locator('.tag-chip button[data-tag-index="0"]').click();
    assert.equal(await page.locator(".tag-chip").count(), 1);
    assert.match(await page.locator(".tag-chip").textContent(), /#工作/);

    await page.locator("#favorite-button").click();
    assert.equal(await page.locator("#favorite-button").getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("#favorite-button").getAttribute("aria-label"), "取消收藏");
    await page.locator("#pin-button").click();
    assert.equal(await page.locator("#pin-button").getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("#pin-button").getAttribute("aria-label"), "取消置顶");
    assert.equal(await page.locator(".note-card").first().locator(".card-title").textContent(), "项目灵感");
    assert.equal(await page.locator("#note-title").inputValue(), "项目灵感");

    const markdown =
      "## 预览标题\n\n这里有 **重点** 和 `code`。\n\n- [x] 已完成\n- [ ] 待处理\n\n> 一句引用\n\n<script>window.__xss = true</script>";
    await page.locator("#note-body").fill(markdown);
    await page.locator("#preview-mode-button").click();
    assert.equal(await page.locator("#note-body").isVisible(), false);
    assert.equal(await page.locator("#note-preview").isVisible(), true);
    assert.equal(await page.locator("#note-preview h2").textContent(), "预览标题");
    assert.equal(await page.locator("#note-preview strong").textContent(), "重点");
    assert.equal(await page.locator("#note-preview code").textContent(), "code");
    assert.equal(await page.locator('#note-preview input[type="checkbox"]').count(), 2);
    assert.equal(await page.locator('#note-preview input[type="checkbox"]:checked').count(), 1);
    assert.match(await page.locator("#note-preview blockquote").textContent(), /一句引用/);
    assert.equal(await page.locator("#note-preview script").count(), 0);
    assert.match(await page.locator("#note-preview").textContent(), /<script>window\.__xss = true<\/script>/);
    assert.equal(await page.evaluate(() => window.__xss), undefined);

    const downloadPromise = page.waitForEvent("download");
    await page.locator("#export-button").click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), "项目灵感.md");
    const downloadPath = await download.path();
    const exported = fs.readFileSync(downloadPath, "utf8");
    assert.match(exported, /^# 项目灵感\n\n## 预览标题/);
    assert.match(exported, /\*\*重点\*\*/);
    assert.equal(await page.locator("#toast-message").textContent(), "已导出 Markdown 文件");

    await waitForSaved(page);
    await page.locator("#edit-mode-button").click();
    assert.equal(await page.locator("#note-body").isVisible(), true);
    assert.equal(await page.locator("#note-body").evaluate((node) => node === document.activeElement), true);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("回收站全流程：删除可撤销、只读预览、恢复、永久删除与清空确认", async () => {
  const { context, page, errors } = await openApp();
  try {
    await createNote(page, "待删除的笔记", "这段内容先临时保存。");
    await page.locator("#delete-button").click();
    assert.equal(await page.locator(".note-card").count(), 5);
    assert.equal(await page.locator("#count-trash").textContent(), "1");
    assert.equal(await page.locator("#toast-message").textContent(), "已移到回收站");
    assert.equal(await page.locator("#toast-action").textContent(), "撤销");
    await page.locator("#toast-action").click();
    assert.equal(await page.locator(".note-card").count(), 6);
    assert.equal(await page.locator("#note-title").inputValue(), "待删除的笔记");
    assert.equal(await page.locator("#note-body").inputValue(), "这段内容先临时保存。");

    await page.locator("#delete-button").click();
    await page.locator('[data-filter="trash"]').click();
    assert.equal(await page.locator(".note-card").count(), 1);
    assert.equal(await page.locator(".note-card .card-title").textContent(), "待删除的笔记");
    assert.equal(await page.locator("#trash-banner").isVisible(), true);
    assert.equal(await page.locator("#note-title").isDisabled(), true);
    assert.equal(await page.locator("#note-body").isDisabled(), true);
    assert.equal(await page.locator("#edit-mode-button").isDisabled(), true);
    assert.equal(await page.locator("#preview-mode-button").getAttribute("aria-pressed"), "true");
    assert.match(await page.locator("#note-preview").textContent(), /这段内容先临时保存/);
    assert.equal(await page.locator("#active-note-actions").isVisible(), false);

    await page.locator("#restore-button").click();
    assert.equal(await page.locator(".note-card").count(), 0);
    assert.equal(await page.locator("#empty-title").textContent(), "回收站是空的");
    assert.equal(await page.locator("#toast-message").textContent(), "笔记已恢复，可以继续编辑");
    await page.locator('[data-filter="all"]').click();
    await page.locator(".note-card", { hasText: "待删除的笔记" }).click();
    assert.equal(await page.locator("#note-title").inputValue(), "待删除的笔记");

    await page.locator("#delete-button").click();
    await page.locator('[data-filter="trash"]').click();
    await page.locator("#destroy-button").click();
    assert.equal(await page.locator("#confirm-dialog").evaluate((dialog) => dialog.open), true);
    assert.match(await page.locator("#confirm-message").textContent(), /待删除的笔记/);
    await page.locator("#confirm-cancel-button").click();
    assert.equal(await page.locator(".note-card").count(), 1);

    await page.locator("#destroy-button").click();
    await page.locator("#confirm-ok-button").click();
    assert.equal(await page.locator(".note-card").count(), 0);
    assert.equal(await page.locator("#empty-title").textContent(), "回收站是空的");
    assert.equal(await page.locator("#toast-message").textContent(), "笔记已永久删除");

    await page.locator('[data-filter="all"]').click();
    await createNote(page, "回收站批量一", "一");
    await page.locator("#delete-button").click();
    await createNote(page, "回收站批量二", "二");
    await page.locator("#delete-button").click();
    assert.equal(await page.locator("#count-trash").textContent(), "2");
    await page.locator('[data-filter="trash"]').click();
    assert.equal(await page.locator(".note-card").count(), 2);
    await page.locator("#empty-trash-button").click();
    assert.match(await page.locator("#confirm-message").textContent(), /2 篇笔记/);
    await page.locator("#confirm-ok-button").click();
    assert.equal(await page.locator(".note-card").count(), 0);
    assert.equal(await page.locator("#count-trash").textContent(), "0");
    assert.equal(await page.locator("#toast-message").textContent(), "已永久删除 2 篇笔记");

    const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("shiye.notes.v1")));
    assert.equal(persisted.notes.length, 5, "回收站清空后应只剩初始示例笔记");
    assert.equal(persisted.notes.some((note) => note.title.startsWith("回收站批量")), false);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("快捷键：Ctrl+K、Alt+N、Esc 及刷新后的输入保留", async () => {
  const { context, page, errors } = await openApp();
  try {
    await page.keyboard.press("Control+k");
    assert.equal(await page.locator("#search-input").evaluate((node) => node === document.activeElement), true);
    await page.keyboard.type("周末");
    assert.equal(await page.locator(".note-card").count(), 1);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#search-input").inputValue(), "");
    assert.equal(await page.locator(".note-card").count(), 5);

    await page.locator("#note-title").click();
    await page.keyboard.press("Alt+n");
    assert.equal(await page.locator(".note-card").count(), 6);
    assert.equal(await page.locator("#note-title").inputValue(), "");
    assert.equal(await page.locator("#note-title").evaluate((node) => node === document.activeElement), true);
    await page.keyboard.type("用快捷键创建");
    assert.equal(await page.locator(".note-card.is-active .card-title").textContent(), "用快捷键创建");

    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".note-card");
    assert.equal(await page.locator(".note-card").count(), 6);
    assert.equal(await page.locator(".note-card.is-active .card-title").textContent(), "用快捷键创建");
    assert.equal(await page.locator("#note-title").inputValue(), "用快捷键创建");
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("本地数据损坏时：界面自动恢复示例笔记并提示用户", async () => {
  const { context, page, errors } = await openApp();
  try {
    await page.evaluate(() => localStorage.setItem("shiye.notes.v1", "{broken-json"));
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".note-card");
    assert.equal(await page.locator(".note-card").count(), 5);
    await page.waitForFunction(
      () =>
        document.querySelector("#toast")?.classList.contains("is-visible") &&
        /恢复示例笔记/.test(document.querySelector("#toast-message")?.textContent || ""),
      null,
      { timeout: 2500 },
    );
    const repaired = await page.evaluate(() => JSON.parse(localStorage.getItem("shiye.notes.v1")));
    assert.equal(repaired.notes.length, 5);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("移动端响应式：先显示列表，点击后进入内容，可返回并保留编辑", async () => {
  const { context, page, errors } = await openApp({ viewport: { width: 390, height: 844 } });
  try {
    assert.equal(await page.locator(".sidebar").isVisible(), true);
    assert.equal(await page.locator(".editor-shell").isVisible(), false);
    assert.equal(await page.locator("#app").getAttribute("data-mobile-view"), "list");
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth, "移动端列表不应出现横向溢出");

    await page.locator('[data-note-id="seed-reading"]').click();
    assert.equal(await page.locator("#app").getAttribute("data-mobile-view"), "editor");
    assert.equal(await page.locator(".sidebar").isVisible(), false);
    assert.equal(await page.locator(".editor-shell").isVisible(), true);
    assert.equal(await page.locator("#mobile-back-button").isVisible(), true);
    assert.equal(await page.locator("#note-title").inputValue(), "阅读摘录 · 《置身事内》");

    await page.locator("#note-title").fill("手机上的阅读笔记");
    await page.locator("#note-body").fill("在手机上也可以顺畅地编辑和自动保存。");
    await waitForSaved(page);
    const editorOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(editorOverflow.scrollWidth <= editorOverflow.innerWidth, "移动端编辑区不应横向溢出");

    await page.locator("#mobile-back-button").click();
    assert.equal(await page.locator("#app").getAttribute("data-mobile-view"), "list");
    assert.equal(await page.locator(".sidebar").isVisible(), true);
    assert.equal(await page.locator(".editor-shell").isVisible(), false);
    assert.equal(await page.locator(".note-card.is-active .card-title").textContent(), "手机上的阅读笔记");

    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".note-card");
    assert.equal(await page.locator(".editor-shell").isVisible(), false);
    assert.equal(await page.locator(".note-card.is-active .card-title").textContent(), "手机上的阅读笔记");
    await page.locator(".note-card.is-active").click();
    assert.equal(await page.locator("#note-body").inputValue(), "在手机上也可以顺畅地编辑和自动保存。");
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
