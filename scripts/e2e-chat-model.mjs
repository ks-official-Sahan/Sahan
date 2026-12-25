// A stand-in chat model for the e2e server (scripts/e2e-local.mjs): an OpenAI-compatible
// address on this machine, so the chatbot answers in tests without a key, a cost or the network.
// Its reply says how many questions the prompt held, which proves that a conversation goes on,
// and links a public page, which must then show as a source.
import { createServer } from "node:http";

const MODEL = "e2e-chat";

createServer(async (request, response) => {
  if (request.method !== "POST" || !request.url?.endsWith("/chat/completions")) {
    response.writeHead(404).end();
    return;
  }
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  const prompt = body.messages.findLast((message) => message.role === "user").content;
  const text = typeof prompt === "string" ? prompt : prompt.map((part) => part.text ?? "").join("");
  const asked = (text.match(/^Visitor: /gm) ?? []).length + 1;
  const sentences = [`This is question ${asked}.`, " More is on the [About page](/about)."];
  const usage = { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 };
  const base = { id: "e2e", created: 0, model: MODEL };

  if (!body.stream) {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ ...base, object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: sentences.join("") }, finish_reason: "stop" }], usage }));
    return;
  }
  const send = (event) => response.write(`data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", ...event })}\n\n`);
  response.writeHead(200, { "content-type": "text/event-stream" });
  for (const content of sentences) send({ choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }] });
  send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage });
  response.end("data: [DONE]\n\n");
}).listen(Number(process.argv[2]), "127.0.0.1");
