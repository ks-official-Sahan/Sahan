// Runs before every build: makes the resized copies lib/image-loader.mjs points at.
// Throws on any failure, so a missing size fails the build instead of a broken photo live.
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { DIRS, EXT, WIDTHS } from "../lib/image-loader.mjs";

let made = 0;
for (const dir of DIRS) {
  const out = path.join("public/w", dir);
  await fs.mkdir(out, { recursive: true });
  for (const f of await fs.readdir(path.join("public", dir))) {
    if (!EXT.test(f)) continue;
    const src = path.join("public", dir, f);
    const age = (await fs.stat(src)).mtimeMs;
    const img = sharp(src); // decoded once, cloned per width
    await Promise.all(WIDTHS.map(async (w) => {
      const dest = path.join(out, `${f.replace(EXT, "")}-${w}.webp`);
      const done = await fs.stat(dest).then((s) => s.mtimeMs >= age, () => false);
      if (done) return;
      // Big copies fill a screen at most once: a lower quality there saves the most bytes for the least loss.
      await img.clone().resize({ width: w, withoutEnlargement: true }).webp({ quality: w >= 1280 ? 62 : 72 }).toFile(dest);
      made++;
    }));
  }
}

// A 16 px copy of each photo, small enough to sit in the page and show blurred while the
// photo loads. Committed. shortcut: a file replaced under the same name keeps its old preview,
// delete its line here to remake it.
const PREVIEWS = "lib/works/previews.json";
const known = JSON.parse(await fs.readFile(PREVIEWS, "utf8").catch(() => "{}"));
const previews = {};
for (const dir of DIRS) for (const f of (await fs.readdir(path.join("public", dir))).filter((name) => EXT.test(name)).sort()) {
  const key = `/${dir}/${f}`;
  previews[key] = known[key] ?? `data:image/webp;base64,${(await sharp(path.join("public", dir, f)).resize(16).webp({ quality: 40 }).toBuffer()).toString("base64")}`;
}
if (JSON.stringify(previews) !== JSON.stringify(known)) await fs.writeFile(PREVIEWS, `${JSON.stringify(previews, null, 2)}\n`);

console.log(`resize-photos: ${made} made`);
