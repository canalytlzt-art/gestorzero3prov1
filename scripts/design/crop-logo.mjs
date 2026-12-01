#!/usr/bin/env node
/**
 * Recorta APENAS a margem transparente de um PNG oficial (RGBA 8 bits).
 * Não reamostra, não recolore e não deforma: os pixels da logo são copiados 1:1.
 * Uso: node scripts/design/crop-logo.mjs <entrada.png> <saida.png> [margemPx]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";

const [input, output, marginArg] = process.argv.slice(2);
if (!input || !output) {
  console.error("Uso: node crop-logo.mjs <entrada.png> <saida.png> [margemPx]");
  process.exit(1);
}
const margin = Number(marginArg ?? 8);
const buf = readFileSync(input);
let offset = 8;
let width = 0, height = 0, bitDepth = 0, colorType = 0;
const idat = [];
while (offset < buf.length) {
  const len = buf.readUInt32BE(offset);
  const type = buf.toString("ascii", offset + 4, offset + 8);
  const data = buf.subarray(offset + 8, offset + 8 + len);
  if (type === "IHDR") {
    width = data.readUInt32BE(0);
    height = data.readUInt32BE(4);
    bitDepth = data[8];
    colorType = data[9];
  }
  if (type === "IDAT") idat.push(data);
  offset += 12 + len;
}
if (bitDepth !== 8 || colorType !== 6) throw new Error("Esperado PNG RGBA 8 bits.");
const bpp = 4;
const stride = width * bpp;
const raw = inflateSync(Buffer.concat(idat));
const px = Buffer.alloc(height * stride);
for (let y = 0; y < height; y++) {
  const filter = raw[y * (stride + 1)];
  const src = y * (stride + 1) + 1;
  const dst = y * stride;
  for (let x = 0; x < stride; x++) {
    const a = x >= bpp ? px[dst + x - bpp] : 0;
    const b = y ? px[dst - stride + x] : 0;
    const c = y && x >= bpp ? px[dst - stride + x - bpp] : 0;
    let v = raw[src + x];
    if (filter === 1) v += a;
    else if (filter === 2) v += b;
    else if (filter === 3) v += (a + b) >> 1;
    else if (filter === 4) {
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
    px[dst + x] = v & 255;
  }
}
let minX = width, minY = height, maxX = -1, maxY = -1;
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  if (px[y * stride + x * 4 + 3] === 0) continue;
  if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
}
minX = Math.max(0, minX - margin); minY = Math.max(0, minY - margin);
maxX = Math.min(width - 1, maxX + margin); maxY = Math.min(height - 1, maxY + margin);
const w = maxX - minX + 1, h = maxY - minY + 1;
const outRaw = Buffer.alloc(h * (w * 4 + 1));
for (let y = 0; y < h; y++) {
  outRaw[y * (w * 4 + 1)] = 0;
  px.copy(outRaw, y * (w * 4 + 1) + 1, (y + minY) * stride + minX * 4, (y + minY) * stride + (maxX + 1) * 4);
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => {
  let c = 0xffffffff;
  for (const byte of b) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(outRaw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
writeFileSync(output, png);
console.log(`${output}: ${w}x${h} (recorte de ${width}x${height}; origem x=${minX}, y=${minY}; proporção ${(w / h).toFixed(3)})`);
