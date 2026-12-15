const test = require("node:test");
const assert = require("node:assert/strict");
const {
  STORAGE_KEY,
  createNoteStore,
  sanitizeTags,
  normalizeQuery,
  matchesQuery,
} = require("../note-store.js");

class MemoryStorage {
  constructor(initial) {
    this.data = new Map(Object.entries(initial || {}));
  }

  getItem(key) {
    return this.data.has(key) ? this.data.get(key) : null;
  }

  setItem(key, value) {
    this.data.set(key, String(value));
  }

  removeItem(key) {
    this.data.delete(key);
  }
}

function createClock(start) {
  let current = Date.parse(start || "2026-12-15T06:00:00.000Z");
  return {
    now: () => new Date(current),
    advance: (milliseconds) => {
      current += milliseconds;
      return new Date(current);
    },
  };
}

function createStore(options) {
  const config = options || {};
  const clock = config.clock || createClock();
  let id = 0;
  const storage = config.storage === undefined ? new MemoryStorage() : config.storage;
  const store = createNoteStore({
    storage,
    now: clock.now,
    idFactory: config.idFactory || (() => `created-${++id}`),
  });
  return { store, storage, clock };
}

test("首次打开会载入示例笔记，并保持置顶优先、时间倒序", () => {
  const { store } = createStore();
  const notes = store.list();

  assert.equal(notes.length, 5);
  assert.equal(notes[0].id, "seed-welcome");
  assert.equal(notes[0].pinned, true);
  assert.deepEqual(store.counts(), { all: 5, favorites: 2, trash: 0 });
  assert.equal(store.selected().id, "seed-welcome");
  assert.equal(store.getFilter(), "all");

  const unpinnedTimes = notes.slice(1).map((note) => Date.parse(note.updatedAt));
  assert.deepEqual(unpinnedTimes, [...unpinnedTimes].sort((a, b) => b - a));
});

test("新建笔记会清空查询、切回全部，并自动选中和持久化", () => {
  const { store, storage } = createStore();
  store.setFilter("favorites");
  store.setQuery("欢迎");

  const note = store.createNote({ title: "新想法", content: "记下来", tags: ["灵感", " 灵感 ", "#工作"] });

  assert.equal(note.id, "created-1");
  assert.equal(note.title, "新想法");
  assert.deepEqual(note.tags, ["灵感", "工作"]);
  assert.equal(store.getFilter(), "all");
  assert.equal(store.getQuery(), "");
  assert.equal(store.selected().id, note.id);
  assert.equal(store.list()[0].id, "seed-welcome");
  assert.equal(store.list()[1].id, note.id, "新笔记应排在置顶笔记之后、其他普通笔记之前");

  const persisted = JSON.parse(storage.getItem(STORAGE_KEY));
  assert.equal(persisted.notes.length, 6);
  assert.equal(persisted.preferences.selectedId, note.id);
});

test("编辑会更新内容与时间，回收站中的笔记不可被编辑", () => {
  const { store, clock } = createStore();
  const originalUpdatedAt = store.get("seed-welcome").updatedAt;
  clock.advance(60_000);

  const updated = store.updateNote("seed-welcome", {
    title: "新的标题",
    content: "新的正文",
    tags: ["a", "b", "a"],
    favorite: false,
    pinned: false,
  });

  assert.equal(updated.title, "新的标题");
  assert.equal(updated.content, "新的正文");
  assert.deepEqual(updated.tags, ["a", "b"]);
  assert.equal(updated.favorite, false);
  assert.equal(updated.pinned, false);
  assert.ok(Date.parse(updated.updatedAt) > Date.parse(originalUpdatedAt));

  const beforeNoTouch = updated.updatedAt;
  clock.advance(60_000);
  store.updateNote("seed-welcome", { favorite: true }, { touch: false });
  assert.equal(store.get("seed-welcome").updatedAt, beforeNoTouch);

  store.deleteNote("seed-welcome");
  assert.equal(store.updateNote("seed-welcome", { title: "不应生效" }), null);
  assert.equal(store.get("seed-welcome").title, "新的标题");
});

test("收藏列表里取消收藏会自动切换选中项；搜索中编辑标题不会切换编辑对象", () => {
  const { store } = createStore();
  store.setFilter("favorites");
  store.select("seed-reading");
  store.updateNote("seed-reading", { favorite: false });
  assert.equal(store.selected().id, "seed-welcome");

  store.setFilter("all");
  const fresh = store.createNote({ title: "独特标题", content: "普通正文" });
  store.setQuery("独特标题");
  assert.equal(store.selected().id, fresh.id);
  store.updateNote(fresh.id, { title: "已经改名" });
  assert.equal(store.selected().id, fresh.id, "标题不再命中搜索时也应保持编辑同一篇笔记");
  assert.equal(store.list().length, 0);
  store.updateNote(fresh.id, { content: "后续输入仍写入同一篇笔记" });
  assert.equal(store.get(fresh.id).content, "后续输入仍写入同一篇笔记");
  store.setQuery("");
  assert.equal(store.list().some((note) => note.id === fresh.id), true);
});

test("回收站支持软删除、恢复、永久删除与清空，且不会误删正常笔记", () => {
  const { store, clock } = createStore();
  const first = store.get("seed-welcome");
  assert.equal(first.pinned, true);

  clock.advance(10_000);
  store.deleteNote("seed-welcome");
  clock.advance(10_000);
  store.deleteNote("seed-thinking");

  assert.equal(store.get("seed-welcome").pinned, false);
  assert.deepEqual(store.counts(), { all: 3, favorites: 1, trash: 2 });
  assert.equal(store.getFilter(), "all");
  assert.equal(store.list().some((note) => note.deletedAt), false);
  assert.deepEqual(
    store.list({ filter: "trash" }).map((note) => note.id),
    ["seed-thinking", "seed-welcome"],
  );

  assert.equal(store.destroyNote("seed-reading"), false, "正常笔记不能被永久删除");
  assert.equal(store.restoreNote("seed-welcome").deletedAt, null);
  assert.equal(store.get("seed-welcome").pinned, false);

  assert.equal(store.destroyNote("seed-thinking"), true);
  assert.equal(store.get("seed-thinking"), null);
  assert.equal(store.emptyTrash(), 0);

  store.deleteNote("seed-weekend");
  store.deleteNote("seed-product");
  const before = store.list().length;
  const removed = store.emptyTrash();
  assert.equal(removed, 2);
  assert.equal(store.list().length, before);
  assert.equal(store.counts().trash, 0);
});

test("筛选、选择与搜索会始终保持选中项在当前可见列表中", () => {
  const { store } = createStore();

  store.setFilter("favorites");
  assert.equal(store.selected().id, "seed-welcome");
  assert.deepEqual(
    store.list().map((note) => note.id),
    ["seed-welcome", "seed-reading"],
  );

  store.setQuery("土地财政");
  assert.equal(store.list().length, 1);
  assert.equal(store.selected().id, "seed-reading");

  store.setQuery("完全不存在的关键词");
  assert.equal(store.list().length, 0);
  assert.equal(store.selected(), null);
  assert.equal(store.select("seed-welcome"), false);

  store.setFilter("all");
  store.setQuery("  写作   复述  ");
  assert.deepEqual(store.list().map((note) => note.id), ["seed-thinking"]);
  assert.equal(store.selected().id, "seed-thinking");

  store.setFilter("trash");
  assert.equal(store.selected(), null);
  assert.equal(store.setFilter("unknown"), "trash");
});

test("搜索不区分大小写，可匹配标题、正文和标签中的多个词", () => {
  const note = {
    title: "Weekly Review",
    content: "把 Project Alpha 的进展整理成清单",
    tags: ["工作", "Review"],
  };

  assert.equal(normalizeQuery("  WEEKLY  "), "weekly");
  assert.equal(matchesQuery(note, normalizeQuery("weekly alpha")), true);
  assert.equal(matchesQuery(note, normalizeQuery("alpha 工作")), true);
  assert.equal(matchesQuery(note, normalizeQuery("alpha 生活")), false);
  assert.equal(matchesQuery(note, ""), true);
});

test("标签会去掉井号、去重、限制长度和数量", () => {
  assert.deepEqual(sanitizeTags(null), []);
  assert.deepEqual(sanitizeTags([" #阅读 ", "阅读", "  随  记  ", "", "#"]), ["阅读", "随 记"]);
  assert.deepEqual(sanitizeTags(["12345678901234567890"]), ["1234567890123456"]);
  assert.equal(sanitizeTags(Array.from({ length: 20 }, (_, index) => `tag${index}`)).length, 8);
});

test("偏好设置会持久化，并在重新创建 store 后恢复", () => {
  const storage = new MemoryStorage();
  const first = createStore({ storage }).store;
  first.setFilter("favorites");
  first.select("seed-product");
  first.updateNote("seed-product", { favorite: true });
  first.select("seed-product");

  const second = createStore({ storage }).store;
  assert.equal(second.getFilter(), "favorites");
  assert.equal(second.selected().id, "seed-product");
});

test("损坏的本地数据会安全回退，并给出提示", () => {
  const storage = new MemoryStorage({ [STORAGE_KEY]: "{not-json" });
  const { store } = createStore({ storage });

  assert.equal(store.list().length, 5);
  assert.match(store.getLoadWarning(), /恢复示例笔记/);
  assert.doesNotThrow(() => JSON.parse(storage.getItem(STORAGE_KEY)));
});

test("合法但包含脏条目的数据会被清理，空笔记列表不会被示例数据覆盖", () => {
  const dirty = {
    version: 1,
    notes: [
      null,
      { id: "", title: "invalid" },
      {
        id: "ok",
        title: 123,
        content: null,
        tags: ["  #tag ", "tag"],
        createdAt: "bad-date",
        updatedAt: "2026-12-10T00:00:00.000Z",
        pinned: true,
        favorite: 1,
        deletedAt: null,
      },
      { id: "ok", title: "duplicate" },
    ],
    preferences: { theme: "dark", filter: "invalid", selectedId: "missing" },
  };
  const storage = new MemoryStorage({ [STORAGE_KEY]: JSON.stringify(dirty) });
  const { store } = createStore({ storage });

  assert.equal(store.list().length, 1);
  assert.equal(store.selected().id, "ok");
  assert.equal(store.get("ok").title, "");
  assert.equal(store.get("ok").content, "");
  assert.deepEqual(store.get("ok").tags, ["tag"]);
  assert.equal(store.get("ok").favorite, true);
  assert.deepEqual(store.exportData().preferences, { filter: "all", selectedId: "ok" });
  assert.equal("theme" in store.exportData().preferences, false, "旧版主题偏好会被清理");

  const emptyStorage = new MemoryStorage({
    [STORAGE_KEY]: JSON.stringify({ notes: [], preferences: {} }),
  });
  const empty = createStore({ storage: emptyStorage }).store;
  assert.equal(empty.list().length, 0);
  assert.equal(empty.selected(), null);
  assert.equal(empty.emptyTrash(), 0);
});

test("存储写入失败时仍可编辑，并暴露错误供界面提示", () => {
  const brokenStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  const { store } = createStore({ storage: brokenStorage });

  assert.ok(store.getWriteError());
  const created = store.createNote({ title: "仍可编辑" });
  assert.equal(created.title, "仍可编辑");
  assert.equal(store.selected().id, created.id);
});
