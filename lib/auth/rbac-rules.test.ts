import assert from "node:assert/strict";
import { test } from "node:test";

import { diffMatrix, validateMatrix, type Matrix } from "./rbac-rules";
import { authKit, canBeGranted, defaultPermissionsFor } from "./kit-config";

// Regression: saving the matrix for a custom role (a row in the roles table,
// not in authKit.roles) returned "No changes to save." because the diff only
// walked the built-in roles.
type Role = keyof Matrix;
type Permission = Matrix[Role] extends ReadonlySet<infer P> ? P : never;
const CUSTOM = "E2E_CUSTOM" as Role;
const roles: Role[] = [...authKit.roles, CUSTOM];
const matrixWith = (role: Role, permission: Permission): Matrix =>
  Object.fromEntries(roles.map((r) => [r, new Set(r === role ? [permission] : [])])) as Matrix;
const empty = (): Matrix => Object.fromEntries(roles.map((r) => [r, new Set()])) as Matrix;

test("a custom role's change is diffed when the live role list is passed", () => {
  const before = empty();
  const after = matrixWith(CUSTOM, "viewDashboard");
  assert.deepEqual(diffMatrix(before, after, roles), [{ role: CUSTOM, permission: "viewDashboard", granted: true }]);
  assert.deepEqual(diffMatrix(before, after), [], "built-in roles only: the custom cell is invisible");
});

test("a never-grantable permission on a custom role is refused", () => {
  assert.equal(validateMatrix(matrixWith(CUSTOM, "managePermissions"), roles).ok, false);
});

// The unlock actions (lib/actions/step-up.ts) check manageAi, so everyone whose actions need the unlock must hold it.
test("every built-in role that holds manageAiProviders or manageMediaAccounts also holds manageAi", () => {
  for (const role of authKit.roles) {
    const granted = defaultPermissionsFor(role);
    if (granted.includes("manageAiProviders") || granted.includes("manageMediaAccounts")) assert.ok(granted.includes("manageAi"), role);
  }
});

test("media accounts: super admins and developers manage them, only developers reveal a credential", () => {
  const holders = (permission: Permission) => authKit.roles.filter((role) => defaultPermissionsFor(role).includes(permission)).sort();
  assert.deepEqual(holders("manageMediaAccounts"), ["DEVELOPER", "SUPER_ADMIN"]);
  assert.deepEqual(holders("revealMediaCredentials"), ["DEVELOPER"]);
  for (const permission of ["manageMediaAccounts", "revealMediaCredentials"] as const) {
    assert.equal(canBeGranted("MANAGER", permission), false, permission);
    assert.equal(validateMatrix(matrixWith(CUSTOM, permission), roles).ok, false, permission);
  }
});
