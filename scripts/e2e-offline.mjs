// Preloaded into every Node process of a test run (NODE_OPTIONS=--import): GitHub answers from here.
// The runners share one address, so the real API answers 403 at busy times and the server's error
// then fails a run whose tests all passed. Shapes: lib/github.ts and lib/github-feed/source.ts.
const day = "2026-01-15T10:00:00Z";
const repo = (id, name, stars) => ({
  id, name, html_url: `https://github.com/ks-official-Sahan/${name}`, description: `${name} for tests`, language: "TypeScript", topics: ["e2e"],
  stargazers_count: stars, forks_count: 0, updated_at: day, pushed_at: day, private: false, fork: false, archived: false,
});
const user = { login: "ks-official-Sahan", name: "Sahan Sachintha", html_url: "https://github.com/ks-official-Sahan", avatar_url: "https://avatars.githubusercontent.com/u/1", bio: null, followers: 10, following: 5, public_repos: 3 };

/** The answer for a GitHub address, or null for any other host. */
export function offlineAnswer(address) {
  const url = new URL(address);
  if (url.hostname === "github-contributions-api.jogruber.de") return { total: { lastYear: 2 }, contributions: [{ date: "2026-01-15", count: 2, level: 1 }] };
  if (url.hostname !== "api.github.com") return null;
  if (/^\/users\/[^/]+$/.test(url.pathname)) return user;
  if (url.pathname.endsWith("/repos")) return [repo(1, "alpha-kit", 9), repo(2, "beta-tools", 4), repo(3, "gamma-site", 1)];
  if (url.pathname.endsWith("/events/public")) return [{ id: "1", type: "PushEvent", repo: { name: "ks-official-Sahan/alpha-kit" }, created_at: day, public: true }];
  return null;
}

const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const address = typeof input === "string" ? input : (input.url ?? String(input));
  const answer = /^https?:/.test(address) ? offlineAnswer(address) : null;
  return answer ? Promise.resolve(Response.json(answer)) : real(input, init);
};
