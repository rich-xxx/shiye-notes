(function () {
  "use strict";

  const { createNoteStore, sanitizeTags } = window.NoteStore;
  const { renderMarkdown, escapeHtml } = window.MarkdownLite;

  function getSafeStorage() {
    try {
      const candidate = window.localStorage;
      const probe = "shiye.storage.probe";
      candidate.setItem(probe, "1");
      candidate.removeItem(probe);
      return candidate;
    } catch (error) {
      return null;
    }
  }

  const storage = getSafeStorage();
  const store = createNoteStore({ storage });

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  const refs = {
    app: $("#app"),
    brandHome: $("#brand-home"),
    newNoteButton: $("#new-note-button"),
    searchInput: $("#search-input"),
    searchShortcut: $("#search-shortcut"),
    clearSearch: $("#clear-search"),
    filterTabs: $$(".filter-tab"),
    countAll: $("#count-all"),
    countFavorites: $("#count-favorites"),
    countTrash: $("#count-trash"),
    listEyebrow: $("#list-eyebrow"),
    listTitle: $("#list-title"),
    listCount: $("#list-count"),
    emptyTrashButton: $("#empty-trash-button"),
    noteList: $("#note-list"),
    editorShell: $(".editor-shell"),
    mobileBackButton: $("#mobile-back-button"),
    contextLabel: $("#context-label"),
    saveState: $("#save-state"),
    saveStateText: $("#save-state-text"),
    activeNoteActions: $("#active-note-actions"),
    toolbarDivider: $(".toolbar-divider"),
    favoriteButton: $("#favorite-button"),
    pinButton: $("#pin-button"),
    exportButton: $("#export-button"),
    deleteButton: $("#delete-button"),
    trashBanner: $("#trash-banner"),
    restoreButton: $("#restore-button"),
    destroyButton: $("#destroy-button"),
    editorScroll: $("#editor-scroll"),
    document: $("#note-document"),
    titleInput: $("#note-title"),
    noteDate: $("#note-date"),
    noteStats: $("#note-stats"),
    editModeButton: $("#edit-mode-button"),
    previewModeButton: $("#preview-mode-button"),
    tagsRow: $("#tags-row"),
    tagList: $("#tag-list"),
    tagInput: $("#tag-input"),
    noteBody: $("#note-body"),
    notePreview: $("#note-preview"),
    emptyState: $("#empty-state"),
    emptyTitle: $("#empty-title"),
    emptyEyebrow: $("#empty-eyebrow"),
    emptyDescription: $("#empty-description"),
    emptyActionButton: $("#empty-action-button"),
    emptyActionLabel: $("#empty-action-label"),
    toast: $("#toast"),
    toastMessage: $("#toast-message"),
    toastAction: $("#toast-action"),
    confirmDialog: $("#confirm-dialog"),
    confirmTitle: $("#confirm-title"),
    confirmMessage: $("#confirm-message"),
    confirmOkButton: $("#confirm-ok-button"),
    confirmCancelButton: $("#confirm-cancel-button"),
    liveRegion: $("#live-region"),
  };

  let viewMode = "edit";
  let mobileView = "list";
  let lastRenderedNoteId = null;
  let saveTimer = null;
  let toastTimer = null;
  let toastActionHandler = null;
  let confirmResolver = null;

  const isMobileLayout = () => window.matchMedia("(max-width: 860px)").matches;

  function displayTitle(note) {
    return note.title.trim() || "无标题笔记";
  }

  function plainText(markdown) {
    return String(markdown || "")
      .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[\w+-]*/g, " "))
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      .replace(/^\s*>\s?/gm, "")
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
      .replace(/[*_~`]/g, "")
      .replace(/^\s*(?:-{3,}|\*(?:\s*\*){2,})\s*$/gm, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function excerptFor(note) {
    const text = plainText(note.content);
    if (!text) return "还没有正文，点击开始书写…";
    return text.length > 92 ? `${text.slice(0, 92)}…` : text;
  }

  function relativeTime(iso) {
    const time = Date.parse(iso);
    if (Number.isNaN(time)) return "";

    const now = new Date();
    const diff = Math.max(0, now.getTime() - time);
    const minute = 60 * 1000;
    const hour = 60 * minute;
    const day = 24 * hour;

    if (diff < minute) return "刚刚";
    if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
    if (diff < day) return `${Math.floor(diff / hour)} 小时前`;

    const date = new Date(time);
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const calendarDays = Math.round((startOfToday - startOfDate) / day);

    if (calendarDays === 1) return "昨天";
    if (date.getFullYear() === now.getFullYear()) {
      return `${date.getMonth() + 1}月${date.getDate()}日`;
    }
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function fullDate(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${pad(
      date.getHours(),
    )}:${pad(date.getMinutes())}`;
  }

  function statsFor(content) {
    const characters = plainText(content).replace(/\s/g, "").length;
    if (!characters) return "0 字";
    return `${characters} 字 · 约 ${Math.max(1, Math.ceil(characters / 300))} 分钟阅读`;
  }

  function syncShortcutLabel() {
    const isApple = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");
    refs.searchShortcut.textContent = isApple ? "⌘ K" : "Ctrl K";
  }

  function setMobileView(nextView) {
    mobileView = nextView === "editor" ? "editor" : "list";
    refs.app.dataset.mobileView = mobileView;
  }

  function setSaveState(kind, text) {
    refs.saveState.classList.toggle("is-saving", kind === "saving");
    refs.saveState.classList.toggle("is-error", kind === "error");
    refs.saveStateText.textContent = text;
  }

  function settledSaveState() {
    if (!storage) {
      setSaveState("error", "仅本次会话");
      return;
    }
    if (store.getWriteError()) {
      setSaveState("error", "保存失败");
      return;
    }
    setSaveState("saved", "已保存");
  }

  function markSaving() {
    window.clearTimeout(saveTimer);
    setSaveState("saving", "正在保存…");
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      settledSaveState();
    }, 420);
  }

  function announce(message) {
    refs.liveRegion.textContent = "";
    window.setTimeout(() => {
      refs.liveRegion.textContent = message;
    }, 20);
  }

  function hideToast() {
    window.clearTimeout(toastTimer);
    toastTimer = null;
    toastActionHandler = null;
    refs.toast.classList.remove("is-visible");
    window.setTimeout(() => {
      if (!refs.toast.classList.contains("is-visible")) refs.toast.hidden = true;
    }, 210);
  }

  function showToast(message, options) {
    const config = options || {};
    window.clearTimeout(toastTimer);
    toastActionHandler = typeof config.onAction === "function" ? config.onAction : null;
    refs.toastMessage.textContent = message;
    refs.toastAction.hidden = !toastActionHandler;
    refs.toastAction.textContent = config.actionLabel || "";
    refs.toast.hidden = false;
    window.requestAnimationFrame(() => {
      refs.toast.classList.add("is-visible");
    });
    announce(message);
    toastTimer = window.setTimeout(hideToast, config.duration || 4800);
  }

  function confirmAction(config) {
    if (refs.confirmDialog.open) finishConfirm("cancel");
    refs.confirmTitle.textContent = config.title;
    refs.confirmMessage.textContent = config.message;
    refs.confirmOkButton.textContent = config.confirmLabel || "确认";
    refs.confirmCancelButton.textContent = config.cancelLabel || "再想想";
    refs.confirmOkButton.value = "confirm";
    refs.confirmCancelButton.value = "cancel";
    refs.confirmDialog.returnValue = "cancel";
    refs.confirmDialog.showModal();
    refs.confirmCancelButton.focus();

    return new Promise((resolve) => {
      confirmResolver = resolve;
    });
  }

  function finishConfirm(choice) {
    const resolver = confirmResolver;
    confirmResolver = null;
    if (refs.confirmDialog.open) refs.confirmDialog.close(choice);
    if (resolver) resolver(choice === "confirm");
  }

  function renderFilters() {
    const filter = store.getFilter();
    const counts = store.counts();
    refs.countAll.textContent = String(counts.all);
    refs.countFavorites.textContent = String(counts.favorites);
    refs.countTrash.textContent = String(counts.trash);

    for (const tab of refs.filterTabs) {
      const active = tab.dataset.filter === filter;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  function renderListHeading(items) {
    const filter = store.getFilter();
    const query = store.getQuery().trim();
    const labels = {
      all: { eyebrow: "我的笔记", title: "最近编辑" },
      favorites: { eyebrow: "值得重读", title: "我的收藏" },
      trash: { eyebrow: "暂存于此", title: "回收站" },
    };

    refs.listEyebrow.textContent = query ? "搜索结果" : labels[filter].eyebrow;
    refs.listTitle.textContent = query
      ? `“${query.length > 16 ? `${query.slice(0, 16)}…` : query}”`
      : labels[filter].title;
    refs.listCount.textContent = `${items.length} 篇`;
    refs.emptyTrashButton.hidden = !(filter === "trash" && items.length > 0);
  }

  function statusIcons(note) {
    if (note.deletedAt) {
      return `<span class="card-status-icons" aria-hidden="true"><svg><use href="#icon-trash"></use></svg></span>`;
    }

    const icons = [];
    if (note.favorite) {
      icons.push(`<svg class="is-favorite"><use href="#icon-star"></use></svg>`);
    }
    if (note.pinned) {
      icons.push(`<svg><use href="#icon-pin"></use></svg>`);
    }
    return icons.length
      ? `<span class="card-status-icons" aria-hidden="true">${icons.join("")}</span>`
      : "";
  }

  function emptyListMarkup() {
    const filter = store.getFilter();
    const query = store.getQuery().trim();
    if (query) {
      return `
        <div class="list-empty">
          <span class="list-empty-icon" aria-hidden="true"><svg><use href="#icon-search"></use></svg></span>
          <strong>没有找到相关笔记</strong>
          <span>换个关键词，或者清空搜索再试试。</span>
          <button type="button" data-empty-action="clear-search">清空搜索</button>
        </div>`;
    }
    if (filter === "trash") {
      return `
        <div class="list-empty">
          <span class="list-empty-icon" aria-hidden="true"><svg><use href="#icon-inbox"></use></svg></span>
          <strong>回收站是空的</strong>
          <span>删除的笔记会暂时留在这里，你随时可以恢复。</span>
        </div>`;
    }
    if (filter === "favorites") {
      return `
        <div class="list-empty">
          <span class="list-empty-icon" aria-hidden="true"><svg><use href="#icon-star"></use></svg></span>
          <strong>还没有收藏</strong>
          <span>点亮笔记上方的星标，值得重读的内容会出现在这里。</span>
        </div>`;
    }
    return `
      <div class="list-empty">
        <span class="list-empty-icon" aria-hidden="true"><svg><use href="#icon-note"></use></svg></span>
        <strong>还没有笔记</strong>
        <span>写下此刻的念头，它会安静地等在这里。</span>
        <button type="button" data-empty-action="new-note">新建第一篇</button>
      </div>`;
  }

  function renderList(options) {
    const opts = options || {};
    const items = store.list();
    const selectedId = store.selected() ? store.selected().id : null;
    const previousScroll = refs.noteList.scrollTop;

    renderListHeading(items);

    if (!items.length) {
      refs.noteList.innerHTML = emptyListMarkup();
      refs.noteList.scrollTop = 0;
      return;
    }

    refs.noteList.innerHTML = items
      .map((note) => {
        const active = note.id === selectedId;
        const tags = note.tags.slice(0, 3);
        const category = note.tags[0] || "未分类";
        const timeLabel = relativeTime(note.deletedAt || note.updatedAt);
        const hiddenTagCount = Math.max(0, note.tags.length - tags.length);
        const tagsMarkup = tags.length
          ? `<span class="card-tags" aria-label="标签">${tags
              .map((tag) => `<span class="card-tag">#${escapeHtml(tag)}</span>`)
              .join("")}${
              hiddenTagCount
                ? `<span class="card-tag">+${hiddenTagCount}</span>`
                : ""
            }</span>`
          : "";

        return `
          <button
            class="note-card${active ? " is-active" : ""}"
            type="button"
            data-note-id="${escapeHtml(note.id)}"
            ${active ? 'aria-current="true"' : ""}
            aria-label="${escapeHtml(displayTitle(note))}，${tagsMarkup ? `标签 ${escapeHtml(note.tags.join("、"))}，` : ""}${escapeHtml(timeLabel)}"
          >
            <span class="note-card-top">
              <span class="card-category"><span class="category-dot"></span>${escapeHtml(category)}</span>
              <span class="card-top-right">
                ${statusIcons(note)}
                <span class="card-time">${escapeHtml(timeLabel)}</span>
              </span>
            </span>
            <span class="card-title">${escapeHtml(displayTitle(note))}</span>
            <span class="card-excerpt">${escapeHtml(excerptFor(note))}</span>
            ${tagsMarkup}
          </button>`;
      })
      .join("");

    refs.noteList.scrollTop = opts.resetScroll ? 0 : previousScroll;
    if (opts.revealActive) {
      const activeCard = refs.noteList.querySelector(".note-card.is-active");
      if (activeCard) activeCard.scrollIntoView({ block: "nearest" });
    }
  }

  function renderTags(note, readOnly) {
    refs.tagsRow.classList.toggle("is-readonly", readOnly);
    refs.tagInput.disabled = readOnly;
    refs.tagInput.value = "";
    refs.tagInput.placeholder = note.tags.length >= 8 ? "最多 8 个标签" : "添加标签…";
    refs.tagList.innerHTML = note.tags
      .map(
        (tag, index) => `
          <span class="tag-chip">
            #${escapeHtml(tag)}
            <button type="button" data-tag-index="${index}" aria-label="移除标签 ${escapeHtml(tag)}" title="移除标签">
              <svg aria-hidden="true"><use href="#icon-x"></use></svg>
            </button>
          </span>`,
      )
      .join("");
  }

  function resizeBody() {
    refs.noteBody.style.height = "auto";
    refs.noteBody.style.height = `${Math.max(refs.noteBody.scrollHeight, 380)}px`;
  }

  function applyViewMode() {
    const note = store.selected();
    const isTrash = Boolean(note && note.deletedAt);
    const showPreview = viewMode === "preview";

    refs.editModeButton.disabled = isTrash;
    refs.previewModeButton.disabled = false;
    refs.editModeButton.classList.toggle("is-active", !showPreview);
    refs.previewModeButton.classList.toggle("is-active", showPreview);
    refs.editModeButton.setAttribute("aria-pressed", !showPreview ? "true" : "false");
    refs.previewModeButton.setAttribute("aria-pressed", showPreview ? "true" : "false");

    refs.noteBody.hidden = showPreview;
    refs.notePreview.hidden = !showPreview;

    if (showPreview) {
      const rendered = renderMarkdown(note ? note.content : "");
      refs.notePreview.innerHTML =
        rendered ||
        '<div class="markdown-placeholder">这里还没有内容。<br>切回编辑，写下第一句话吧。</div>';
    } else {
      resizeBody();
    }
  }

  function updateMeta(note) {
    refs.noteDate.textContent = `最后编辑于 ${fullDate(note.updatedAt)}`;
    refs.noteStats.textContent = statsFor(note.content);
  }

  function updateToolbar(note) {
    const editable = Boolean(note && !note.deletedAt);
    const isTrash = Boolean(note && note.deletedAt);

    refs.activeNoteActions.hidden = !editable;
    refs.saveState.hidden = !editable;
    refs.toolbarDivider.hidden = !editable;
    refs.editorShell.classList.toggle("is-trash-view", isTrash);
    refs.trashBanner.hidden = !isTrash;

    if (editable) {
      const favoriteLabel = note.favorite ? "取消收藏" : "收藏笔记";
      const pinLabel = note.pinned ? "取消置顶" : "置顶笔记";
      refs.favoriteButton.classList.toggle("is-active", note.favorite);
      refs.favoriteButton.setAttribute("aria-pressed", note.favorite ? "true" : "false");
      refs.favoriteButton.setAttribute("aria-label", favoriteLabel);
      refs.favoriteButton.title = favoriteLabel;
      refs.pinButton.classList.toggle("is-active", note.pinned);
      refs.pinButton.setAttribute("aria-pressed", note.pinned ? "true" : "false");
      refs.pinButton.setAttribute("aria-label", pinLabel);
      refs.pinButton.title = pinLabel;
    }

    if (isTrash) {
      refs.contextLabel.textContent = "回收站中的笔记";
    } else if (note) {
      refs.contextLabel.textContent = store.getFilter() === "favorites" ? "收藏中的笔记" : "正在编辑";
    }
  }

  function renderEmptyState() {
    const filter = store.getFilter();
    const query = store.getQuery().trim();
    const actionIcon = refs.emptyActionButton.querySelector("use");
    let icon = "icon-plus";
    let eyebrow = "留一点空白";
    let title = "还没有笔记";
    let description = "把此刻的念头写下来，它会安静地等在这里。";
    let actionLabel = "写下第一篇";
    let action = "new-note";

    if (query) {
      icon = "icon-search";
      eyebrow = "没有找到";
      title = "没有匹配的笔记";
      description = `没有找到包含“${query.length > 24 ? `${query.slice(0, 24)}…` : query}”的笔记，换个关键词试试。`;
      actionLabel = "清空搜索";
      action = "clear-search";
    } else if (filter === "trash") {
      icon = "icon-inbox";
      eyebrow = "干干净净";
      title = "回收站是空的";
      description = "被你删除的笔记会暂时留在这里，在永久删除前都可以恢复。";
      actionLabel = "";
      action = "";
    } else if (filter === "favorites") {
      icon = "icon-star";
      eyebrow = "收藏夹";
      title = "还没有收藏的笔记";
      description = "点亮笔记右上角的星标，把值得反复重读的内容收进这里。";
      actionLabel = "浏览全部笔记";
      action = "show-all";
    }

    lastRenderedNoteId = null;
    viewMode = "edit";
    window.clearTimeout(saveTimer);
    saveTimer = null;
    refs.editorScroll.hidden = true;
    refs.document.hidden = true;
    refs.emptyState.hidden = false;
    refs.emptyEyebrow.textContent = eyebrow;
    refs.emptyTitle.textContent = title;
    refs.emptyDescription.textContent = description;
    refs.emptyActionLabel.textContent = actionLabel;
    refs.emptyActionButton.dataset.emptyAction = action;
    refs.emptyActionButton.hidden = !actionLabel;
    actionIcon.setAttribute("href", `#${icon}`);
    refs.contextLabel.textContent = query ? "搜索结果" : filter === "trash" ? "回收站" : "笔记";
    updateToolbar(null);
  }

  function renderEditor() {
    const note = store.selected();
    if (!note) {
      renderEmptyState();
      return;
    }

    const selectionChanged = lastRenderedNoteId !== note.id;
    if (selectionChanged) {
      viewMode = note.deletedAt ? "preview" : "edit";
      window.clearTimeout(saveTimer);
      saveTimer = null;
      settledSaveState();
      refs.editorScroll.scrollTop = 0;
    }
    lastRenderedNoteId = note.id;

    const isTrash = Boolean(note.deletedAt);
    if (isTrash) viewMode = "preview";

    refs.emptyState.hidden = true;
    refs.editorScroll.hidden = false;
    refs.document.hidden = false;
    refs.document.classList.toggle("is-readonly", isTrash);
    refs.titleInput.disabled = isTrash;
    refs.noteBody.disabled = isTrash;
    refs.titleInput.value = note.title;
    refs.noteBody.value = note.content;
    refs.titleInput.placeholder = isTrash ? "无标题笔记" : "无标题笔记";
    refs.noteBody.placeholder = isTrash ? "这篇笔记没有正文。" : "从这里开始写下你的想法…";

    renderTags(note, isTrash);
    updateMeta(note);
    updateToolbar(note);
    applyViewMode();
  }

  function renderAll(options) {
    const opts = options || {};
    const query = store.getQuery();
    if (refs.searchInput.value !== query) refs.searchInput.value = query;
    refs.clearSearch.hidden = !query;
    renderFilters();
    renderList(opts);
    renderEditor();
  }

  function focusSearch() {
    if (isMobileLayout()) setMobileView("list");
    refs.searchInput.focus();
    refs.searchInput.select();
  }

  function createNewNote() {
    const note = store.createNote();
    viewMode = "edit";
    if (isMobileLayout()) setMobileView("editor");
    renderAll({ resetScroll: true, revealActive: true });
    window.setTimeout(() => {
      refs.titleInput.focus({ preventScroll: true });
    }, 0);
    showToast("新笔记已创建，开始书写吧");
    return note;
  }

  function selectNote(id) {
    const note = store.get(id);
    if (!note) return;
    if (!store.select(id)) return;
    if (isMobileLayout()) setMobileView("editor");
    renderAll({ revealActive: true });
    const selected = store.selected();
    if (selected && selected.id === id && isMobileLayout()) {
      refs.editorScroll.scrollTop = 0;
    }
  }

  function afterContentEdit(note) {
    renderFilters();
    renderList({ revealActive: true });
    updateMeta(note);
    markSaving();
  }

  function handleTitleInput() {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    const updated = store.updateNote(note.id, { title: refs.titleInput.value });
    if (updated) afterContentEdit(updated);
  }

  function handleBodyInput() {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    const updated = store.updateNote(note.id, { content: refs.noteBody.value });
    if (!updated) return;
    resizeBody();
    afterContentEdit(updated);
  }

  function handleSearchInput() {
    const value = store.setQuery(refs.searchInput.value);
    refs.clearSearch.hidden = !value;
    renderAll({ resetScroll: true });
  }

  function clearSearch(focusInput) {
    store.setQuery("");
    refs.searchInput.value = "";
    refs.clearSearch.hidden = true;
    renderAll({ resetScroll: true });
    if (focusInput) refs.searchInput.focus();
  }

  function changeFilter(filter) {
    store.setFilter(filter);
    if (isMobileLayout()) setMobileView("list");
    renderAll({ resetScroll: true, revealActive: true });
    refs.editorScroll.scrollTop = 0;
  }

  function toggleFavorite() {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    const nextFavorite = !note.favorite;
    store.updateNote(note.id, { favorite: nextFavorite });
    renderAll({ revealActive: true });
    showToast(nextFavorite ? "已加入收藏" : "已取消收藏");
  }

  function togglePin() {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    const nextPinned = !note.pinned;
    const updated = store.updateNote(note.id, { pinned: nextPinned });
    renderFilters();
    renderList({ resetScroll: nextPinned, revealActive: true });
    if (updated) updateMeta(updated);
    updateToolbar(updated);
    showToast(nextPinned ? "已置顶，这篇笔记排在列表最前" : "已取消置顶");
  }

  function commitTag() {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    const raw = refs.tagInput.value;
    if (!raw.trim()) return;
    const nextTags = sanitizeTags([...note.tags, raw]);
    refs.tagInput.value = "";
    if (nextTags.length === note.tags.length) {
      showToast(note.tags.length >= 8 ? "每篇笔记最多添加 8 个标签" : "这个标签已经存在了");
      return;
    }
    const updated = store.updateNote(note.id, { tags: nextTags });
    if (!updated) return;
    renderTags(updated, false);
    afterContentEdit(updated);
    refs.tagInput.focus();
  }

  function removeTag(index) {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    const nextTags = note.tags.filter((_, itemIndex) => itemIndex !== index);
    const updated = store.updateNote(note.id, { tags: nextTags });
    if (!updated) return;
    renderTags(updated, false);
    afterContentEdit(updated);
  }

  function safeFilename(title) {
    const cleaned = String(title)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
      .replace(/\s+/g, " ")
      .replace(/[.\s]+$/g, "")
      .trim()
      .slice(0, 64);
    return cleaned || "无标题笔记";
  }

  function exportSelected() {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    const title = displayTitle(note);
    const content = `# ${title}\n\n${note.content.replace(/\s+$/g, "")}\n`;
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${safeFilename(title)}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast("已导出 Markdown 文件");
  }

  function moveSelectedToTrash() {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    const id = note.id;
    store.deleteNote(id);
    if (isMobileLayout()) setMobileView("list");
    renderAll({ revealActive: true });
    showToast("已移到回收站", {
      actionLabel: "撤销",
      onAction: () => restoreNote(id, true),
    });
  }

  function restoreNote(id, fromUndo) {
    const note = store.get(id);
    if (!note || !note.deletedAt) return;
    store.restoreNote(id);
    const visibleIds = store.list().map((item) => item.id);
    if (fromUndo && visibleIds.includes(id)) {
      store.select(id);
    }
    viewMode = "edit";
    if (isMobileLayout()) setMobileView(fromUndo ? "editor" : "list");
    renderAll({ revealActive: true });
    if (fromUndo) refs.editorScroll.scrollTop = 0;
    showToast(fromUndo ? "已撤销删除，笔记恢复了" : "笔记已恢复，可以继续编辑");
  }

  function restoreSelected() {
    const note = store.selected();
    if (!note || !note.deletedAt) return;
    restoreNote(note.id, false);
  }

  async function destroySelected() {
    const note = store.selected();
    if (!note || !note.deletedAt) return;
    const confirmed = await confirmAction({
      title: "永久删除这篇笔记？",
      message: `“${displayTitle(note)}”将被永久删除，之后无法恢复。`,
      confirmLabel: "永久删除",
    });
    if (!confirmed) return;

    const current = store.get(note.id);
    if (!current || !current.deletedAt) return;
    store.destroyNote(note.id);
    if (isMobileLayout()) setMobileView("list");
    renderAll({ revealActive: true });
    showToast("笔记已永久删除");
  }

  async function emptyTrash() {
    const count = store.counts().trash;
    if (!count) return;
    const confirmed = await confirmAction({
      title: "清空回收站？",
      message: `回收站中的 ${count} 篇笔记将被永久删除，此操作无法撤销。`,
      confirmLabel: "全部永久删除",
    });
    if (!confirmed) return;
    const removed = store.emptyTrash();
    if (isMobileLayout()) setMobileView("list");
    renderAll();
    showToast(`已永久删除 ${removed} 篇笔记`);
  }

  function manualSave() {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    store.updateNote(
      note.id,
      { title: refs.titleInput.value, content: refs.noteBody.value },
      { touch: false },
    );
    window.clearTimeout(saveTimer);
    saveTimer = null;
    settledSaveState();
    if (!store.getWriteError() && storage) {
      showToast("已保存到本机");
    } else {
      showToast("保存失败，请检查浏览器存储权限");
    }
  }

  function handleEmptyAction(action) {
    if (action === "new-note") createNewNote();
    if (action === "clear-search") clearSearch(false);
    if (action === "show-all") changeFilter("all");
  }

  function goHome() {
    if (isMobileLayout()) setMobileView("list");
    store.setQuery("");
    store.setFilter("all");
    renderAll({ resetScroll: true, revealActive: true });
  }

  function handleGlobalKeydown(event) {
    const target = event.target;
    const tagName = target && target.tagName ? target.tagName.toLowerCase() : "";
    const isTyping = tagName === "input" || tagName === "textarea" || Boolean(target && target.isContentEditable);
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (modifier && key === "k") {
      event.preventDefault();
      focusSearch();
      return;
    }

    if (event.altKey && (key === "n" || event.code === "KeyN")) {
      event.preventDefault();
      createNewNote();
      return;
    }

    if (modifier && key === "s") {
      event.preventDefault();
      manualSave();
      return;
    }

    if (event.key === "/" && !isTyping && !refs.confirmDialog.open) {
      event.preventDefault();
      focusSearch();
    }
  }

  // Event wiring
  refs.newNoteButton.addEventListener("click", createNewNote);
  refs.brandHome.addEventListener("click", (event) => {
    event.preventDefault();
    goHome();
  });

  refs.searchInput.addEventListener("input", handleSearchInput);
  refs.searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && refs.searchInput.value) {
      event.preventDefault();
      clearSearch(true);
    }
  });
  refs.clearSearch.addEventListener("click", () => clearSearch(true));

  for (const tab of refs.filterTabs) {
    tab.addEventListener("click", () => changeFilter(tab.dataset.filter));
  }

  refs.noteList.addEventListener("click", (event) => {
    const card = event.target.closest("[data-note-id]");
    if (card) {
      selectNote(card.dataset.noteId);
      return;
    }
    const emptyAction = event.target.closest("[data-empty-action]");
    if (emptyAction) handleEmptyAction(emptyAction.dataset.emptyAction);
  });

  refs.mobileBackButton.addEventListener("click", () => setMobileView("list"));
  refs.titleInput.addEventListener("input", handleTitleInput);
  refs.noteBody.addEventListener("input", handleBodyInput);

  refs.editModeButton.addEventListener("click", () => {
    const note = store.selected();
    if (!note || note.deletedAt) return;
    viewMode = "edit";
    applyViewMode();
    refs.noteBody.focus({ preventScroll: true });
  });
  refs.previewModeButton.addEventListener("click", () => {
    if (!store.selected()) return;
    viewMode = "preview";
    applyViewMode();
  });

  refs.favoriteButton.addEventListener("click", toggleFavorite);
  refs.pinButton.addEventListener("click", togglePin);
  refs.exportButton.addEventListener("click", exportSelected);
  refs.deleteButton.addEventListener("click", moveSelectedToTrash);
  refs.restoreButton.addEventListener("click", restoreSelected);
  refs.destroyButton.addEventListener("click", destroySelected);
  refs.emptyTrashButton.addEventListener("click", emptyTrash);

  refs.tagInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === "," || event.key === "，") {
      event.preventDefault();
      commitTag();
      return;
    }
    if (event.key === "Backspace" && !refs.tagInput.value) {
      const note = store.selected();
      if (note && !note.deletedAt && note.tags.length) {
        event.preventDefault();
        removeTag(note.tags.length - 1);
      }
    }
  });
  refs.tagInput.addEventListener("blur", commitTag);
  refs.tagList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-tag-index]");
    if (button) removeTag(Number(button.dataset.tagIndex));
  });

  refs.emptyActionButton.addEventListener("click", () => {
    handleEmptyAction(refs.emptyActionButton.dataset.emptyAction);
  });

  refs.toastAction.addEventListener("click", () => {
    const handler = toastActionHandler;
    hideToast();
    if (handler) handler();
  });

  refs.confirmCancelButton.addEventListener("click", (event) => {
    event.preventDefault();
    finishConfirm("cancel");
  });
  refs.confirmOkButton.addEventListener("click", (event) => {
    event.preventDefault();
    finishConfirm("confirm");
  });
  refs.confirmDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    finishConfirm("cancel");
  });
  refs.confirmDialog.addEventListener("click", (event) => {
    if (event.target === refs.confirmDialog) finishConfirm("cancel");
  });

  document.addEventListener("keydown", handleGlobalKeydown);

  // Boot
  syncShortcutLabel();
  setMobileView("list");
  renderAll();

  if (store.getLoadWarning()) {
    window.setTimeout(
      () => showToast(store.getLoadWarning(), { duration: 6000 }),
      350,
    );
  } else if (!storage) {
    window.setTimeout(
      () => showToast("浏览器存储不可用，本次修改仅在当前页面有效", { duration: 6000 }),
      350,
    );
  }
})();
