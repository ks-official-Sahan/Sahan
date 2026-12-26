// Moves the site's own photos and music to Cloudinary: `pnpm assets:upload`.
// Put new files in public/me, public/works, public/mascots or public/aud first. Each file is
// uploaded, checked, given a preview line in lib/works/previews.json and removed from public/.
// Operator guide: docs/admin.md, "Site photos on Cloudinary".
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { signCloudinaryUpload } from "@sahan-sac/media-kit/signature";
import { AUDIO, DIRS, EXT, SITE_CLOUD, WIDTHS, photoUrl, trackUrl } from "../lib/image-loader.mjs";

const TAG = "[upload-assets]";
const PREVIEWS = "lib/works/previews.json";
const PARALLEL = 6;

/** The account from the three variables or CLOUDINARY_URL, or null. */
export function account(env) {
  const cloud = env.CLOUDINARY_CLOUD_NAME?.trim();
  const key = env.CLOUDINARY_API_KEY?.trim();
  const secret = env.CLOUDINARY_API_SECRET?.trim();
  if (cloud && key && secret) return { cloud, key, secret };
  const m = /^cloudinary:\/\/([^:]+):([^@]+)@([\w-]+)/.exec(env.CLOUDINARY_URL?.trim() ?? "");
  return m ? { key: m[1], secret: m[2], cloud: m[3] } : null;
}

export async function readAssets(root = "public") {
  const assets = [];
  for (const dir of [...DIRS, "aud"])
    for (const file of (await fs.readdir(path.join(root, dir)).catch(() => [])).sort())
      if ((dir === "aud" ? AUDIO : EXT).test(file)) assets.push({ src: `/${dir}/${file}`, file: path.join(root, dir, file), body: await fs.readFile(path.join(root, dir, file)) });
  return assets;
}

async function call(fetchImpl, what, url, init = {}) {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(60_000) });
  // The body can echo the request, so only the status is reported.
  if (!response.ok) throw new Error(`${what} answered ${response.status}`);
  return response;
}

/**
 * Uploads one file and makes every size the site asks for. Throws unless Cloudinary holds exactly
 * these bytes: an existing asset is never replaced, because caches keep the old one under the same address.
 */
export async function upload({ src, file, body }, { cloud, key, secret }, fetchImpl = fetch, now = Date.now) {
  const type = AUDIO.test(src) ? "video" : "image";
  const params = { overwrite: "false", public_id: `site${src.replace(/\.\w+$/, "")}`, timestamp: String(Math.floor(now() / 1000)) };
  const form = new FormData();
  for (const [name, value] of Object.entries(params)) form.set(name, value);
  form.set("api_key", key);
  form.set("signature", signCloudinaryUpload(params, secret));
  form.set("file", new Blob([body]), path.basename(file));
  const stored = await (await call(fetchImpl, `the upload of ${src}`, `https://api.cloudinary.com/v1_1/${cloud}/${type}/upload`, { method: "POST", body: form })).json();
  if (stored.etag !== createHash("md5").update(body).digest("hex")) throw new Error(`${src} is taken by another file on Cloudinary: give the new file a new name`);
  const urls = type === "video" ? [trackUrl(src)] : WIDTHS.map((width) => photoUrl(src, width));
  await Promise.all(urls.map(async (url) => {
    const answer = await call(fetchImpl, url, url);
    if (!answer.headers.get("content-type")?.startsWith(type === "video" ? "audio/" : "image/")) throw new Error(`${url} is not ${type === "video" ? "audio" : "an image"}`);
    await answer.arrayBuffer();
  }));
}

async function main() {
  const found = account(process.env);
  if (!found) throw new Error("set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET, or CLOUDINARY_URL");
  if (found.cloud !== SITE_CLOUD) throw new Error(`these variables are for "${found.cloud}", and lib/image-loader.mjs serves from "${SITE_CLOUD}"`);
  const { default: sharp } = await import("sharp");
  const assets = await readAssets();
  const queue = [...assets];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let asset = queue.shift(); asset; asset = queue.shift()) await upload(asset, found);
  }));

  // A 16 px copy, small enough to sit in the page and show blurred while the photo loads.
  const previews = JSON.parse(await fs.readFile(PREVIEWS, "utf8"));
  for (const { src, body } of assets.filter((asset) => EXT.test(asset.src)))
    previews[src] ??= `data:image/webp;base64,${(await sharp(body).resize(16).webp({ quality: 40 }).toBuffer()).toString("base64")}`;
  await fs.writeFile(PREVIEWS, `${JSON.stringify(Object.fromEntries(Object.entries(previews).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`);

  // Last, once every file is uploaded, checked and listed.
  if (!process.argv.includes("--keep")) for (const { file } of assets) await fs.rm(file);
  console.log(`${TAG} ${assets.length} files on Cloudinary. Commit lib/works/previews.json.`);
  console.log(`${TAG} Then open Admin > Media > Library and press "Sync site files", so the library lists them.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    console.error(`${TAG} ${error.message}`);
    process.exitCode = 1;
  });
}
