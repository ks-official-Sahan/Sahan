import { escapeHtml, safeUrl } from "./guards";

// One layout for every email. It has to survive three kinds of client: Outlook on
// Windows (tables, no rounded corners, no padding on links), Gmail (inline styles
// only) and Apple Mail (dark mode). So the light design is inline on tables, and
// the <style> block holds only what a client may drop: the dark colours. Each field
// is escaped here, so a template passes raw text in and never builds HTML by hand.

export interface Rendered {
  subject: string;
  html: string;
  text: string;
}

/** Colour and weight of a status label or notice. The words always carry the meaning too. */
export type EmailTone = "neutral" | "success" | "warning" | "danger";

export interface EmailContent {
  preheader: string;
  /** A short label above the heading, for example "Down" or "Recovered". */
  status?: { label: string; tone: EmailTone };
  heading: string;
  /** Plain paragraphs. Line breaks inside one are kept. */
  paragraphs: readonly string[];
  /** A one-time code, set large so it can be read across a room and selected with one tap. */
  code?: string;
  /** Someone's own words, set apart from the email's. Line breaks are kept. */
  quote?: string;
  /** Label and value rows, for example device and time of a new sign-in. */
  details?: ReadonlyArray<readonly [label: string, value: string]>;
  /** What the reader must not miss, for example what to do when a sign-in was not theirs. */
  notice?: { text: string; tone: EmailTone };
  button?: { label: string; url: string; note?: string };
  /** A smaller second link under the button, for example "Sign in later". */
  secondaryLink?: { label: string; url: string; note?: string };
  footnote?: string;
}

export interface RenderOptions {
  /** Shown above the heading and as the text signature. */
  brand: string;
  /**
   * A copy for someone other than the recipient (CC): every link is left out
   * and a note says so, because a link in an account email is for its
   * recipient alone (whoever holds an invite or reset link owns the account).
   */
  copy?: boolean;
  /**
   * Per-send brand tokens, for a platform that mails on behalf of many brands. Every field is optional and the
   * neutral defaults stay when one is left out or invalid. The caller owns contrast: white button text must
   * read on `accent` (WCAG AA, 4.5:1).
   */
  theme?: EmailTheme;
}

export interface EmailTheme {
  /** Button and link colour, `#rrggbb`. */
  accent?: string;
  /**
   * Button and link colour in dark mode, `#rrggbb`. Pick a light one: the button text on it is dark.
   * Left out, a custom `accent` keeps its button and links turn light grey.
   */
  accentDark?: string;
  /** Page background behind the card, `#rrggbb`. */
  canvas?: string;
  /** https logo shown above the heading, at most 40 px high. Its alt text is the brand. */
  logoUrl?: string;
  /** One or two letters in an accent square beside the brand name. Drawn as text, so no client blocks it. Ignored with a logo. */
  mark?: string;
}

const DEFAULT_ACCENT = "#18181b";
const DEFAULT_CANVAS = "#f4f4f5";
const HEX = /^#[0-9a-f]{6}$/i;

const colour = (value: string | undefined, fallback: string) =>
  value !== undefined && HEX.test(value) ? value : fallback;

/** An https logo URL, or null. A bad or plain-http URL is dropped instead of failing the send. */
function logo(value: string | undefined): string | null {
  if (value === undefined) return null;
  try {
    const url = safeUrl(value);
    return url.startsWith("https:") ? url : null;
  } catch {
    return null;
  }
}

export const COPY_NOTE =
  "This is a copy for your records. The links in the original were left out: only its recipient can use them.";

/** Collapses whitespace and line breaks and cuts to a length, for subjects and names. */
export function oneLine(value: string, max = 80): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

const lines = (value: string) => escapeHtml(value).replace(/\r\n|\r|\n/g, "<br>");

const INK = "#18181b";
const MUTED = "#5b5b64";
const LINE = "#e4e4e7";
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,'Courier New',monospace";
/** Long addresses and links wrap instead of widening the message on a phone. */
const WRAP = "overflow-wrap:anywhere;word-break:break-word";

/** Text on fill is at least 4.5:1 in both themes. */
const TONES: Record<EmailTone, { fill: string; text: string; darkFill: string; darkText: string }> = {
  neutral: { fill: "#f4f4f5", text: "#3f3f46", darkFill: "#2a2f2d", darkText: "#d6dbd9" },
  success: { fill: "#e3f5ec", text: "#0b5d3b", darkFill: "#12372a", darkText: "#8fe3bd" },
  warning: { fill: "#fdf0d5", text: "#7a4300", darkFill: "#3d2c0c", darkText: "#f7cf85" },
  danger: { fill: "#fde8e8", text: "#9b1c1c", darkFill: "#46191a", darkText: "#ffb4b1" },
};

function darkStyles(theme: EmailTheme | undefined): string {
  const custom = theme?.accent !== undefined && HEX.test(theme.accent);
  const chosen = theme?.accentDark !== undefined && HEX.test(theme.accentDark) ? theme.accentDark : null;
  const link = chosen ?? "#f4f4f5";
  const rules = [
    ".e-bg{background:#121614!important}",
    ".e-card{background:#1b201e!important;border-color:#303735!important}",
    ".e-ink{color:#eef2f0!important}",
    ".e-muted{color:#a9b3af!important}",
    ".e-line{border-color:#303735!important}",
    ".e-box{background:#262c29!important;color:#eef2f0!important}",
    `.e-link{color:${link}!important}`,
    // A brand that gave only `accent` keeps its own button.
    ...(custom && !chosen ? [] : [`.e-btn{background:${link}!important;color:#121614!important}`]),
    ...Object.entries(TONES).map(([tone, look]) => `.e-${tone}{background:${look.darkFill}!important;color:${look.darkText}!important}`),
  ];
  return `<style>:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme:dark){${rules.join("")}}</style>`;
}

export function renderEmail(subjectInput: string, content: EmailContent, options: RenderOptions): Rendered {
  const { brand, copy = false, theme } = options;
  const accent = colour(theme?.accent, DEFAULT_ACCENT);
  const canvas = colour(theme?.canvas, DEFAULT_CANVAS);
  const logoUrl = logo(theme?.logoUrl);
  const mark = theme?.mark?.trim().slice(0, 2);
  const subject = copy ? oneLine(`Copy: ${subjectInput}`, 200) : subjectInput;
  const button = !copy && content.button ? { ...content.button, url: safeUrl(content.button.url) } : null;
  const secondary =
    !copy && content.secondaryLink ? { ...content.secondaryLink, url: safeUrl(content.secondaryLink.url) } : null;
  const paragraphs = copy ? [COPY_NOTE, ...content.paragraphs] : content.paragraphs;

  const table = (style: string, rows: string, attributes = "") =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"${attributes} style="width:100%;border-collapse:separate;border-spacing:0;${style}">${rows}</table>`;
  const box = (className: string, look: string, inner: string) =>
    table("margin:0 0 20px", `<tr><td class="${className}" style="${look}">${inner}</td></tr>`);

  const masthead = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(brand)}" height="40" style="display:block;max-height:40px;width:auto;border:0">`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${
        mark
          ? `<td class="e-btn" aria-hidden="true" width="28" height="28" align="center" style="width:28px;height:28px;border-radius:8px;background:${accent};color:#ffffff;font-size:14px;line-height:28px;font-weight:700">${escapeHtml(mark)}</td><td width="10" style="width:10px;font-size:0">&nbsp;</td>`
          : ""
      }<td class="e-ink" style="font-size:14px;line-height:20px;font-weight:600;color:${INK}">${escapeHtml(brand)}</td></tr></table>`;

  const card = [
    content.status
      ? `<p style="margin:0 0 12px;font-size:12px;line-height:18px"><span class="e-${content.status.tone}" style="display:inline-block;padding:3px 10px;border-radius:99px;font-weight:600;background:${TONES[content.status.tone].fill};color:${TONES[content.status.tone].text}">${escapeHtml(content.status.label)}</span></p>`
      : "",
    `<h1 class="e-ink" style="margin:0 0 14px;font-size:24px;line-height:30px;font-weight:600;letter-spacing:-0.02em;color:${INK};${WRAP}">${escapeHtml(content.heading)}</h1>`,
    ...paragraphs.map((paragraph) => `<p class="e-ink" style="margin:0 0 16px;font-size:16px;line-height:25px;color:${INK};${WRAP}">${lines(paragraph)}</p>`),
    content.code
      ? box("e-box", `padding:20px 12px;border-radius:12px;background:#f4f4f5;color:${INK};text-align:center;${MONO};font-size:32px;line-height:40px;font-weight:600;letter-spacing:0.18em`, escapeHtml(content.code))
      : "",
    content.quote
      ? box("e-box", `padding:16px 18px;border-radius:12px;background:#f4f4f5;color:${INK};font-size:16px;line-height:25px;${WRAP}`, lines(content.quote))
      : "",
    content.details?.length
      ? table(
          "margin:0 0 20px",
          content.details
            .map(
              ([label, value]) =>
                `<tr><td class="e-muted e-line" width="34%" valign="top" style="width:34%;padding:10px 12px 10px 0;border-top:1px solid ${LINE};font-size:14px;line-height:21px;color:${MUTED}">${escapeHtml(label)}</td><td class="e-ink e-line" valign="top" style="padding:10px 0;border-top:1px solid ${LINE};font-size:14px;line-height:21px;color:${INK};${WRAP}">${escapeHtml(value)}</td></tr>`
            )
            .join("")
        )
      : "",
    content.notice
      ? box(`e-${content.notice.tone}`, `padding:14px 16px;border-radius:12px;background:${TONES[content.notice.tone].fill};color:${TONES[content.notice.tone].text};font-size:14px;line-height:21px;${WRAP}`, lines(content.notice.text))
      : "",
    button
      ? // The cell carries the colour and the Outlook padding; the link carries the padding everywhere else.
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 14px"><tr><td class="e-btn" align="center" bgcolor="${accent}" style="border-radius:99px;background:${accent};mso-padding-alt:14px 26px"><a class="e-btn" href="${escapeHtml(button.url)}" style="display:inline-block;padding:14px 26px;border-radius:99px;background:${accent};color:#ffffff;text-decoration:none;font-size:16px;line-height:20px;font-weight:600">${escapeHtml(button.label)}</a></td></tr></table>` +
        (button.note ? `<p class="e-muted" style="margin:0 0 10px;font-size:14px;line-height:21px;color:${MUTED}">${escapeHtml(button.note)}</p>` : "") +
        `<p class="e-muted" style="margin:0 0 4px;font-size:13px;line-height:20px;color:${MUTED}">Or paste this link into your browser:<br><a class="e-link" href="${escapeHtml(button.url)}" style="color:${accent};word-break:break-all">${escapeHtml(button.url)}</a></p>`
      : "",
    secondary
      ? table(
          "margin:20px 0 0",
          `<tr><td class="e-ink e-line" style="padding:16px 0 0;border-top:1px solid ${LINE};font-size:14px;line-height:21px;color:${INK}"><strong style="font-weight:600">${escapeHtml(secondary.label)}</strong><br><a class="e-link" href="${escapeHtml(secondary.url)}" style="color:${accent};word-break:break-all">${escapeHtml(secondary.url)}</a>${secondary.note ? `<br><span class="e-muted" style="color:${MUTED}">${escapeHtml(secondary.note)}</span>` : ""}</td></tr>`
        )
      : "",
    content.footnote
      ? `<p class="e-muted" style="margin:20px 0 0;font-size:13px;line-height:20px;color:${MUTED};${WRAP}">${lines(content.footnote)}</p>`
      : "",
  ].join("");

  const html = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(subject)}</title>${darkStyles(theme)}</head>`,
    `<body class="e-bg" style="margin:0;padding:0;background:${canvas};${FONT};color:${INK};-webkit-text-size-adjust:100%">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(copy ? `Copy: ${content.preheader}` : content.preheader)}</div>`,
    table(
      `background:${canvas}`,
      // Outlook on Windows ignores max-width, so it gets a fixed table of its own.
      `<tr><td align="center" style="padding:28px 12px 40px"><!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->${table(
        `max-width:560px;margin:0 auto;text-align:left;${FONT}`,
        `<tr><td style="padding:0 8px 18px">${masthead}</td></tr><tr><td class="e-card" style="background:#ffffff;border:1px solid ${LINE};border-radius:16px;padding:28px 24px">${card}</td></tr>`
      )}<!--[if mso]></td></tr></table><![endif]--></td></tr>`,
      ' class="e-bg"'
    ),
    `</body></html>`,
  ].join("");

  const block = (value: string | undefined) => (value ? [value, ""] : []);
  const text = [
    ...(content.status ? [`[${content.status.label}]`] : []),
    content.heading,
    "",
    ...paragraphs.flatMap((paragraph) => [paragraph, ""]),
    ...block(content.code),
    ...block(content.quote),
    ...(content.details?.length ? [...content.details.map(([label, value]) => `${label}: ${value}`), ""] : []),
    ...block(content.notice?.text),
    ...(button ? [`${button.label}: ${button.url}`, ...(button.note ? [button.note] : []), ""] : []),
    ...(secondary ? [`${secondary.label}: ${secondary.url}`, ...(secondary.note ? [secondary.note] : []), ""] : []),
    ...block(content.footnote),
    `-- ${brand}`,
  ].join("\n");

  return { subject, html, text };
}
