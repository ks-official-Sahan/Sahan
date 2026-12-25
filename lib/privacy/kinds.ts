// Apart from ./schema so the public form's bundle does not carry zod.
export const PRIVACY_REQUEST_KINDS = {
  access: "See my data",
  correct: "Correct my data",
  delete: "Delete my data",
  other: "Something else about my data",
} as const;

export type PrivacyRequestKind = keyof typeof PRIVACY_REQUEST_KINDS;
