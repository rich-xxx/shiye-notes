(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.NoteStore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORAGE_KEY = "shiye.notes.v1";
  const VERSION = 1;
  const FILTERS = ["all", "favorites", "trash"];

  const DEFAULT_PREFERENCES = {
    filter: "all",
    selectedId: null,
  };

  function createSeedNotes(nowValue) {
    const nowMs = new Date(nowValue).getTime();
    const at = (minutesAgo) => new Date(nowMs - minutesAgo * 60 * 1000).toISOString();

    return [
      {
        id: "seed-welcome",
        title: "欢迎来到拾页",
        content:
          "## 你好，欢迎来到拾页\n\n这里是一处安静的角落，用来收藏想法、计划和那些不想忘记的瞬间。\n\n- 在左侧点击「新建笔记」，随时记下此刻\n- 输入内容会自动保存在这台设备上\n- 试试 `Ctrl / ⌘ + K`，快速搜索标题、正文和标签\n\n> 好的工具不必喧哗，它只是安静地待在手边。\n\n准备好了吗？从写下第一句话开始吧。",
        tags: ["指南"],
        createdAt: at(60 * 24 * 3),
        updatedAt: at(12),
        pinned: true,
        favorite: true,
        deletedAt: null,
      },
      {
        id: "seed-thinking",
        title: "把想法写成可以生长的笔记",
        content:
          "## 让笔记成为思考的容器\n\n收藏信息很容易，真正困难的是把信息变成自己的理解。一篇好的笔记，不应该只是摘抄，而应该留下自己的问题、联想和下一步。\n\n### 可以试试这三个习惯\n\n1. 用自己的话复述核心观点\n2. 写下它和已有经验的联系\n3. 为它留一个可以继续追问的问题\n\n**写下来，不是为了记住全部，而是为了知道该往哪里想。**",
        tags: ["思考", "写作"],
        createdAt: at(60 * 24 * 6),
        updatedAt: at(60 * 2 + 18),
        pinned: false,
        favorite: false,
        deletedAt: null,
      },
      {
        id: "seed-weekend",
        title: "周末清单：给生活留一点空白",
        content:
          "## 这个周末，不赶时间\n\n- [x] 去菜市场买一束当季的花\n- [ ] 把阳台的椅子擦干净，晒一会儿太阳\n- [ ] 读完床头放了很久的那本小说\n- [ ] 给自己做一顿慢慢吃的饭\n\n---\n\n允许计划里有一整个下午什么都没有安排。",
        tags: ["生活"],
        createdAt: at(60 * 24 * 2),
        updatedAt: at(60 * 24 + 35),
        pinned: false,
        favorite: false,
        deletedAt: null,
      },
      {
        id: "seed-reading",
        title: "阅读摘录 · 《置身事内》",
        content:
          "> 在成功的经济体中，经济政策一定是务实的，不是意识形态化的。清楚游戏规则，才能更好地参与其中。\n\n## 读后随记\n\n理解一件事，不能只看它最终呈现的样子，还要看它一路走来经历了哪些约束和选择。\n\n- **关键词**：地方政府、土地财政、城市化\n- **继续追问**：一项政策在落地时，会被哪些现实条件重新塑形？\n\n下次读第二章时，回来补充自己的答案。",
        tags: ["阅读"],
        createdAt: at(60 * 24 * 4),
        updatedAt: at(60 * 48 + 20),
        pinned: false,
        favorite: true,
        deletedAt: null,
      },
      {
        id: "seed-product",
        title: "产品灵感：更安静的工具",
        content:
          "## 一个更安静的工具，应该是什么样？\n\n它不急着用红点提醒你，也不把每一个点击都变成数据。它尊重注意力，在需要时出现，不需要时退到身后。\n\n- 默认克制，让内容成为视觉的中心\n- 每一个动画都应该解释状态，而不是炫技\n- 重要的操作可以撤回，危险的操作需要确认\n\n*少一点打扰，多一点专注。*",
        tags: ["灵感", "产品"],
        createdAt: at(60 * 24 * 8),
        updatedAt: at(60 * 24 * 4 + 52),
        pinned: false,
        favorite: false,
        deletedAt: null,
      },
    ];
  }

  function normalizeQuery(query) {
    return String(query || "")
      .trim()
      .toLocaleLowerCase();
  }

  function sanitizeTags(tags) {
    if (!Array.isArray(tags)) return [];
    const seen = new Set();
    const clean = [];

    for (const rawTag of tags) {
      const tag = String(rawTag == null ? "" : rawTag)
        .trim()
        .replace(/^#+/, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 16);
      const key = tag.toLocaleLowerCase();
      if (tag && !seen.has(key)) {
        seen.add(key);
        clean.push(tag);
      }
      if (clean.length >= 8) break;
    }

    return clean;
  }

  function isValidDate(value) {
    return typeof value === "string" && !Number.isNaN(Date.parse(value));
  }

  function sanitizeNote(raw, fallbackDate) {
    if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !raw.id.trim()) {
      return null;
    }

    const createdAt = isValidDate(raw.createdAt) ? raw.createdAt : fallbackDate;
    const updatedAt = isValidDate(raw.updatedAt) ? raw.updatedAt : createdAt;

    return {
      id: raw.id.trim(),
      title: typeof raw.title === "string" ? raw.title.slice(0, 200) : "",
      content: typeof raw.content === "string" ? raw.content.slice(0, 200000) : "",
      tags: sanitizeTags(raw.tags),
      createdAt,
      updatedAt,
      pinned: Boolean(raw.pinned) && !raw.deletedAt,
      favorite: Boolean(raw.favorite),
      deletedAt: isValidDate(raw.deletedAt) ? raw.deletedAt : null,
    };
  }

  function compareActiveNotes(a, b) {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  }

  function compareTrashNotes(a, b) {
    return Date.parse(b.deletedAt) - Date.parse(a.deletedAt);
  }

  function matchesQuery(note, query) {
    if (!query) return true;
    const haystack = [note.title, note.content, note.tags.join(" ")].join("\n").toLocaleLowerCase();
    return query
      .split(/\s+/)
      .filter(Boolean)
      .every((token) => haystack.includes(token));
  }

  function createNoteStore(options) {
    const config = options || {};
    const storage = config.storage || null;
    const now = typeof config.now === "function" ? config.now : () => new Date();
    let sequence = 0;
    const idFactory =
      typeof config.idFactory === "function"
        ? config.idFactory
        : () => {
            sequence += 1;
            const random =
              typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                ? crypto.randomUUID()
                : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
            return `note-${sequence}-${random}`;
          };

    let state;
    let query = "";
    let loadWarning = null;
    let writeError = null;

    function currentNow() {
      const value = now();
      const date = value instanceof Date ? value : new Date(value);
      return Number.isNaN(date.getTime()) ? new Date() : date;
    }

    function nowIso() {
      return currentNow().toISOString();
    }

    function persist() {
      if (!storage) return true;
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(state));
        writeError = null;
        return true;
      } catch (error) {
        writeError = error;
        return false;
      }
    }

    function ensureSelection() {
      const visible = list();
      const selectedId = state.preferences.selectedId;
      if (!visible.some((note) => note.id === selectedId)) {
        state.preferences.selectedId = visible.length ? visible[0].id : null;
      }
    }

    function load() {
      const fallbackDate = nowIso();
      let raw = null;

      if (storage) {
        try {
          raw = storage.getItem(STORAGE_KEY);
        } catch (error) {
          writeError = error;
        }
      }

      if (raw == null) {
        state = {
          version: VERSION,
          notes: createSeedNotes(fallbackDate),
          preferences: { ...DEFAULT_PREFERENCES },
        };
        ensureSelection();
        persist();
        return;
      }

      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.notes)) {
          throw new Error("Invalid note data");
        }

        const seenIds = new Set();
        const notes = [];
        for (const item of parsed.notes) {
          const note = sanitizeNote(item, fallbackDate);
          if (note && !seenIds.has(note.id)) {
            seenIds.add(note.id);
            notes.push(note);
          }
        }

        const savedPrefs =
          parsed.preferences && typeof parsed.preferences === "object" ? parsed.preferences : {};
        state = {
          version: VERSION,
          notes,
          preferences: {
            filter: FILTERS.includes(savedPrefs.filter) ? savedPrefs.filter : "all",
            selectedId: typeof savedPrefs.selectedId === "string" ? savedPrefs.selectedId : null,
          },
        };
        ensureSelection();
      } catch (error) {
        loadWarning = "本地笔记数据无法读取，已为你恢复示例笔记。";
        state = {
          version: VERSION,
          notes: createSeedNotes(fallbackDate),
          preferences: { ...DEFAULT_PREFERENCES },
        };
        ensureSelection();
        persist();
      }
    }

    function list(custom) {
      const opts = custom || {};
      const filter = FILTERS.includes(opts.filter) ? opts.filter : state.preferences.filter;
      const normalizedQuery = normalizeQuery(
        Object.prototype.hasOwnProperty.call(opts, "query") ? opts.query : query,
      );

      let notes;
      if (filter === "trash") {
        notes = state.notes.filter((note) => Boolean(note.deletedAt));
        notes.sort(compareTrashNotes);
      } else if (filter === "favorites") {
        notes = state.notes.filter((note) => !note.deletedAt && note.favorite);
        notes.sort(compareActiveNotes);
      } else {
        notes = state.notes.filter((note) => !note.deletedAt);
        notes.sort(compareActiveNotes);
      }

      return notes.filter((note) => matchesQuery(note, normalizedQuery));
    }

    function get(id) {
      return state.notes.find((note) => note.id === id) || null;
    }

    function selected() {
      return get(state.preferences.selectedId);
    }

    function counts() {
      let all = 0;
      let favorites = 0;
      let trash = 0;
      for (const note of state.notes) {
        if (note.deletedAt) {
          trash += 1;
        } else {
          all += 1;
          if (note.favorite) favorites += 1;
        }
      }
      return { all, favorites, trash };
    }

    function setFilter(filter) {
      if (!FILTERS.includes(filter)) return state.preferences.filter;
      state.preferences.filter = filter;
      ensureSelection();
      persist();
      return filter;
    }

    function setQuery(nextQuery) {
      query = String(nextQuery == null ? "" : nextQuery).slice(0, 120);
      ensureSelection();
      return query;
    }

    function select(id) {
      if (!list().some((note) => note.id === id)) return false;
      state.preferences.selectedId = id;
      persist();
      return true;
    }

    function createNote(initial) {
      const fields = initial && typeof initial === "object" ? initial : {};
      const timestamp = nowIso();
      const note = {
        id: String(idFactory()),
        title: typeof fields.title === "string" ? fields.title.slice(0, 200) : "",
        content: typeof fields.content === "string" ? fields.content.slice(0, 200000) : "",
        tags: sanitizeTags(fields.tags),
        createdAt: timestamp,
        updatedAt: timestamp,
        pinned: false,
        favorite: false,
        deletedAt: null,
      };

      state.notes.push(note);
      state.preferences.filter = "all";
      state.preferences.selectedId = note.id;
      query = "";
      persist();
      return note;
    }

    function updateNote(id, patch, updateOptions) {
      const note = get(id);
      if (!note || note.deletedAt) return null;

      const changes = patch && typeof patch === "object" ? patch : {};
      const favoriteChanged =
        typeof changes.favorite === "boolean" && changes.favorite !== note.favorite;
      if (typeof changes.title === "string") note.title = changes.title.slice(0, 200);
      if (typeof changes.content === "string") note.content = changes.content.slice(0, 200000);
      if (Object.prototype.hasOwnProperty.call(changes, "tags")) {
        note.tags = sanitizeTags(changes.tags);
      }
      if (typeof changes.favorite === "boolean") note.favorite = changes.favorite;
      if (typeof changes.pinned === "boolean") note.pinned = changes.pinned;

      const shouldTouch = !updateOptions || updateOptions.touch !== false;
      if (shouldTouch) note.updatedAt = nowIso();
      // 取消收藏可能让当前笔记离开「收藏」列表，此时需要切换到下一条可见笔记。
      // 标题/正文/标签的编辑则保留当前选中项，避免搜索过程中改字时切换编辑对象。
      if (favoriteChanged) ensureSelection();
      persist();
      return note;
    }

    function deleteNote(id) {
      const note = get(id);
      if (!note || note.deletedAt) return null;
      note.deletedAt = nowIso();
      note.pinned = false;
      persist();
      ensureSelection();
      return note;
    }

    function restoreNote(id) {
      const note = get(id);
      if (!note || !note.deletedAt) return null;
      note.deletedAt = null;
      note.updatedAt = nowIso();
      persist();
      ensureSelection();
      return note;
    }

    function destroyNote(id) {
      const note = get(id);
      if (!note || !note.deletedAt) return false;
      state.notes = state.notes.filter((item) => item.id !== id);
      persist();
      ensureSelection();
      return true;
    }

    function emptyTrash() {
      const before = state.notes.length;
      state.notes = state.notes.filter((note) => !note.deletedAt);
      ensureSelection();
      if (state.notes.length !== before) persist();
      return before - state.notes.length;
    }

    function exportData() {
      return JSON.parse(JSON.stringify(state));
    }

    load();

    return {
      list,
      get,
      selected,
      counts,
      setFilter,
      setQuery,
      select,
      createNote,
      updateNote,
      deleteNote,
      restoreNote,
      destroyNote,
      emptyTrash,
      exportData,
      getFilter: () => state.preferences.filter,
      getQuery: () => query,
      getLoadWarning: () => loadWarning,
      getWriteError: () => writeError,
    };
  }

  return {
    STORAGE_KEY,
    VERSION,
    FILTERS,
    DEFAULT_PREFERENCES,
    createSeedNotes,
    createNoteStore,
    sanitizeTags,
    normalizeQuery,
    matchesQuery,
  };
});
