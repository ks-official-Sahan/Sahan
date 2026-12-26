"use client";

import ActionForm from "@/components/admin/ui/ActionForm";
import { updatePasskeySignInAction } from "@/lib/actions/settings";
import type { PasskeySignInSetting } from "@/lib/settings/schema";

import { SaveBar, SwitchRow } from "./SettingsFields";

/** The DEVELOPER-only switch for signing in with a passkey alone. */
export default function PasskeySignInForm({ value }: { value: PasskeySignInSetting }) {
  return (
    <ActionForm action={updatePasskeySignInAction} className="space-y-5">
      <SwitchRow
        name="enabled"
        label={<>Show &quot;Sign in with a passkey&quot; on the sign-in page</>}
        hint="Each person picks a passkey saved on their device. It must check a fingerprint, face or device PIN, so it replaces both the password and the second step. Accounts without a passkey sign in as before."
        on={value.enabled}
      />
      <SaveBar>Save passkey sign-in</SaveBar>
    </ActionForm>
  );
}
