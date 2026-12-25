// Docker-free database for `pnpm e2e:local` (scripts/e2e-local.mjs starts it when
// Docker is missing or fails, or with E2E_DB=pglite). PGlite is real Postgres
// compiled to WASM, held in memory: the schema's arrays, JSONB and raw SQL all
// work, and the data is gone when this process exits.
//   - Postgres wire protocol on 127.0.0.1:E2E_PG_PORT (Prisma migrate, seeds).
//   - A WebSocket-to-TCP bridge on 127.0.0.1:E2E_WS_PORT, standing in for Neon's
//     wsproxy, so the app's Neon driver (lib/db/prisma.ts, NEON_WS_PROXY) works.
// Prints "ready" once both listen.
import { createConnection } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { WebSocketServer } from "ws";

const PG_PORT = Number(process.env.E2E_PG_PORT ?? 54329);
const WS_PORT = Number(process.env.E2E_WS_PORT ?? 54330);
const HOST = "127.0.0.1";

const db = await PGlite.create();
// The server queues single messages, so between the Parse and the Sync of one
// connection's statement another connection could put its own ("bind message
// supplies 1 parameters, but prepared statement requires 2"). It already keeps to
// one connection during a transaction; an unfinished statement now counts as one.
const inTransaction = db.isInTransaction.bind(db);
const send = db.execProtocolRawStream.bind(db);
let midStatement = false;
db.execProtocolRawStream = (message, options) => {
  midStatement = "PBDECH".includes(String.fromCharCode(message[0]));
  return send(message, options);
};
db.isInTransaction = () => midStatement || inTransaction();
// One PGlite instance serves every connection; the server queues their queries
// and keeps an open transaction on its own connection.
const pg = new PGLiteSocketServer({ db, port: PG_PORT, host: HOST, maxConnections: 64 });
await pg.start();

// Neon's driver asks for ws://host/v1?address=…; the bridge ignores the address
// and always pipes to the local PGlite socket, so it can reach nothing else.
const wss = new WebSocketServer({ host: HOST, port: WS_PORT });
wss.on("connection", (socket) => {
  const tcp = createConnection({ host: HOST, port: PG_PORT });
  const pending = [];
  tcp.on("connect", () => pending.splice(0).forEach((chunk) => tcp.write(chunk)));
  const close = () => {
    tcp.destroy();
    socket.close();
  };
  socket.on("message", (data) => {
    // A client's Terminate ('X', length 4) gets no reply and pglite-socket keeps
    // the connection open, so a pool's end() would wait forever: close it here.
    if (data.length === 5 && data[0] === 0x58 && data.readInt32BE(1) === 4) return close();
    if (tcp.connecting) pending.push(data);
    else tcp.write(data);
  });
  tcp.on("data", (data) => socket.send(data));
  tcp.on("close", close).on("error", close);
  socket.on("close", close).on("error", close);
});
await new Promise((resolve, reject) => wss.once("listening", resolve).once("error", reject));

// In-memory: nothing to flush, and pg.stop() would wait on open client sockets.
process.on("SIGTERM", () => process.exit(0)).on("SIGINT", () => process.exit(0));
console.log("ready");
