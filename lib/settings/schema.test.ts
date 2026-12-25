import { test, describe } from "node:test";
import { strict as assert } from "node:assert";

import {
  DEFAULT_SETTINGS,
  enforcedIpAllowlist,
  SETTING_SCHEMAS,
  getSettingDefault,
  getSettingSchema,
  isPublicSetting,
  isSettingKey,
  publicSettingKeys,
  validateSetting,
  type SettingKey,
} from "./schema";

const ALL_KEYS = Object.keys(SETTING_SCHEMAS) as SettingKey[];

describe("setting keys", () => {
  test("isSettingKey recognizes every declared key and rejects unknown ones", () => {
    for (const key of ALL_KEYS) assert.equal(isSettingKey(key), true);
    assert.equal(isSettingKey("not.a.setting"), false);
    assert.equal(isSettingKey(""), false);
  });

  test("declares exactly the known keys", () => {
    assert.deepEqual(
      [...ALL_KEYS].sort(),
      [
        "ai.context",
        "blog.queue",
        "chatbot.aiUses",
        "chatbot.config",
        "chatbot.privacy",
        "database.limits",
        "email.routing",
        "github.feed",
        "github.tokenReminder",
        "features",
        "maintenance",
        "npm.packages",
        "rbac.seedVersion",
        "security.ipAllowlist",
        "security.mask",
        "security.passkeySignIn",
        "seo.llmsTxt",
      ].sort()
    );
  });
});

describe("defaults", () => {
  test("every key has a default, and it validates against its own schema", () => {
    for (const key of ALL_KEYS) {
      const value = getSettingDefault(key);
      assert.doesNotThrow(() => validateSetting(key, value));
    }
  });

  test("DEFAULT_SETTINGS has an entry for every key, matching getSettingDefault", () => {
    for (const key of ALL_KEYS) {
      assert.deepEqual(DEFAULT_SETTINGS[key], getSettingDefault(key));
    }
  });

  test("maintenance defaults to off", () => {
    const value = getSettingDefault("maintenance") as { enabled: boolean };
    assert.equal(value.enabled, false);
  });

  test("security.ipAllowlist defaults to off with an empty list", () => {
    const value = getSettingDefault("security.ipAllowlist") as { enabled: boolean; ips: string[] };
    assert.equal(value.enabled, false);
    assert.deepEqual(value.ips, []);
  });

  test("features defaults are all booleans", () => {
    const value = getSettingDefault("features") as Record<string, unknown>;
    for (const v of Object.values(value)) assert.equal(typeof v, "boolean");
  });
});

describe("validateSetting", () => {
  test("rejects a value that violates its schema", () => {
    assert.throws(() => validateSetting("maintenance", { enabled: "yes" }));
    assert.throws(() => validateSetting("chatbot.config", { tone: "sarcastic" }));
    assert.throws(() => validateSetting("email.routing", { inboxEmail: "not-an-email" }));
  });

  test("accepts a partial object and fills in defaults", () => {
    const value = validateSetting("features", {}) as Record<string, unknown>;
    assert.equal(typeof value.chatbotEnabled, "boolean");
  });

  test("security.ipAllowlist accepts a populated list", () => {
    const value = validateSetting("security.ipAllowlist", {
      enabled: true,
      ips: ["10.0.0.1", "2001:db8::/32"],
    }) as { enabled: boolean; ips: string[] };
    assert.equal(value.enabled, true);
    assert.deepEqual(value.ips, ["10.0.0.1", "2001:db8::/32"]);
  });
});

describe("getSettingSchema", () => {
  test("returns the schema instance registered for the key", () => {
    for (const key of ALL_KEYS) {
      assert.equal(getSettingSchema(key), SETTING_SCHEMAS[key]);
    }
  });
});

describe("public settings classification", () => {
  test("isPublicSetting matches the publicSettingKeys set exactly", () => {
    for (const key of ALL_KEYS) {
      assert.equal(isPublicSetting(key), publicSettingKeys.has(key));
    }
  });

  test("security.ipAllowlist, email.routing and rbac.seedVersion are never public", () => {
    assert.equal(isPublicSetting("security.ipAllowlist"), false);
    assert.equal(isPublicSetting("email.routing"), false);
    assert.equal(isPublicSetting("rbac.seedVersion"), false);
  });

  test("features, chatbot.config and maintenance are public", () => {
    assert.equal(isPublicSetting("features"), true);
    assert.equal(isPublicSetting("chatbot.config"), true);
    assert.equal(isPublicSetting("maintenance"), true);
  });
});

describe("chatbot.config dailyReplyLimit", () => {
  test("defaults to 500, also for a row saved before it existed", () => {
    assert.equal((validateSetting("chatbot.config", { tone: "casual" }) as { dailyReplyLimit: number }).dailyReplyLimit, 500);
  });
  test("accepts 0 and refuses a missing number, a fraction and a negative", () => {
    assert.equal((validateSetting("chatbot.config", { dailyReplyLimit: 0 }) as { dailyReplyLimit: number }).dailyReplyLimit, 0);
    for (const dailyReplyLimit of [NaN, 1.5, -1, 100_001]) assert.throws(() => validateSetting("chatbot.config", { dailyReplyLimit }));
  });
});

describe("ai.context", () => {
  test("every scope defaults to empty and trims; an overlong scope is rejected", () => {
    assert.deepEqual(getSettingDefault("ai.context"), { global: "", blog: "", seo: "", chatbot: "" });
    assert.deepEqual(validateSetting("ai.context", { global: "  Be brief.  " }), { global: "Be brief.", blog: "", seo: "", chatbot: "" });
    assert.throws(() => validateSetting("ai.context", { blog: "x".repeat(6001) }));
    assert.equal(isPublicSetting("ai.context"), false);
  });
});

describe("enforcedIpAllowlist", () => {
  test("enforces the saved IPs only while the allowlist is switched on", () => {
    const ips = ["203.0.113.9", "198.51.100.0/24"];
    assert.deepEqual(enforcedIpAllowlist({ enabled: true, ips, description: "" }), ips);
    assert.deepEqual(enforcedIpAllowlist({ enabled: false, ips, description: "" }), []);
  });

  test("not set or unreadable enforces nothing", () => {
    assert.deepEqual(enforcedIpAllowlist(null), []);
    assert.deepEqual(enforcedIpAllowlist(undefined), []);
  });
});

describe("security.passkeySignIn", () => {
  test("is off by default and never public", () => {
    assert.deepEqual(getSettingDefault("security.passkeySignIn"), { enabled: false });
    assert.equal(isPublicSetting("security.passkeySignIn"), false);
  });
});

describe("chatbot.privacy", () => {
  test("is not approved by default and never public", () => {
    assert.deepEqual(getSettingDefault("chatbot.privacy"), { wordingLiveAt: null, deletionStartedAt: null });
    assert.equal(isPublicSetting("chatbot.privacy"), false);
  });
});

describe("database.limits", () => {
  const limits = (compute: object) => validateSetting("database.limits", { compute });

  test("the defaults parse, and the highest levels allowed stay under the fixed hold at 95%", () => {
    const defaults = getSettingDefault("database.limits");
    assert.deepEqual(defaults.compute, { enabled: true, savePercent: 70, stopPercent: 80 });
    assert.deepEqual(defaults.transfer, defaults.compute);
    assert.deepEqual(defaults.storage, { enabled: true, warnPercent: 90 });
    assert.equal(defaults.pace, true);
    assert.deepEqual(Object.values(defaults.fallbacks), [true, true, true, true, true, true]);
    assert.deepEqual(limits({ savePercent: 93, stopPercent: 94 }).compute, { enabled: true, savePercent: 93, stopPercent: 94 });
  });

  test("refuses a saving level at or above the resting level", () => {
    assert.throws(() => limits({ savePercent: 80, stopPercent: 80 }));
    assert.throws(() => limits({ savePercent: 85, stopPercent: 80 }));
  });

  test("refuses any level that reaches the hold", () => {
    assert.throws(() => limits({ stopPercent: 95 }));
    assert.throws(() => limits({ savePercent: 94, stopPercent: 94 }));
    assert.throws(() => validateSetting("database.limits", { transfer: { savePercent: 94, stopPercent: 95 } }));
  });
});
