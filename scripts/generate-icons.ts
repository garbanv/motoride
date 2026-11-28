/**
 * Renders PWA icons from the brand mark. Re-run after changing the logo:
 *   npx tsx scripts/generate-icons.ts
 */
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const AMBER = "#f4a12a";
const INK = "#1b1408";

// Same geometry as <LogoMark/>, on a 32-unit grid.
const mark = (bg: boolean) => `
  ${bg ? `<rect width="32" height="32" rx="8" fill="${AMBER}"/>` : ""}
  <path d="M6 25.5c6 0 4.5-7.5 10-7.5s4.5-7.5 10-7.5" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
  <circle cx="16" cy="18" r="2.6" fill="${AMBER}" stroke="${INK}" stroke-width="1.8"/>
  <circle cx="26" cy="10.5" r="4" fill="${INK}"/>
  <circle cx="26" cy="10.5" r="1.5" fill="${AMBER}"/>`;

const regular = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${mark(true)}</svg>`;
// Maskable: full-bleed background, artwork inside the 80% safe zone.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" fill="${AMBER}"/>
  <g transform="translate(5.6 5.6) scale(0.65)">${mark(false)}</g></svg>`;

async function main() {
  await mkdir("public/icons", { recursive: true });
  const jobs: [string, string, number][] = [
    ["public/icons/icon-192.png", regular, 192],
    ["public/icons/icon-512.png", regular, 512],
    ["public/icons/maskable-512.png", maskable, 512],
    ["public/icons/apple-touch-icon.png", maskable, 180],
    ["src/app/icon.png", regular, 64],
  ];
  for (const [out, svg, size] of jobs) {
    await writeFile(out, await sharp(Buffer.from(svg), { density: 1200 }).resize(size, size).png().toBuffer());
    console.log("wrote", out);
  }
  await writeFile("public/icons/icon.svg", regular);
}

main();
