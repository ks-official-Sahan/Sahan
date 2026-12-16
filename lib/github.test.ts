import { test } from "node:test";
import assert from "node:assert/strict";
import { rankRepos } from "./github";

const repo = (name: string, stars: number, extra: object = {}) => ({
  name, html_url: `https://github.com/x/${name}`, description: null, language: "TypeScript",
  stargazers_count: stars, fork: false, archived: false, ...extra,
});

test("rankRepos keeps own live repos, most stars first, up to the limit", () => {
  const raw = [repo("a", 1), repo("fork", 99, { fork: true }), repo("old", 50, { archived: true }), repo("b", 5), repo("c", 3)];
  assert.deepEqual(rankRepos(raw, 2).map((r) => r.name), ["b", "c"]);
});

test("rankRepos returns [] for a failed or odd response", () => {
  assert.deepEqual(rankRepos(null, 6), []);
  assert.deepEqual(rankRepos({ message: "API rate limit exceeded" }, 6), []);
});

test("rankRepos never lists a private repo", () => {
  const raw = [
    { name: "open", html_url: "u", description: null, language: null, stargazers_count: 1, fork: false, archived: false },
    { name: "secret", html_url: "u", description: null, language: null, stargazers_count: 9, fork: false, archived: false, private: true },
  ];
  assert.deepEqual(rankRepos(raw, 5).map((r) => r.name), ["open"]);
});
