/** The only check a typed confirmation makes on the page; the server checks the same text again. */
export function typedConfirmMatches(typed: string, expected: string): boolean {
  return typed.trim() === expected;
}
