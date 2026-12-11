import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const iconsDir = path.resolve(__dirname, '../src-tauri/icons');
const publicDir = path.resolve(__dirname, '../public');
fs.mkdirSync(iconsDir, { recursive: true });
fs.mkdirSync(publicDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Signed distance to a rounded square in normalized [-1, 1] space
function sdRoundedBox(x, y, halfSize, radius) {
  const qx = Math.abs(x) - (halfSize - radius);
  const qy = Math.abs(y) - (halfSize - radius);
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - radius;
}

// Evaluate pixel color at normalized coordinates u, v in [0, 1]
function sampleLiyuIcon(u, v) {
  const cx = (u - 0.5) * 2;
  const cy = (v - 0.5) * 2;

  const boxDist = sdRoundedBox(cx, cy, 0.94, 0.42);
  if (boxDist > 0.015) {
    return [0, 0, 0, 0];
  }
  const bgAlpha = 1 - smoothstep(-0.015, 0.015, boxDist);

  // Soft sea-salt sky blue gradient (#58A6FF -> #2C73F2)
  const g = Math.max(0, Math.min(1, u * 0.45 + v * 0.65));
  const bgR = 88 + (44 - 88) * g;
  const bgG = 166 + (115 - 166) * g;
  const bgB = 255 + (242 - 255) * g;

  // Subtle top highlight glow
  const topGlow = Math.max(0, 1 - Math.hypot(u - 0.35, v - 0.22) * 1.6) * 0.14;
  let r = Math.min(255, bgR + topGlow * 255);
  let gr = Math.min(255, bgG + topGlow * 255);
  let b = Math.min(255, bgB + topGlow * 255);

  // Pear-shaped chat bubble in crisp white
  // Lower plump belly + narrower upper neck
  const px = u - 0.50;
  const py = v - 0.56;
  const belly = Math.hypot(px / 0.255, (py - 0.035) / 0.215) - 1.0;
  const neck = Math.hypot(px / 0.165, (py + 0.145) / 0.145) - 1.0;
  // Blend neck and belly smoothly via polynomial smooth-min
  const k = 0.24;
  const h = Math.max(k - Math.abs(belly - neck), 0) / k;
  const pearBody = Math.min(belly, neck) - h * h * k * 0.25;

  // Small chat bubble tail at bottom-left
  const tx = u - 0.305;
  const ty = v - 0.725;
  const tailDist = Math.hypot((tx + ty * 0.4) / 0.075, (ty - tx * 0.3) / 0.055) - 1.0;

  const bubbleDist = Math.min(pearBody, tailDist);

  // Cute tilted leaf above pear stem (mint-cream #D8F5FF)
  const lx = (u - 0.565) * 0.82 + (v - 0.235) * 0.57;
  const ly = -(u - 0.565) * 0.57 + (v - 0.235) * 0.82;
  const leafDist = Math.hypot(lx / 0.095, ly / 0.048) - 1.0;

  // Tiny stem
  const stemDist =
    Math.max(Math.abs(u - 0.50 + (v - 0.25) * 0.2) - 0.017, Math.abs(v - 0.255) - 0.042);

  // Subtle shadow under white pear
  const shadowMask = 1 - smoothstep(-0.02, 0.08, pearBody + 0.03);
  if (shadowMask > 0) {
    r *= 1 - shadowMask * 0.12;
    gr *= 1 - shadowMask * 0.12;
    b *= 1 - shadowMask * 0.06;
  }

  const leafMask = 1 - smoothstep(-0.04, 0.04, leafDist);
  if (leafMask > 0) {
    r = r * (1 - leafMask) + 216 * leafMask;
    gr = gr * (1 - leafMask) + 247 * leafMask;
    b = b * (1 - leafMask) + 255 * leafMask;
  }

  const stemMask = 1 - smoothstep(-0.006, 0.006, stemDist);
  if (stemMask > 0) {
    r = r * (1 - stemMask) + 232 * stemMask;
    gr = gr * (1 - stemMask) + 244 * stemMask;
    b = b * (1 - stemMask) + 255 * stemMask;
  }

  const bubbleMask = 1 - smoothstep(-0.035, 0.035, bubbleDist);
  if (bubbleMask > 0) {
    r = r * (1 - bubbleMask) + 255 * bubbleMask;
    gr = gr * (1 - bubbleMask) + 255 * bubbleMask;
    b = b * (1 - bubbleMask) + 255 * bubbleMask;
  }

  // Two tiny sea-salt blue message dots inside the pear bubble
  const dot1 = Math.hypot((u - 0.445) / 0.028, (v - 0.575) / 0.028) - 1.0;
  const dot2 = Math.hypot((u - 0.555) / 0.028, (v - 0.575) / 0.028) - 1.0;
  const dotMask = Math.max(
    1 - smoothstep(-0.18, 0.18, dot1),
    1 - smoothstep(-0.18, 0.18, dot2),
  );
  if (dotMask > 0) {
    r = r * (1 - dotMask) + 59 * dotMask;
    gr = gr * (1 - dotMask) + 130 * dotMask;
    b = b * (1 - dotMask) + 246 * dotMask;
  }

  return [r, gr, b, bgAlpha * 255];
}

function createLiyuIconPng(size) {
  const rowStride = 1 + size * 4;
  const raw = Buffer.alloc(rowStride * size);
  const samples = 4; // 4x4 supersampling AA

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0;
    for (let x = 0; x < size; x += 1) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const u = (x + (sx + 0.5) / samples) / size;
          const v = (y + (sy + 0.5) / samples) / size;
          const [sr, sg, sb, sa] = sampleLiyuIcon(u, v);
          accR += sr * (sa / 255);
          accG += sg * (sa / 255);
          accB += sb * (sa / 255);
          accA += sa;
        }
      }
      const n = samples * samples;
      const avgA = accA / n;
      const idx = rowStart + 1 + x * 4;
      if (avgA > 0.5) {
        const premul = avgA / 255;
        raw[idx] = Math.min(255, Math.round(accR / n / premul));
        raw[idx + 1] = Math.min(255, Math.round(accG / n / premul));
        raw[idx + 2] = Math.min(255, Math.round(accB / n / premul));
        raw[idx + 3] = Math.min(255, Math.round(avgA));
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createIcoFromPng(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);

  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(6 + 16, 12);

  return Buffer.concat([header, entry, pngBuf]);
}

const png32 = createLiyuIconPng(32);
const png64 = createLiyuIconPng(64);
const png128 = createLiyuIconPng(128);
const png256 = createLiyuIconPng(256);

fs.writeFileSync(path.join(iconsDir, '32x32.png'), png32);
fs.writeFileSync(path.join(iconsDir, '128x128.png'), png128);
fs.writeFileSync(path.join(iconsDir, '128x128@2x.png'), png256);
fs.writeFileSync(path.join(iconsDir, 'icon.png'), png256);
fs.writeFileSync(path.join(iconsDir, 'icon.ico'), createIcoFromPng(png256, 256));
fs.writeFileSync(path.join(publicDir, 'favicon.png'), png64);

console.log('Generated Liyu pear-bubble icons in', iconsDir, 'and', publicDir);
