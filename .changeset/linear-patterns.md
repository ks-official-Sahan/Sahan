---
"@sahan-sac/ai-core": patch
"@sahan-sac/analytics-kit": patch
"@sahan-sac/blog-kit": patch
"@sahan-sac/chat-kit": patch
"@sahan-sac/email-kit": patch
"@sahan-sac/media-kit": patch
---

Text with one character repeated many thousands of times no longer stalls the parsers. The regular expressions for HTML tags, chart tables, slugs, page paths, email addresses, mailboxes, bearer tokens and bucket listings took time that grew with the square of the length or worse; they now read the text once.
