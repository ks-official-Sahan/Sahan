import assert from "node:assert/strict";
import { test } from "node:test";

import { bodyImages, linkableText, linkPhrase, setImageAlt } from "./suggestion-html";

test("linkPhrase links the first whole-word match and leaves the rest alone", () => {
  assert.equal(linkPhrase("<p>Recaching and caching, caching.</p>", "caching", "/updates/cache"), '<p>Recaching and <a href="/updates/cache">caching</a>, caching.</p>');
  assert.equal(linkPhrase("<p>Nothing here</p>", "caching", "/updates/cache"), null);
  assert.equal(linkPhrase("<p>caching</p>", " ", "/updates/cache"), null);
});

test("headings, links, code and attributes never take a link", () => {
  const html = '<h2>edge cache</h2><p title="a > edge cache"><a href="/x">edge cache</a> <code>edge cache</code></p><pre>edge cache</pre>';
  assert.equal(linkPhrase(html, "edge cache", "/works/a"), null);
  assert.equal(linkPhrase(`${html}<p>The edge cache.</p>`, "edge cache", "/works/a"), `${html}<p>The <a href="/works/a">edge cache</a>.</p>`);
  assert.equal(linkableText(`${html}<p>The edge cache.</p>`), "The edge cache.");
});

test("encoded text is matched as the writer sees it, and never inside an entity", () => {
  assert.equal(linkableText("<p>Q&amp;A pages</p>"), "Q&A pages");
  assert.equal(linkPhrase("<p>Q&amp;A pages</p>", "Q&A pages", "/works/a"), '<p><a href="/works/a">Q&amp;A pages</a></p>');
  assert.equal(linkPhrase("<p>Q&amp;A</p>", "amp", "/works/a"), null);
});

test("a phrase and an address cannot bring markup in", () => {
  assert.equal(linkPhrase("<p>a &lt;b&gt; c</p>", "<b>", '/x"onclick="y'), '<p>a <a href="/x&quot;onclick=&quot;y">&lt;b&gt;</a> c</p>');
});

test("bodyImages reads descriptions and library ids", () => {
  const html = '<img src="/a.png"><p>x</p><img alt="A &quot;b&quot; > c" src="https://x.test/b.png?a=1&amp;b=2" data-media-id="m1">';
  assert.deepEqual(bodyImages(html), [
    { index: 0, src: "/a.png", alt: "", mediaId: null },
    { index: 1, src: "https://x.test/b.png?a=1&b=2", alt: 'A "b" > c', mediaId: "m1" },
  ]);
});

test("setImageAlt changes only the image asked for, and escapes the description", () => {
  const html = '<img src="/a.png" alt=""><img src="/a.png" alt="">';
  const second = bodyImages(html)[1]!;
  assert.equal(setImageAlt(html, second, 'A "red" <kite>'), '<img src="/a.png" alt=""><img alt="A &quot;red&quot; &lt;kite&gt;" src="/a.png">');
});

test("setImageAlt refuses when the description or the image changed since it was shown", () => {
  const shown = bodyImages('<img src="/a.png">')[0]!;
  assert.equal(setImageAlt('<img src="/a.png" alt="Written meanwhile">', shown, "New"), null);
  assert.equal(setImageAlt('<img src="/b.png">', shown, "New"), null);
  assert.equal(setImageAlt("<p>gone</p>", shown, "New"), null);
});
