const test = require("node:test");
const assert = require("node:assert/strict");
const { escapeHtml, renderInline, renderMarkdown } = require("../markdown.js");

test("空内容或非字符串返回空字符串", () => {
  assert.equal(renderMarkdown(""), "");
  assert.equal(renderMarkdown("   \n  "), "");
  assert.equal(renderMarkdown(null), "");
  assert.equal(renderMarkdown({}), "");
});

test("标题、段落、换行、分隔线与引用会正确渲染", () => {
  const html = renderMarkdown(
    "# 一级标题\n\n第一行\n第二行\n\n---\n\n> 一句引用\n> 第二行引用\n\n### 三级 *标题*",
  );

  assert.match(html, /<h1>一级标题<\/h1>/);
  assert.match(html, /<p>第一行<br>第二行<\/p>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<blockquote><p>一句引用<br>第二行引用<\/p><\/blockquote>/);
  assert.match(html, /<h3>三级 <em>标题<\/em><\/h3>/);
});

test("无序列表、有序列表和任务列表会正确渲染", () => {
  const html = renderMarkdown(
    "- 苹果\n- 香蕉\n\n1. 第一步\n2. 第二步\n\n- [x] 已完成\n- [ ] 未完成",
  );

  assert.match(html, /<ul><li><span>苹果<\/span><\/li><li><span>香蕉<\/span><\/li><\/ul>/);
  assert.match(html, /<ol><li><span>第一步<\/span><\/li><li><span>第二步<\/span><\/li><\/ol>/);
  assert.match(html, /class="task-list"/);
  assert.match(html, /type="checkbox" disabled checked/);
  assert.match(html, /aria-label="未完成"/);
});

test("行内格式支持粗体、斜体、删除线、代码和安全链接", () => {
  const html = renderInline(
    "**粗体**、*斜体*、~~删除~~、`const x = 1`、[**链接**](https://example.com/?a=1&b=2)",
  );

  assert.match(html, /<strong>粗体<\/strong>/);
  assert.match(html, /<em>斜体<\/em>/);
  assert.match(html, /<del>删除<\/del>/);
  assert.match(html, /<code>const x = 1<\/code>/);
  assert.match(
    html,
    /<a href="https:\/\/example\.com\/\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer"><strong>链接<\/strong><\/a>/,
  );
});

test("围栏代码块会保留缩进并显示语言标识", () => {
  const html = renderMarkdown("```js\nconst a = 1 < 2;\nconsole.log(a);\n```");

  assert.match(html, /<pre><span>js<\/span><code>const a = 1 &lt; 2;\nconsole\.log\(a\);/);
  assert.doesNotMatch(html, /<span>js<\/span><code>.*<strong>/s);
});

test("所有用户 HTML 都会被转义，危险协议不会生成链接", () => {
  const html = renderMarkdown(
    '<script>alert("xss")</script>\n\n<img src=x onerror="alert(1)">\n\n[点我](javascript:alert(1))',
  );

  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<img/i);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.match(html, /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt;/);
  assert.match(html, /\[点我\]\(javascript:alert\(1\)\)/);
});

test("escapeHtml 会处理五个关键字符", () => {
  assert.equal(
    escapeHtml(`<a href="x" title='y'>&</a>`),
    "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
  );
});

test("未闭合的代码围栏也会安全结束", () => {
  const html = renderMarkdown("```html\n<b>hello</b>");
  assert.equal(html.includes("<b>"), false);
  assert.match(html, /&lt;b&gt;hello&lt;\/b&gt;/);
});
