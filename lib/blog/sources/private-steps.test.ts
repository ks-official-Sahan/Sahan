import assert from "node:assert/strict";
import { test } from "node:test";

import type { AiProvider } from "@sahan-sac/ai-core/providers";
import { PRIVATE_SOURCE_KINDS, type PostSourceRef } from "@sahan-sac/blog-kit/sources";

import { listSources, loadSourcesText, previewSources, type SourceActor } from "./core";
import { aiForSources, findSourceMentions, NO_PRIVATE_PROVIDER, PRIVATE_NEEDS_DEVELOPER, privateProviders, runStepWithSources, visibleSourceRefs, type PrivateSourceDeps } from "./private-steps";
import { sourcesConfirmationSchema } from "./schema";

const developer: SourceActor = { id: "dev", email: "dev@example.com", role: "DEVELOPER" };
const superAdmin: SourceActor = { id: "boss", email: "boss@example.com", role: "SUPER_ADMIN" };
const repo: PostSourceRef = { kind: "privateRepository", id: "1" };
const provider = (name: string, group?: string) => ({ name, ...(group ? { group } : {}) }) as unknown as AiProvider;

function fakes(over: Partial<PrivateSourceDeps> = {}) {
  const calls = { read: [] as string[], list: [] as string[], audit: [] as unknown[] };
  const deps: PrivateSourceDeps = {
    async list(kind) {
      calls.list.push(kind);
      return [];
    },
    async read(kind, ids) {
      calls.read.push(kind);
      return ids.map((id) => ({
        id,
        label: "secret-rocket",
        text: "About rockets",
        redact: (text: string) => text.replaceAll("PLANTED", "[removed]"),
        watch: { names: ["secret-rocket"], links: ["https://github.com/s/secret-rocket"] },
      }));
    },
    isDeveloper: async (id) => id === "dev",
    auditUse: async (uses, actor, sessionId) => void calls.audit.push({ uses, actor, sessionId }),
    aiEnv: async () => ({}),
    ...over,
  };
  return { deps, calls };
}

async function step(deps: PrivateSourceDeps, over: Partial<Parameters<typeof runStepWithSources<string>>[0]> = {}) {
  const ran: Array<{ sourcesText: string; providers: string[] }> = [];
  const refs = over.refs ?? [repo];
  const { digest } = await previewSources(refs, developer, deps, { includePrivate: true, edits: over.confirmation?.edits });
  const result = await runStepWithSources(
    {
      refs,
      actor: developer,
      sessionId: "s1",
      ai: { providers: [provider("gemini"), provider("anthropic"), provider("openrouter")] },
      run: async ({ sourcesText, ai }) => {
        ran.push({ sourcesText, providers: ai.providers.map((each) => each.name) });
        return "written";
      },
      ...over,
      confirmation: over.confirmation === null ? null : { digest, ...over.confirmation },
    },
    deps,
  );
  return { result, ran };
}

test("no private kind is listed or read for anyone but a developer", async () => {
  for (const actor of [superAdmin, { id: "boss", email: "boss@example.com", role: "DEVELOPER" }]) {
    const { deps, calls } = fakes();
    await listSources(actor, deps, { includePrivate: true });
    const refs = PRIVATE_SOURCE_KINDS.map((kind) => ({ kind, id: "1" }));
    const preview = await previewSources(refs, actor, deps, { includePrivate: true });
    assert.deepEqual(preview.dropped, refs);
    assert.equal(preview.text, "");
    assert.deepEqual(calls.read, []);
    assert.equal(calls.list.some((kind) => (PRIVATE_SOURCE_KINDS as readonly string[]).includes(kind)), false);
  }
});

test("a developer sees private kinds only where writing in steps asks for them", async () => {
  const { deps, calls } = fakes();
  await listSources(developer, deps);
  assert.equal(calls.list.includes("lead"), false);
  await listSources(developer, deps, { includePrivate: true });
  for (const kind of PRIVATE_SOURCE_KINDS) assert.ok(calls.list.includes(kind), kind);
});

test("a private item without a filter is not a source", async () => {
  const { deps } = fakes({ read: async (_kind, ids) => ids.map((id) => ({ id, label: "x", text: "raw" })) });
  assert.deepEqual((await previewSources([repo], developer, deps, { includePrivate: true })).items, []);
});

test("a caller that does not ask for private kinds never gets their text, even for a developer", async () => {
  const { deps, calls } = fakes();
  assert.deepEqual((await previewSources([repo], developer, deps)).dropped, [repo]);
  assert.equal((await loadSourcesText([repo], developer, null, deps)).preview?.text, "");
  assert.deepEqual(calls.read, []);
});

test("an edited text is filtered again, and only a private kind can be edited", async () => {
  const { deps } = fakes();
  const preview = await previewSources([repo], developer, deps, { includePrivate: true, edits: [{ kind: "privateRepository", id: "1", text: "Mine PLANTED" }] });
  assert.equal(preview.text, "Mine [removed]");
  const digest = "a".repeat(64);
  assert.equal(sourcesConfirmationSchema.safeParse({ digest, edits: [{ kind: "work", id: "1", text: "x" }] }).success, false);
  assert.equal(sourcesConfirmationSchema.safeParse({ digest, edits: [{ kind: "lead", id: "1", text: "x" }] }).success, true);
});

test("a confirmed step runs with only the Providers that do not train, and is audited by kind and id", async () => {
  const { deps, calls } = fakes();
  const { result, ran } = await step(deps);
  assert.equal(result.status, "ok");
  assert.deepEqual(ran, [{ sourcesText: "About rockets", providers: ["anthropic"] }]);
  assert.deepEqual(calls.audit, [{ uses: [{ kind: "privateRepository", id: "1" }], actor: developer, sessionId: "s1" }]);
});

test("the step is refused for another role, even when the private source is gone", async () => {
  const { deps } = fakes({ read: async () => [] });
  const { result, ran } = await step(deps, { actor: superAdmin });
  assert.deepEqual(result, { status: "refused", error: PRIVATE_NEEDS_DEVELOPER });
  assert.deepEqual(ran, []);
});

test("nothing is sent without a Provider, a confirmation or an audit row", async () => {
  const { deps, calls } = fakes();
  const none = await step(deps, { ai: { providers: [provider("gemini"), provider("groq"), provider("someone-new")] } });
  assert.deepEqual(none.result, { status: "refused", error: NO_PRIVATE_PROVIDER });
  const unconfirmed = await step(deps, { confirmation: null });
  assert.equal(unconfirmed.result.status, "unconfirmed");
  const changed = await step(deps, { confirmation: { digest: "0".repeat(64) } });
  assert.equal(changed.result.status, "changed");
  assert.deepEqual([...none.ran, ...unconfirmed.ran, ...changed.ran, ...calls.audit], []);

  let ran = false;
  const failing = fakes({ auditUse: async () => Promise.reject(new Error("down")) }).deps;
  await assert.rejects(step(failing, { run: async () => ((ran = true), "written") }));
  assert.equal(ran, false);
});

test("a tool on a post with a private source gets only the Providers that do not train", async () => {
  const { deps } = fakes();
  const ai = { providers: [provider("gemini"), provider("anthropic")] };
  assert.equal(await aiForSources([{ kind: "work", id: "1" }], ai, deps), ai);
  assert.deepEqual((await aiForSources([{ kind: "work", id: "1" }, repo], ai, deps))?.providers.map(({ name }) => name), ["anthropic"]);
  assert.equal(await aiForSources([repo], { providers: [provider("gemini")] }, deps), null);
});

test("public sources keep every Provider and write no audit row", async () => {
  const { deps, calls } = fakes();
  const { ran } = await step(deps, { refs: [{ kind: "work", id: "1" }] });
  assert.equal(ran[0].providers.length, 3);
  assert.deepEqual(calls.audit, []);
});

test("a chain entry counts as its provider, and a changed address as unknown terms", () => {
  const names = (env: object, ...list: AiProvider[]) => privateProviders(list, env).map((each) => each.name);
  assert.deepEqual(names({}, provider("openai:gpt", "openai"), provider("gemini:pro", "gemini"), provider("anthropic-2")), ["openai:gpt", "anthropic-2"]);
  assert.deepEqual(names({ OPENAI_BASE_URL: "https://proxy.example/v1", ANTHROPIC_BASE_URL: "not an address" }, provider("openai"), provider("anthropic"), provider("anthropic-2")), ["anthropic-2"]);
  assert.deepEqual(names({ OPENAI_BASE_URL: "https://api.openai.com/v1" }, provider("openai")), ["openai"]);
});

test("the output check names the kind and id, never what it found", async () => {
  const { deps } = fakes();
  const { result } = await step(deps);
  assert.ok(result.status === "ok");
  assert.deepEqual(result.mentions("We built Secret Rocket."), [{ ...repo, found: "name" }]);
  assert.deepEqual(result.mentions("We built a tool."), []);
  assert.deepEqual(await findSourceMentions("x", [repo, { kind: "work", id: "2" }], { ...deps, read: async () => [] }), [{ ...repo, found: "unknown" }]);
});

test("other roles see only that a source is private", () => {
  assert.deepEqual(visibleSourceRefs([repo, { kind: "work", id: "2" }], superAdmin), [{ kind: "private" }, { kind: "work", id: "2" }]);
  assert.deepEqual(visibleSourceRefs([repo], developer), [repo]);
});
