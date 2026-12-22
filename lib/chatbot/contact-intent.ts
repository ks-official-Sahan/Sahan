// Whether a visitor's message asks to hire or contact the owner, so the widget
// can show the contact form. It runs in the browser, only shows the form, and
// reads no contact details.
const INTENT =
  /\b(hire|hiring|get in touch|contact (you|him|sahan|details|form|info)|(reach|call|email|message) (you|him|sahan)|(work|speak|talk) (with|to) (you|him|sahan)|(a|get|send|free) quote|available for (work|a project|freelance)|how (can|do) (i|we) contact|i want to contact)\b/i;

export const asksForContact = (message: string): boolean => INTENT.test(message);
