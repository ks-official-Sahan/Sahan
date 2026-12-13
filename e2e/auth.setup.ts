import { existsSync } from "node:fs";

import { expect, hydrating, test as setup } from "./test";

import { E2E_USERS } from "./data";
import { signIn, STORAGE_STATE } from "./helpers";

// A saved state whose session still opens the dashboard is reused, so repeat
// runs against one server (pnpm e2e:local -- --serve) stay under the
// unlock/sign-in limits and never replay a one-time TOTP code. e2e-local.mjs
// deletes the states with the database, so none outlives its server.

for (const role of ["owner", "editor", "manager", "developer"] as const) {
  setup(`sign in as ${role}`, async ({ browser, page }) => {
    setup.setTimeout(90_000); // a TOTP retry can wait out one 30 s window (see signIn)
    const path = STORAGE_STATE[role];
    if (existsSync(path)) {
      const context = await browser.newContext({ storageState: path });
      const probe = hydrating(await context.newPage());
      await probe.goto("/admin");
      // Not the URL: a stale session or unlock cookie renders the 404 page at /admin itself.
      const reusable = await probe
        .getByRole("button", { name: /sign out/i })
        .first()
        .waitFor({ timeout: 5_000 })
        .then(() => true, () => false);
      await context.close();
      if (reusable) return;
    }
    const strong = role === "owner" || role === "developer";
    const totpSecret = strong ? process.env.E2E_TOTP_SECRET : undefined;
    if (strong) expect(totpSecret, "Set E2E_TOTP_SECRET for the owner's authenticator app").toBeTruthy();
    await signIn(page, E2E_USERS[role].email, totpSecret);
    await page.context().storageState({ path });
  });
}
