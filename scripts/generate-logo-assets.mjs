import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const SRC_PATH = path.resolve('docs/brand-source/ziwani_management_logo_2496.webp');
const OUT_DIR = path.resolve('client/public/brand');
const PREVIEW_PATH = path.resolve('scratch/logo-preview.png');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(path.dirname(PREVIEW_PATH), { recursive: true });

const { data: srcRaw, info: srcInfo } = await sharp(SRC_PATH)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

const W = srcInfo.width;
const H = srcInfo.height;
const rgba = Buffer.from(srcRaw);

const cornerCoords = [
  [0, 0],
  [W - 1, 0],
  [0, H - 1],
  [W - 1, H - 1],
];
const cornerSamples = cornerCoords.map(([x, y]) => {
  const idx = (y * W + x) * 4;
  return [rgba[idx], rgba[idx + 1], rgba[idx + 2]];
});
const bgR = Math.round(cornerSamples.reduce((s, c) => s + c[0], 0) / 4);
const bgG = Math.round(cornerSamples.reduce((s, c) => s + c[1], 0) / 4);
const bgB = Math.round(cornerSamples.reduce((s, c) => s + c[2], 0) / 4);
console.log(
  `SOURCE_CORNERS: TL=${JSON.stringify(cornerSamples[0])}, TR=${JSON.stringify(cornerSamples[1])}, BL=${JSON.stringify(cornerSamples[2])}, BR=${JSON.stringify(cornerSamples[3])} -> ref=(${bgR},${bgG},${bgB})`,
);

// Colour-to-alpha against sampled background (bgR, bgG, bgB) with 4% floor and colour recovery
const FLOOR_D = Math.round(0.04 * 255); // ~10
const SOLID_D = 120;

for (let i = 0; i < rgba.length; i += 4) {
  const r = rgba[i];
  const g = rgba[i + 1];
  const b = rgba[i + 2];
  const d = Math.max(Math.abs(bgR - r), Math.abs(bgG - g), Math.abs(bgB - b));

  if (d <= FLOOR_D) {
    rgba[i] = 0;
    rgba[i + 1] = 0;
    rgba[i + 2] = 0;
    rgba[i + 3] = 0;
    continue;
  }

  const aFloat = d >= SOLID_D ? 1 : (d - FLOOR_D) / (SOLID_D - FLOOR_D);
  const alpha = Math.min(255, Math.max(0, Math.round(aFloat * 255)));

  if (aFloat < 1) {
    const inv = Math.max(aFloat, 0.08);
    rgba[i] = Math.max(0, Math.min(255, Math.round(bgR - (bgR - r) / inv)));
    rgba[i + 1] = Math.max(0, Math.min(255, Math.round(bgG - (bgG - g) / inv)));
    rgba[i + 2] = Math.max(0, Math.min(255, Math.round(bgB - (bgB - b) / inv)));
  }
  rgba[i + 3] = alpha;
}

// Find tight bounding box of non-transparent artwork
let minX = W;
let minY = H;
let maxX = -1;
let maxY = -1;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const a = rgba[(y * W + x) * 4 + 3];
    if (a > 0) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}

const PAD = 8;
const cropLeft = Math.max(0, minX - PAD);
const cropTop = Math.max(0, minY - PAD);
const cropWidth = Math.min(W - cropLeft, maxX - minX + 1 + PAD * 2);
const cropHeight = Math.min(H - cropTop, maxY - minY + 1 + PAD * 2);

const croppedColorBuf = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
  .extract({ left: cropLeft, top: cropTop, width: cropWidth, height: cropHeight })
  .png()
  .toBuffer();

// Build white variant with identical alpha
const { data: cRaw, info: cInfo } = await sharp(croppedColorBuf)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

const whiteRaw = Buffer.from(cRaw);
for (let i = 0; i < whiteRaw.length; i += 4) {
  const a = whiteRaw[i + 3];
  whiteRaw[i] = a > 0 ? 255 : 0;
  whiteRaw[i + 1] = a > 0 ? 255 : 0;
  whiteRaw[i + 2] = a > 0 ? 255 : 0;
}
const croppedWhiteBuf = await sharp(whiteRaw, {
  raw: { width: cInfo.width, height: cInfo.height, channels: 4 },
})
  .png()
  .toBuffer();

// Find first fully transparent vertical gap inside the cropped artwork (after mark starts)
let seenMark = false;
let gapX = -1;
for (let x = 0; x < cInfo.width; x++) {
  let colHasInk = false;
  for (let y = 0; y < cInfo.height; y++) {
    if (cRaw[(y * cInfo.width + x) * 4 + 3] > 0) {
      colHasInk = true;
      break;
    }
  }
  if (colHasInk) {
    seenMark = true;
  } else if (seenMark) {
    gapX = x;
    break;
  }
}
if (gapX <= 0) {
  throw new Error('Could not locate vertical transparent gap between mark and wordmark.');
}

// Trim mark bounding box + 8px padding
let mMinX = gapX;
let mMinY = cInfo.height;
let mMaxX = -1;
let mMaxY = -1;
for (let y = 0; y < cInfo.height; y++) {
  for (let x = 0; x < gapX; x++) {
    if (cRaw[(y * cInfo.width + x) * 4 + 3] > 0) {
      if (x < mMinX) mMinX = x;
      if (x > mMaxX) mMaxX = x;
      if (y < mMinY) mMinY = y;
      if (y > mMaxY) mMaxY = y;
    }
  }
}

const mLeft = Math.max(0, mMinX - PAD);
const mTop = Math.max(0, mMinY - PAD);
const mW = Math.min(gapX - mLeft, mMaxX - mMinX + 1 + PAD * 2);
const mH = Math.min(cInfo.height - mTop, mMaxY - mMinY + 1 + PAD * 2);

const markColorBuf = await sharp(croppedColorBuf)
  .extract({ left: mLeft, top: mTop, width: mW, height: mH })
  .png()
  .toBuffer();

const markWhiteBuf = await sharp(croppedWhiteBuf)
  .extract({ left: mLeft, top: mTop, width: mW, height: mH })
  .png()
  .toBuffer();

const createdFiles = [];

async function writeVariant(buf, name, heightPx) {
  const pngPath = path.join(OUT_DIR, `${name}-${heightPx}.png`);
  const webpPath = path.join(OUT_DIR, `${name}-${heightPx}.webp`);
  await sharp(buf).resize({ height: heightPx }).png({ compressionLevel: 9, palette: true, quality: 90 }).toFile(pngPath);
  await sharp(buf).resize({ height: heightPx }).webp({ quality: 88, alphaQuality: 95 }).toFile(webpPath);
  const pMeta = await sharp(pngPath).metadata();
  const pSize = fs.statSync(pngPath).size;
  const wSize = fs.statSync(webpPath).size;
  createdFiles.push(
    { file: path.basename(pngPath), width: pMeta.width, height: pMeta.height, bytes: pSize },
    { file: path.basename(webpPath), width: pMeta.width, height: pMeta.height, bytes: wSize },
  );
  if (pSize >= 40960 || wSize >= 40960) {
    throw new Error(`${name}-${heightPx} exceeded 40 KB limit (${pSize} / ${wSize} bytes)`);
  }
}

for (const h of [80, 120, 160]) {
  await writeVariant(croppedColorBuf, 'logo-color', h);
  await writeVariant(croppedWhiteBuf, 'logo-white', h);
}

for (const h of [64, 128]) {
  await writeVariant(markColorBuf, 'mark-color', h);
  await writeVariant(markWhiteBuf, 'mark-white', h);
}

async function writeSquareIcon(buf, filename, sizePx) {
  const outPath = path.join(OUT_DIR, filename);
  const inner = Math.round(sizePx * 0.82);
  const resized = await sharp(buf).resize({ width: inner, height: inner, fit: 'inside' }).png().toBuffer();
  await sharp({
    create: { width: sizePx, height: sizePx, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: resized, gravity: 'center' }])
    .png({ compressionLevel: 9, palette: true, quality: 90 })
    .toFile(outPath);
  const bytes = fs.statSync(outPath).size;
  createdFiles.push({ file: filename, width: sizePx, height: sizePx, bytes });
  if (bytes >= 40960) {
    throw new Error(`${filename} exceeded 40 KB limit (${bytes} bytes)`);
  }
}

await writeSquareIcon(markColorBuf, 'favicon-32.png', 32);
await writeSquareIcon(markColorBuf, 'apple-touch-icon.png', 180);
await writeSquareIcon(markColorBuf, 'icon.png', 512);

// Verify all 4 corner pixels of logo-color-{80,120,160} (.png and .webp) have alpha === 0
for (const h of [80, 120, 160]) {
  for (const ext of ['png', 'webp']) {
    const p = path.join(OUT_DIR, `logo-color-${h}.${ext}`);
    const { data, info } = await sharp(p).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const tl = data[3];
    const tr = data[(info.width - 1) * 4 + 3];
    const bl = data[((info.height - 1) * info.width) * 4 + 3];
    const br = data[((info.height - 1) * info.width + (info.width - 1)) * 4 + 3];
    console.log(`CORNER_ALPHA logo-color-${h}.${ext} (${info.width}x${info.height}): TL=${tl}, TR=${tr}, BL=${bl}, BR=${br}`);
    if (tl !== 0 || tr !== 0 || bl !== 0 || br !== 0) {
      throw new Error(`Non-zero corner alpha in logo-color-${h}.${ext}`);
    }
  }
}

// Build scratch/logo-preview.png
const lc120 = await sharp(path.join(OUT_DIR, 'logo-color-120.png')).toBuffer();
const lw120 = await sharp(path.join(OUT_DIR, 'logo-white-120.png')).toBuffer();
const mw64 = await sharp(path.join(OUT_DIR, 'mark-white-64.png')).toBuffer();

const stripW = 900;
const stripH = 180;
const onWhite = await sharp({
  create: { width: stripW, height: stripH, channels: 4, background: '#FFFFFF' },
})
  .composite([{ input: lc120, gravity: 'center' }])
  .png()
  .toBuffer();

const onPaper = await sharp({
  create: { width: stripW, height: stripH, channels: 4, background: '#F6F4EE' },
})
  .composite([{ input: lc120, gravity: 'center' }])
  .png()
  .toBuffer();

const onPine = await sharp({
  create: { width: stripW, height: stripH, channels: 4, background: '#1F4D3A' },
})
  .composite([
    { input: lw120, left: 60, top: 30 },
    { input: mw64, left: 780, top: 58 },
  ])
  .png()
  .toBuffer();

await sharp({
  create: { width: stripW, height: stripH * 3, channels: 4, background: '#FFFFFF' },
})
  .composite([
    { input: onWhite, left: 0, top: 0 },
    { input: onPaper, left: 0, top: stripH },
    { input: onPine, left: 0, top: stripH * 2 },
  ])
  .png()
  .toFile(PREVIEW_PATH);

console.log('CREATED_FILES:');
for (const f of createdFiles) {
  console.log(`  ${f.file} | ${f.width}x${f.height} | ${f.bytes} bytes`);
}
