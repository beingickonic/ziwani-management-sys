import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const srcArgIdx = process.argv.indexOf('--src');
const srcDir = srcArgIdx !== -1 && process.argv[srcArgIdx + 1]
  ? path.resolve(process.argv[srcArgIdx + 1])
  : path.resolve('scratch/brand-originals');
const outDir = path.resolve('client/public/brand');

const TARGETS = [
  { name: 'hero-pasture-houses', widths: [640, 1024, 1600] },
  { name: 'records-layer-house', widths: [640, 1024, 1600] },
  { name: 'sales-packing-broilers', widths: [640, 1024] },
];

fs.mkdirSync(outDir, { recursive: true });

for (const target of TARGETS) {
  const base = target.name;
  const inputPath = path.join(srcDir, `${base}.jpg`);
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Missing source image: ${inputPath}`);
  }
  const origBytes = fs.statSync(inputPath).size;
  const origMeta = await sharp(inputPath).metadata();
  console.log(`\nProcessing ${base} (original ${origMeta.width}x${origMeta.height}, ${origBytes} bytes):`);

  for (const w of target.widths) {
    const webpPath = path.join(outDir, `${base}-${w}.webp`);
    let q = 78;
    await sharp(inputPath)
      .resize({ width: w, withoutEnlargement: true })
      .webp({ quality: q, effort: 6 })
      .toFile(webpPath);
    let size = fs.statSync(webpPath).size;
    const maxBytes = base === 'hero-pasture-houses' && w === 1024 ? 180_000 : 250_000;
    while (size > maxBytes && q > 30) {
      q -= 6;
      await sharp(inputPath)
        .resize({ width: w, withoutEnlargement: true })
        .webp({ quality: q, effort: 6 })
        .toFile(webpPath);
      size = fs.statSync(webpPath).size;
    }
    const meta = await sharp(webpPath).metadata();
    console.log(`  ${path.basename(webpPath)}: ${meta.width}x${meta.height}, ${size} bytes (q=${q})`);
  }

  const jpgPath = path.join(outDir, `${base}-1024.jpg`);
  let jq = 78;
  await sharp(inputPath)
    .resize({ width: 1024, withoutEnlargement: true })
    .jpeg({ quality: jq, mozjpeg: true })
    .toFile(jpgPath);
  let jSize = fs.statSync(jpgPath).size;
  const maxJpg = base === 'hero-pasture-houses' ? 180_000 : 250_000;
  while (jSize > maxJpg && jq > 30) {
    jq -= 6;
    await sharp(inputPath)
      .resize({ width: 1024, withoutEnlargement: true })
      .jpeg({ quality: jq, mozjpeg: true })
      .toFile(jpgPath);
    jSize = fs.statSync(jpgPath).size;
  }
  const jMeta = await sharp(jpgPath).metadata();
  console.log(`  ${path.basename(jpgPath)}: ${jMeta.width}x${jMeta.height}, ${jSize} bytes (q=${jq})`);
}
