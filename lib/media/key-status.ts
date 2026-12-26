import { credentialKeyId, credentialKeyProblem, credentialKeys, previousKeyProblem, sealedKeyIds, type CredentialKeyProblem } from "@sahan-sac/media-kit/seal";

export interface MediaKeyStatus {
  /** MEDIA_CREDENTIALS_KEY is missing or short: nothing can be saved, and nothing else here is known. */
  keyProblem: CredentialKeyProblem | null;
  /** MEDIA_CREDENTIALS_KEY_PREVIOUS is set but too short to use. */
  previousShort: boolean;
  /** The previous key is set and no account needs it. */
  removable: boolean;
  /** Account ids still sealed with the previous key. */
  needsPrevious: string[];
  /** Account ids that open with neither key. */
  unopenable: string[];
}

/** The encryption key's state for the Accounts page, from the key ids in the stored text: no value is opened. */
export function mediaKeyStatus(rows: ReadonlyArray<{ id: string; sealed: string }>, current: string | undefined, previous: string | undefined): MediaKeyStatus {
  const keyProblem = credentialKeyProblem(current);
  const previousShort = previousKeyProblem(previous) !== null;
  if (keyProblem) return { keyProblem, previousShort, removable: false, needsPrevious: [], unopenable: [] };
  const [currentId, ...older] = credentialKeys(current, previous).map(credentialKeyId);
  const needsPrevious: string[] = [];
  const unopenable: string[] = [];
  for (const { id, sealed } of rows) {
    let keys: string[] = [];
    try {
      keys = sealedKeyIds(sealed);
    } catch {
      // Damaged text: counted below.
    }
    if (keys.length === 0 || keys.some((key) => key !== currentId && !older.includes(key))) unopenable.push(id);
    else if (keys.some((key) => key !== currentId)) needsPrevious.push(id);
  }
  return { keyProblem, previousShort, removable: Boolean(previous?.trim()) && !previousShort && needsPrevious.length === 0, needsPrevious, unopenable };
}
