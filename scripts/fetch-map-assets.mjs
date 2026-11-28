// Downloads the self-hosted map fonts and icon sprites (Protomaps basemaps-assets, pinned commit)
// into public/map-assets. Fonts: SIL OFL; sprites: MIT (tangrams/icons). Idempotent.
//   node scripts/fetch-map-assets.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const COMMIT = "028c18f713baecad011301ff7a69acc39bcc2ae7";
const OUT = "public/map-assets";
const FONTS = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"];
const SPRITES = ["dark", "dark@2x", "light", "light@2x"];

if (existsSync(path.join(OUT, ".commit")) && !process.argv.includes("--force")) {
  console.log("map-assets: present");
  process.exit(0);
}

const tmp = mkdtempSync(path.join(tmpdir(), "map-assets-"));
try {
  const tgz = path.join(tmp, "assets.tgz");
  const res = await fetch(`https://codeload.github.com/protomaps/basemaps-assets/tar.gz/${COMMIT}`);
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  writeFileSync(tgz, Buffer.from(await res.arrayBuffer()));
  const root = `basemaps-assets-${COMMIT}`;
  const members = [
    ...FONTS.map((f) => `${root}/fonts/${f}`),
    `${root}/fonts/OFL.txt`,
    ...SPRITES.flatMap((s) => [`${root}/sprites/v4/${s}.json`, `${root}/sprites/v4/${s}.png`]),
  ];
  execFileSync("tar", ["-xzf", tgz, "-C", tmp, ...members]);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(path.join(OUT, "fonts"), { recursive: true });
  mkdirSync(path.join(OUT, "sprites"), { recursive: true });
  for (const f of [...FONTS, "OFL.txt"]) execFileSync("cp", ["-R", path.join(tmp, root, "fonts", f), path.join(OUT, "fonts", f)]);
  for (const s of SPRITES) for (const ext of ["json", "png"]) execFileSync("cp", [path.join(tmp, root, "sprites/v4", `${s}.${ext}`), path.join(OUT, "sprites")]);
  writeFileSync(path.join(OUT, ".commit"), COMMIT + "\n");
  console.log("map-assets: fetched", COMMIT.slice(0, 7));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
