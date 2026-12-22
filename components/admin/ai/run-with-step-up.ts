// Runs a sensitive action that needs the MFA window. When it is refused with
// "step_up_needed", asks the user (who opens the step-up dialog), then repeats
// the same action exactly once. Later tickets use it as:
//   await runWithStepUp(() => saveKey(input), () => openStepUpDialog());
// `ask` resolves true once the window is open.

export type StepUpRun = { ok: boolean; error?: string };

export async function runWithStepUp<T extends StepUpRun>(
  run: () => Promise<T>,
  ask: () => Promise<boolean>
): Promise<T | { ok: false; error: "step_up_cancelled" }> {
  const first = await run();
  if (first.ok || first.error !== "step_up_needed") return first;
  if (!(await ask())) return { ok: false, error: "step_up_cancelled" };
  return run();
}
