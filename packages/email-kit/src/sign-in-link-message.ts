import { oneLine, renderEmail, type EmailTheme, type Rendered } from "./layout";

/**
 * The email that carries a sign-in link. The link only opens the sign-in page.
 * A copy for another inbox leaves the link out.
 */
export function signInLinkMessage(input: {
  brand: string;
  name?: string | null;
  url: string;
  /** Already formatted, for example "27 Oct 2026, 12:00 UTC". */
  validUntil: string;
  copy?: boolean;
  /** Sent automatically because the previous link is about to expire. */
  renewal?: boolean;
  theme?: EmailTheme;
}): Rendered {
  const name = input.name?.trim() ? oneLine(input.name) : "there";
  const brand = oneLine(input.brand, 80);
  return renderEmail(
    input.renewal ? `Your new sign-in link for the ${brand} admin` : `Your sign-in link for the ${brand} admin`,
    {
      preheader: "Opens the sign-in page. Your password is still needed.",
      heading: input.renewal ? "Your new sign-in link" : "Your sign-in link",
      paragraphs: [
        input.renewal
          ? `Hi ${name}, your last sign-in link expires soon, so here is a new one. Use it to open the sign-in page on a new device or browser.`
          : `Hi ${name}, use this link to open the sign-in page on a new device or browser.`,
        "It does not sign you in. Your password is still needed, and a second factor when you have one turned on.",
      ],
      details: [["Works until", oneLine(input.validUntil, 80)]],
      button: { label: "Open the sign-in page", url: input.url },
      footnote: input.renewal
        ? "New links are sent automatically while you keep signing in. After a long break they stop; ask an administrator for one."
        : "If you did not ask for this, you can ignore this email.",
    },
    { brand: input.brand, copy: input.copy, theme: input.theme },
  );
}
