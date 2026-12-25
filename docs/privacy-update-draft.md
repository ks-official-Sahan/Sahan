# DRAFT for the owner: update to /privacy and /cookies

**Not published. This is a proposal, not legal advice.** The live page
(`app/(site)/privacy/page.tsx`) is unchanged. Edit this text, publish it on
`/privacy`, then record it as live on Admin, Chatbot settings. Until then
conversation deletion, weekly drafting and AI-written lead drafts stay off.

## Check before publishing

- Keep only the AI Providers switched on for the chatbot, or allowed to write
  drafts, in production (Admin, AI Providers). The list below is every built-in one.
- Add the name of the service behind OmniRoute or a custom Provider if one is on.
- Keep the Voyage line only if Voyage search is switched on.
- Some Providers may use what they receive to improve their products, depending on
  the plan (for example the unpaid Gemini service). Admin, AI Providers shows the
  terms recorded for each. If such a Provider is on for chat, keep the sentence
  about it.
- Confirm the legal basis for using conversations to improve answers and for
  AI-written lead drafts. The text below proposes legitimate interest.

## What is collected and why: replace the "Chat assistant" item

> **Chat assistant:** the messages you send and its replies, linked to a random
> conversation id kept in the open page and in a cookie that ends with your
> browser session, so the conversation can continue. If you leave your contact details in the chat, they are saved as an
> enquiry together with the conversation. Two necessary cookies support the chat:
> one with a random visitor id, and one that lets only your browser continue its
> conversations and links a contact form sent from the chat to one. See the cookie
> policy.

## What is collected and why: add two items

> **Improving the chat assistant's answers:** once a week, questions the assistant
> could not answer well may be sent to an AI provider to draft better answers.
> Text that looks like a personal detail, such as an email address or phone number,
> is removed first. That removal is automatic and may miss something. A person
> reviews every draft before the assistant uses it.

> **Drafts written from an enquiry:** when you send an enquiry, an AI provider may
> be given a copy with your personal details removed, to propose a general question
> and answer for the assistant. That removal is automatic and may miss something. A
> person reviews every draft before it is used.

## Legal bases: replace the legitimate interest part

> and a legitimate interest in running a secure, working site and in improving the
> chat assistant's answers (visit counts, security, reviewing questions). You can
> object to this use at any time.

## Who helps process it: replace the AI model provider item

> AI providers, which answer chat messages and draft improved answers. A message
> goes to one of them, and to another if the first does not respond: Google (Gemini
> and Vertex AI), OpenRouter, Groq, NVIDIA, Mistral, Cloudflare Workers AI, OpenAI,
> Anthropic, DeepSeek, xAI and Perplexity. OpenRouter passes the message on to the
> company that runs the chosen model. Depending on the plan, some of these
> companies may use what they receive to improve their own services, so please do
> not put sensitive details in the chat.

> Upstash (Redis): when the database is resting, a chat message or a form entry
> is held there, encrypted, until it is saved to the database, normally within
> two hours and at most about a day. (Owner: check this against the current Upstash item on /privacy;
> before 2.4.0 Upstash held no message text.)

> Voyage AI: finding the parts of this site that match your question. It receives
> public site content, and your question after text that looks like a secret or a
> personal detail is removed.

## How long it is kept: replace the first item

> Contact messages and feedback: until they are no longer needed, or until you ask
> for deletion.

> Chat conversations: deleted automatically within a few days of 180 days after the
> last message. A conversation linked to an enquiry is kept with that enquiry. You
> can ask for either to be deleted sooner.

> Questions and answers written from conversations or enquiries, with personal
> details removed: until they are no longer needed.

The existing backup item still applies: deleted conversations leave the backups as
those age out.

## /cookies page: replace the sahan_chat_vid item, add sahan_chat_conv

The live page (`app/(site)/cookies/page.tsx`) is unchanged and says
`sahan_chat_vid` is set only when the network address cannot be read. That stops
being true when #174 goes live, and `sahan_chat_conv` is new with #168. Publish
this wording with that release. Both stay under the necessary cookies.

> **sahan_chat_vid**: a random, signed visitor id, set when you use the chat
> assistant. It makes sure only you can rate the replies in your conversation, and
> limits use fairly when your network address cannot be read. 180 days.

> **sahan_chat_conv**: signed copies of the random ids of up to five of your newest
> conversations, set when you use the chat assistant. It makes sure only your browser
> can continue them, and links a contact form you send from the chat to its
> conversation. It ends with your browser session.
