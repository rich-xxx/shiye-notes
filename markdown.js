(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.MarkdownLite = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderInline(rawText) {
    const tokens = [];
    const stash = (html) => {
      const index = tokens.push(html) - 1;
      return `\u0000${index}\u0000`;
    };

    let text = String(rawText == null ? "" : rawText);

    text = text.replace(
      /`([^`\n]+)`/g,
      (_, code) => stash(`<code>${escapeHtml(code)}</code>`),
    );

    text = text.replace(
      /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g,
      (_, label, url) =>
        stash(
          `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${renderInline(
            label,
          )}</a>`,
        ),
    );

    text = escapeHtml(text);
    text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
    text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");

    let previous;
    do {
      previous = text;
      text = text.replace(/\u0000(\d+)\u0000/g, (_, index) => tokens[Number(index)] || "");
    } while (text !== previous && tokens.length > 0);

    return text;
  }

  function renderMarkdown(source) {
    if (typeof source !== "string" || !source.trim()) return "";

    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    const output = [];
    let paragraph = [];
    let listType = null;
    let listItems = [];
    let quoteLines = [];

    const flushParagraph = () => {
      if (!paragraph.length) return;
      output.push(`<p>${paragraph.map(renderInline).join("<br>")}</p>`);
      paragraph = [];
    };

    const flushList = () => {
      if (!listType || !listItems.length) {
        listType = null;
        listItems = [];
        return;
      }
      const className = listItems.some((item) => item.includes('class="task-item"'))
        ? ' class="task-list"'
        : "";
      output.push(`<${listType}${className}>${listItems.join("")}</${listType}>`);
      listType = null;
      listItems = [];
    };

    const flushQuote = () => {
      if (!quoteLines.length) return;
      output.push(`<blockquote><p>${quoteLines.map(renderInline).join("<br>")}</p></blockquote>`);
      quoteLines = [];
    };

    const flushAll = () => {
      flushParagraph();
      flushList();
      flushQuote();
    };

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];

      const fence = line.match(/^\s*```([\w+-]*)\s*$/);
      if (fence) {
        flushAll();
        const code = [];
        index += 1;
        while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
          code.push(lines[index]);
          index += 1;
        }
        const language = fence[1] ? `<span>${escapeHtml(fence[1])}</span>` : "";
        output.push(
          `<pre>${language}<code>${escapeHtml(code.join("\n"))}</code></pre>`,
        );
        continue;
      }

      if (!line.trim()) {
        flushAll();
        continue;
      }

      const unordered = line.match(/^\s*[-*+]\s+(.*)$/);
      const ordered = !unordered && line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (unordered || ordered) {
        flushParagraph();
        flushQuote();
        const nextType = unordered ? "ul" : "ol";
        if (listType && listType !== nextType) flushList();
        listType = nextType;

        let itemText = (unordered || ordered)[1];
        let task = false;
        let checked = false;
        if (unordered) {
          const checkbox = itemText.match(/^\[([ xX])\]\s+(.*)$/);
          if (checkbox) {
            task = true;
            checked = checkbox[1].toLowerCase() === "x";
            itemText = checkbox[2];
          }
        }

        const marker = task
          ? `<input type="checkbox" disabled${checked ? " checked" : ""} aria-label="${
              checked ? "已完成" : "未完成"
            }">`
          : "";
        listItems.push(
          `<li${task ? ' class="task-item"' : ""}>${marker}<span>${renderInline(itemText)}</span></li>`,
        );
        continue;
      }

      const quote = line.match(/^\s*>\s?(.*)$/);
      if (quote) {
        flushParagraph();
        flushList();
        quoteLines.push(quote[1]);
        continue;
      }

      const heading = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (heading) {
        flushAll();
        const level = heading[1].length;
        output.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
        continue;
      }

      if (/^\s*(?:-{3,}|\*(?:\s*\*){2,})\s*$/.test(line)) {
        flushAll();
        output.push("<hr>");
        continue;
      }

      flushList();
      flushQuote();
      paragraph.push(line.trim());
    }

    flushAll();
    return output.join("\n");
  }

  return { escapeHtml, renderInline, renderMarkdown };
});
