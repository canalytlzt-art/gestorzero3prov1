#!/usr/bin/env node
/**
 * Reduz um PNG oficial (RGBA 8 bits) para vários tamanhos quadrados, por média de área com
 * alfa pré-multiplicado. Não recolore: as cores do original (#04BEDF / #8455EA) são preservadas.
 * Uso: node scripts/design/resize-icon.mjs <entrada.png> <prefixoSaida> <tam1> [tam2 ...]
 *   ex.: node scripts/design/resize-icon.mjs avatar_icone_azul-roxo.png public/favicon- 16 32 48 180 192 512
 */
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";

const [input, prefix, ...sizeArgs] = process.argv.slice(2);
if (!input || !prefix || !sizeArgs.length) {
  console.error("Uso: node resize-icon.mjs <entrada.png> <prefixoSaida> <tam1> [tam2 ...]");
  process.exit(1);
}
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
// Recorta a margem transparente e centraliza num quadrado.
let minX = width, minY = height, maxX = -1, maxY = -1;
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  if (px[y * stride + x * 4 + 3] === 0) continue;
  if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
}
const side = Math.max(maxX - minX + 1, maxY - minY + 1);
const ox = minX - Math.floor((side - (maxX - minX + 1)) / 2);
const oy = minY - Math.floor((side - (maxY - minY + 1)) / 2);
const sample = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? -1 : y * stride + x * 4);

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0;
});
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

for (const s of sizeArgs.map(Number)) {
  const out = Buffer.alloc(s * (s * 4 + 1));
  const scale = side / s;
  for (let ty = 0; ty < s; ty++) {
    out[ty * (s * 4 + 1)] = 0;
    for (let tx = 0; tx < s; tx++) {
      const x0 = ox + tx * scale, x1 = x0 + scale, y0 = oy + ty * scale, y1 = y0 + scale;
      let r = 0, g = 0, b = 0, a = 0, area = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const w = (Math.min(x + 1, x1) - Math.max(x, x0)) * wy;
          area += w;
          const i = sample(x, y); if (i < 0) continue;
          const al = px[i + 3] / 255 * w;
          r += px[i] * al; g += px[i + 1] * al; b += px[i + 2] * al; a += al;
        }
      }
      const o = ty * (s * 4 + 1) + 1 + tx * 4;
      if (a > 0) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); }
      out[o + 3] = Math.round(255 * a / area);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(s, 0); ihdr.writeUInt32BE(s, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(out, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
  writeFileSync(`${prefix}${s}.png`, png);
  console.log(`${prefix}${s}.png`, png.length, "bytes");
}
