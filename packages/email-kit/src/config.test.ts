import assert from "node:assert/strict";
import { test } from "node:test";

import { emailConfigFromEnv, providerOrder, type ProviderEnv } from "./config";

/** Not a real key: a placeholder the tests look for in output. */
const FAKE_RESEND_KEY = "fake-resend-key";

const env = (overrides: Partial<ProviderEnv> = {}): ProviderEnv => ({
  EMAIL_PROVIDER: "auto",
  RESEND_API_KEY: FAKE_RESEND_KEY,
  RESEND_SENDER_EMAIL: "noreply@example.com",
  RESEND_SENDER_NAME: "Sahan",
  EMAIL_HOST: "smtp.example.com",
  EMAIL_PORT: 587,
  EMAIL_USE_TLS: true,
  EMAIL_HOST_USER: "smtp-user",
  EMAIL_HOST_PASSWORD: "smtp-pass",
  DEFAULT_FROM_EMAIL: "Sahan <sender@example.com>",
  EMAIL_SENDER_USER: undefined,
  BREVO_API_KEY: undefined,
  BREVO_SENDER_EMAIL: undefined,
  BREVO_SENDER_NAME: undefined,
  EMAIL_BREVO_API_KEY: undefined,
  ...overrides,
});

test("both providers configured: auto tries Resend, then SMTP", () => {
  const config = emailConfigFromEnv(env());
  assert.equal(config.resend?.from, '"Sahan" <noreply@example.com>');
  assert.equal(config.smtp?.from, '"Sahan" <sender@example.com>');
  assert.deepEqual(providerOrder(config, true), ["resend", "brevo-smtp"]);
  assert.deepEqual(config.problems, []);
});

test("port 587 uses STARTTLS and port 465 uses implicit TLS", () => {
  const submission = emailConfigFromEnv(env({ EMAIL_PORT: 587 })).smtp;
  assert.equal(submission?.secure, false);
  assert.equal(submission?.requireTLS, true);
  const implicit = emailConfigFromEnv(env({ EMAIL_PORT: 465 })).smtp;
  assert.equal(implicit?.secure, true);
  assert.equal(implicit?.requireTLS, false);
  assert.equal(emailConfigFromEnv(env({ EMAIL_PORT: undefined })).smtp?.port, 587);
  assert.equal(emailConfigFromEnv(env({ EMAIL_USE_TLS: false })).smtp?.requireTLS, false);
});

test("the SMTP sender falls back to EMAIL_SENDER_USER", () => {
  const config = emailConfigFromEnv(env({ DEFAULT_FROM_EMAIL: undefined, EMAIL_SENDER_USER: "fallback@example.com", RESEND_SENDER_NAME: undefined }));
  assert.equal(config.smtp?.from, "fallback@example.com");
});

test("an explicit provider setting selects only that provider", () => {
  assert.deepEqual(providerOrder(emailConfigFromEnv(env({ EMAIL_PROVIDER: "resend" })), true), ["resend"]);
  assert.deepEqual(providerOrder(emailConfigFromEnv(env({ EMAIL_PROVIDER: "brevo-smtp" })), true), ["brevo-smtp"]);
});

test("a provider that is not configured is skipped, and the reason is reported", () => {
  const config = emailConfigFromEnv(env({ RESEND_API_KEY: undefined }));
  assert.deepEqual(providerOrder(config, true), ["brevo-smtp"]);
  assert.ok(config.problems.some((problem) => problem.startsWith("Resend needs")));
  assert.deepEqual(providerOrder(emailConfigFromEnv(env({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: undefined })), true), []);
});

test("an invalid sender address disables that provider without leaking values", () => {
  const config = emailConfigFromEnv(env({ RESEND_SENDER_EMAIL: "not-an-address" }));
  assert.equal(config.resend, null);
  assert.ok(config.problems.includes("RESEND_SENDER_EMAIL is not a valid address"));
  assert.equal(JSON.stringify(config.problems).includes("not-an-address"), false);
});

test("capture is available outside production and refused in production", () => {
  const config = emailConfigFromEnv(env({ EMAIL_PROVIDER: "capture" }));
  assert.deepEqual(providerOrder(config, false), ["capture"]);
  assert.deepEqual(providerOrder(config, true), []);
});

test("nothing configured gives no provider", () => {
  const config = emailConfigFromEnv(
    env({ RESEND_API_KEY: undefined, EMAIL_HOST: undefined, EMAIL_HOST_USER: undefined })
  );
  assert.deepEqual(providerOrder(config, true), []);
});

test("the Brevo API comes first in auto mode, SMTP stays last", () => {
  const config = emailConfigFromEnv(env({ BREVO_API_KEY: "fake-brevo-key", BREVO_SENDER_EMAIL: "mail@example.com", BREVO_SENDER_NAME: "Sahan" }));
  assert.deepEqual(config.brevoApi, { apiKey: "fake-brevo-key", from: '"Sahan" <mail@example.com>' });
  assert.deepEqual(providerOrder(config, true), ["brevo-api", "resend", "brevo-smtp"]);
});

test("the Brevo API falls back to EMAIL_BREVO_API_KEY and DEFAULT_FROM_EMAIL", () => {
  const config = emailConfigFromEnv(env({ EMAIL_BREVO_API_KEY: "fake-brevo-key" }));
  assert.equal(config.brevoApi?.from, '"Sahan" <sender@example.com>');
});

test("one sender name for every provider: RESEND_SENDER_NAME names the Brevo senders that have none", () => {
  const bare = { EMAIL_BREVO_API_KEY: "fake-brevo-key", DEFAULT_FROM_EMAIL: "sender@example.com" };
  const shared = emailConfigFromEnv(env(bare));
  assert.equal(shared.brevoApi?.from, '"Sahan" <sender@example.com>');
  assert.equal(shared.smtp?.from, '"Sahan" <sender@example.com>');

  // BREVO_SENDER_NAME wins for the Brevo senders, with or without BREVO_SENDER_EMAIL.
  const own = emailConfigFromEnv(env({ ...bare, BREVO_SENDER_NAME: "Studio" }));
  assert.equal(own.brevoApi?.from, '"Studio" <sender@example.com>');
  assert.equal(own.smtp?.from, '"Studio" <sender@example.com>');
  assert.equal(own.resend?.from, '"Sahan" <noreply@example.com>');

  // An address that already carries a name keeps it, and no name at all stays bare.
  assert.equal(emailConfigFromEnv(env({ ...bare, DEFAULT_FROM_EMAIL: "Own Name <sender@example.com>" })).smtp?.from, '"Own Name" <sender@example.com>');
  assert.equal(emailConfigFromEnv(env({ ...bare, RESEND_SENDER_NAME: undefined })).brevoApi?.from, "sender@example.com");
});

test("EMAIL_PROVIDER_ORDER moves providers to the front; a setting wins over it", () => {
  const brevo = { BREVO_API_KEY: "fake-brevo-key" };
  const config = emailConfigFromEnv(env({ ...brevo, EMAIL_PROVIDER_ORDER: ["resend"] }));
  assert.deepEqual(providerOrder(config, true), ["resend", "brevo-api", "brevo-smtp"]);
  assert.deepEqual(providerOrder(config, true, ["brevo-smtp", "brevo-api"]), ["brevo-smtp", "brevo-api", "resend"]);
});

test("an unconfigured provider is dropped from the order", () => {
  const config = emailConfigFromEnv(env({ EMAIL_PROVIDER_ORDER: ["brevo-api", "resend"] }));
  assert.deepEqual(providerOrder(config, true), ["resend", "brevo-smtp"]);
  assert.match(config.problems.join(), /Brevo API needs/);
});

test("EMAIL_PROVIDER=brevo-api uses only the Brevo API", () => {
  const config = emailConfigFromEnv(env({ EMAIL_PROVIDER: "brevo-api", BREVO_API_KEY: "fake-brevo-key" }));
  assert.deepEqual(providerOrder(config, true), ["brevo-api"]);
});
