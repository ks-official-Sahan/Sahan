// Runs in the build after resize-photos: puts the site's own photos (public/me, public/works)
// on Cloudinary and records where they are, so lib/image-loader.mjs can serve them from there.
// Without Cloudinary credentials, or when any step fails, the build goes on and the site
// serves its own copies from public/w. Operator guide: docs/admin.md, "Site photos on Cloudinary".
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { cloudinaryImageUrl } from "@sahan-sac/media-kit/delivery";
import { signCloudinaryUpload } from "@sahan-sac/media-kit/signature";
import { DIRS, EXT, WIDTHS } from "../lib/image-loader.mjs";

const TAG = "[cloud-assets]";
/** Gitignored. next.config.ts reads it. */
export const CDN_FILE = "public/w/cdn.txt";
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

export async function readPhotos(root = "public") {
  const photos = [];
  for (const dir of DIRS)
    for (const file of (await fs.readdir(path.join(root, dir))).sort())
      if (EXT.test(file)) photos.push({ name: `${dir}/${file.replace(EXT, "")}`, file, body: await fs.readFile(path.join(root, dir, file)) });
  return photos;
}

/** One folder per set of photos: a changed photo gets a new address, so no cache serves the old one. */
export function revision(photos) {
  const hash = createHash("sha256");
  for (const { name, body } of photos) hash.update(name).update("\0").update(createHash("sha256").update(body).digest());
  return hash.digest("hex").slice(0, 10);
}

async function call(fetchImpl, what, url, init) {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(30_000) });
  // The body can echo the request, so only the status is reported.
  if (!response.ok) throw new Error(`${what} answered ${response.status}`);
  return response;
}

/** Uploads what is missing and returns the base URL. Throws when any photo is not there afterwards. */
export async function upload(photos, { cloud, key, secret }, fetchImpl = fetch, now = Date.now) {
  const folder = `site/${revision(photos)}`;
  const api = `https://api.cloudinary.com/v1_1/${cloud}`;
  const list = await call(fetchImpl, "the asset list", `${api}/resources/image/upload?prefix=${encodeURIComponent(`${folder}/`)}&max_results=500`, {
    headers: { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString("base64")}` },
  });
  const there = new Set((await list.json()).resources.map((asset) => asset.public_id));
  const missing = photos.filter(({ name }) => !there.has(`${folder}/${name}`));
  const queue = [...missing];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let photo = queue.shift(); photo; photo = queue.shift()) {
      const params = { overwrite: "false", public_id: `${folder}/${photo.name}`, timestamp: String(Math.floor(now() / 1000)) };
      const form = new FormData();
      for (const [name, value] of Object.entries(params)) form.set(name, value);
      form.set("api_key", key);
      form.set("signature", signCloudinaryUpload(params, secret));
      form.set("file", new Blob([photo.body]), photo.file);
      await call(fetchImpl, `the upload of ${photo.name}`, `${api}/image/upload`, { method: "POST", body: form });
    }
  }));
  const base = `https://res.cloudinary.com/${cloud}/image/upload/v1/${folder}`;
  // An account can forbid resizing by URL. Then every photo would be broken, so try one.
  if (photos[0]) await call(fetchImpl, "a resized photo", cloudinaryImageUrl(`${base}/${photos[0].name}`, { width: WIDTHS[0] }), {});
  return { base, uploaded: missing.length };
}

async function main() {
  await fs.rm(CDN_FILE, { force: true });
  const found = account(process.env);
  if (!found) return console.log(`${TAG} no Cloudinary account: the site serves its own copies`);
  try {
    const photos = await readPhotos();
    const { base, uploaded } = await upload(photos, found);
    await fs.writeFile(CDN_FILE, base);
    console.log(`${TAG} ${photos.length} photos on Cloudinary, ${uploaded} uploaded now`);
  } catch (error) {
    console.warn(`${TAG} ${error.message}: the site serves its own copies`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
