/**
 * Gameloft BSprite v5 解码器
 * 参考: SmithGoll/dia_data bsprite 格式文档 + texture.c/texture.h
 * 支持: I256 / I256RLE / I127RLE 数据格式, 1555/0565/4444/8888 像素格式
 * 输出: 每个 module 导出为 PNG
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const F = {
  MODULES: 1 << 0, MODULES_XY: 1 << 1, MODULES_IMG: 1 << 2,
  MODULES_WH_SHORT: 1 << 4, MODULES_XY_SHORT: 1 << 5, MODULES_USAGE: 1 << 6,
  IMAGE_SIZE_INT: 1 << 7, FRAMES: 1 << 8, FM_OFF_SHORT: 1 << 10,
  NFM_SHORT: 1 << 11, SKIP_FRAME_RC: 1 << 12, FRAME_COLL_RC: 1 << 13,
  FM_PALETTE: 1 << 14, FRAME_RECTS: 1 << 15, ANIMS: 1 << 16,
  NO_AF_START: 1 << 17, AF_OFF_SHORT: 1 << 18, NAF_SHORT: 1 << 19,
  FM_INDEX_SHORT: 1 << 20, AF_INDEX_SHORT: 1 << 21, EXTRA_FLAGS: 1 << 22,
  MODULE_IMAGES_FX: 1 << 23, MODULE_IMAGES: 1 << 24, PNG_CRC: 1 << 25,
  KEEP_PAL: 1 << 26, TRANSP_FIRST: 1 << 27, TRANSP_LAST: 1 << 28,
  SINGLE_IMAGE: 1 << 29, MULTIPLE_IMAGES: 1 << 30, GIF_HEADER: 1 << 31
};

// 数据格式常量 (from texture.h)
const FMT_I256 = 0x5602;
const FMT_I256RLE = 0x56F2;
const FMT_I127RLE = 0x27F1;
const FMT_I2 = 0x0200;
const FMT_I4 = 0x0400;
const FMT_I16 = 0x1600;

class Reader {
  constructor(buf, off = 0) { this.buf = buf; this.p = off; }
  u8() { return this.buf[this.p++]; }
  u16() { const v = this.buf.readUInt16LE(this.p); this.p += 2; return v; }
  u32() { const v = this.buf.readUInt32LE(this.p); this.p += 4; return v; }
  skip(n) { this.p += n; }
  get pos() { return this.p; }
  get remaining() { return this.buf.length - this.p; }
  slice(n) { const s = this.buf.slice(this.p, this.p + n); this.p += n; return s; }
}

function decodePalette(r, pixFmt, np, nc) {
  const palettes = [];
  for (let p = 0; p < np; p++) {
    const pal = [];
    for (let c = 0; c < nc; c++) {
      let a = 255, R = 0, G = 0, B = 0;
      if (pixFmt === 0x8888) {
        // A8R8G8B8
        a = r.u8(); R = r.u8(); G = r.u8(); B = r.u8();
      } else if (pixFmt === 0x5515 || pixFmt === 0x6505 || pixFmt === 0x4444) {
        const v = r.u16();
        if (pixFmt === 0x5515) {
          a = (v >> 15) & 1; a = a ? 255 : 0;
          R = (v >> 10) & 0x1F; G = (v >> 5) & 0x1F; B = v & 0x1F;
          R = (R << 3) | (R >> 2); G = (G << 3) | (G >> 2); B = (B << 3) | (B >> 2);
        } else if (pixFmt === 0x6505) {
          R = (v >> 11) & 0x1F; G = (v >> 5) & 0x3F; B = v & 0x1F;
          R = (R << 3) | (R >> 2); G = (G << 2) | (G >> 4); B = (B << 3) | (B >> 2);
        } else if (pixFmt === 0x4444) {
          a = (v >> 12) & 0xF; R = (v >> 8) & 0xF; G = (v >> 4) & 0xF; B = v & 0xF;
          a = a * 17; R = R * 17; G = G * 17; B = B * 17;
        }
      }
      pal.push({ a, r: R, g: G, b: B });
    }
    palettes.push(pal);
  }
  return palettes;
}

function decodeTexture(data, dataLen, fmt, palette, w, h) {
  const pixels = new Uint8Array(w * h * 4); // RGBA
  let pos = 0;
  const put = (idx) => {
    if (pos < w * h) {
      const c = palette[idx] || { a: 0, r: 0, g: 0, b: 0 };
      pixels[pos * 4] = c.r;
      pixels[pos * 4 + 1] = c.g;
      pixels[pos * 4 + 2] = c.b;
      pixels[pos * 4 + 3] = c.a;
      pos++;
    }
  };

  if (fmt === FMT_I256) {
    for (let i = 0; i < dataLen && pos < w * h; i++) {
      put(data[i]);
    }
  } else if (fmt === FMT_I127RLE) {
    for (let i = 0; i < dataLen && pos < w * h; i++) {
      let idx = data[i];
      if (idx <= 127) { put(idx); continue; }
      idx -= 128;
      const color = data[++i];
      while (idx-- > 0 && pos < w * h) put(color);
    }
  } else if (fmt === FMT_I256RLE) {
    for (let i = 0; i < dataLen && pos < w * h; i++) {
      let cnt = data[i];
      if (cnt <= 127) {
        const color = data[++i];
        while (cnt-- > 0 && pos < w * h) put(color);
      } else {
        cnt -= 128;
        while (cnt-- > 0 && pos < w * h) put(data[++i]);
      }
    }
  } else if (fmt === FMT_I16) {
    for (let i = 0; i < dataLen && pos < w * h; i++) {
      put((data[i] >> 4) & 0xF);
      put(data[i] & 0xF);
    }
  } else if (fmt === FMT_I4) {
    for (let i = 0; i < dataLen && pos < w * h; i++) {
      put((data[i] >> 6) & 0x3);
      put((data[i] >> 4) & 0x3);
      put((data[i] >> 2) & 0x3);
      put(data[i] & 0x3);
    }
  } else if (fmt === FMT_I2) {
    for (let i = 0; i < dataLen && pos < w * h; i++) {
      for (let b = 7; b >= 0 && pos < w * h; b--) put((data[i] >> b) & 1);
    }
  } else if (fmt === 0xa562) {
    // 未知格式，尝试当 I256 处理
    for (let i = 0; i < dataLen && pos < w * h; i++) {
      put(data[i]);
    }
  } else {
    return null; // unsupported
  }
  return pixels;
}

function makePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const typeB = Buffer.from(type, 'ascii');
    const crcB = Buffer.alloc(4);
    const crc = zlib.crc32(Buffer.concat([typeB, data]));
    crcB.writeUInt32BE(crc >>> 0, 0);
    return Buffer.concat([len, typeB, data, crcB]);
  }
  // IHDR
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  // IDAT: filter byte 0 + RGBA per row
  const rowSize = width * 4 + 1;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    raw[y * rowSize] = 0; // no filter
    rgba.copy(raw, y * rowSize + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
}

function parseBSprite(buf, name, outDir) {
  const r = new Reader(buf);
  const magic = r.u16();
  if (magic !== 0x05DF) return { ok: false, reason: 'not v5' };
  const flags = r.u32();
  const has = (f) => (flags & f) !== 0;

  // ===== Modules =====
  const modules = [];
  if (has(F.MODULES)) {
    const nm = r.u16();
    for (let i = 0; i < nm; i++) {
      const t = r.buf[r.p];
      if (t === 0xFF || t === 0xFE) {
        r.u8(); r.skip(4); // color
        const w = has(F.MODULES_WH_SHORT) ? r.u16() : r.u8();
        const h = has(F.MODULES_WH_SHORT) ? r.u16() : r.u8();
        modules.push({ w, h, type: t === 0xFF ? 'rect' : 'fillrect' });
      } else if (t === 0xFD) {
        r.u8();
        const w = has(F.MODULES_WH_SHORT) ? r.u16() : r.u8();
        const h = has(F.MODULES_WH_SHORT) ? r.u16() : r.u8();
        modules.push({ w, h, type: 'marker' });
      } else if (t === 0xFC || t === 0xFB) {
        r.u8(); r.skip(4);
        const w = has(F.MODULES_WH_SHORT) ? r.u16() : r.u8();
        const h = has(F.MODULES_WH_SHORT) ? r.u16() : r.u8();
        r.skip(4); // angles
        modules.push({ w, h, type: 'arc' });
      } else if (t === 0xFA || t === 0xF9) {
        r.u8(); r.skip(4 + 8);
        modules.push({ w: 0, h: 0, type: 'triangle' });
      } else if (t === 0x00) {
        r.u8();
        if (has(F.MODULES_IMG)) r.u8();
        if (has(F.MODULES_XY_SHORT)) r.skip(4);
        else if (has(F.MODULES_XY)) r.skip(2);
        const w = has(F.MODULES_WH_SHORT) ? r.u16() : r.u8();
        const h = has(F.MODULES_WH_SHORT) ? r.u16() : r.u8();
        modules.push({ w, h, type: 'image' });
      } else {
        return { ok: false, reason: `bad module type 0x${t.toString(16)} at #${i}` };
      }
    }
    if (has(F.MODULES_USAGE)) r.skip(nm);
  }

  // ===== Frames =====
  if (has(F.FRAMES)) {
    const tnfm = r.u16();
    const fmSize = (has(F.FM_INDEX_SHORT) ? 2 : 1) + (has(F.FM_OFF_SHORT) ? 4 : 2) + (has(F.FM_PALETTE) ? 1 : 0) + 1;
    r.skip(tnfm * fmSize);
    if (has(F.FRAME_RECTS)) {
      const tnfrc = r.u16();
      r.skip(tnfrc * (has(F.FM_OFF_SHORT) ? 8 : 4));
    }
    const nf = r.u16();
    r.skip(nf * ((has(F.NFM_SHORT) ? 2 : 1) + (has(F.NO_AF_START) ? 0 : 2) + (has(F.FRAME_RECTS) ? 1 : 0)));
    if (!has(F.SKIP_FRAME_RC)) r.skip(nf * (has(F.FM_OFF_SHORT) ? 8 : 4));
    if (has(F.FRAME_COLL_RC)) r.skip(nf * (has(F.FM_OFF_SHORT) ? 8 : 4));
  }

  // ===== Anims =====
  if (has(F.ANIMS)) {
    const tnaf = r.u16();
    r.skip(tnaf * ((has(F.AF_INDEX_SHORT) ? 2 : 1) + 1 + (has(F.AF_OFF_SHORT) ? 4 : 2) + 1));
    const na = r.u16();
    r.skip(na * ((has(F.NAF_SHORT) ? 2 : 1) + (has(F.NO_AF_START) ? 0 : 2)));
  }

  // ===== Module Images =====
  if (!has(F.MODULE_IMAGES)) {
    return { ok: false, reason: 'no module images' };
  }

  const pixFmt = r.u16();
  let ni = 1;
  if (has(F.MULTIPLE_IMAGES)) ni = r.u8();
  const palettes = [];
  for (let img = 0; img < ni; img++) {
    const np = r.u8();
    const nc = r.u8();
    palettes.push(decodePalette(r, pixFmt, np, nc));
  }
  const dataFmt = r.u16();

  // Module image data
  const exported = [];
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i];
    if (m.type !== 'image' || m.w <= 0 || m.h <= 0) {
      // Still need to read the size field to stay in sync
      if (has(F.IMAGE_SIZE_INT)) r.skip(4); else r.skip(2);
      continue;
    }
    const ms = has(F.IMAGE_SIZE_INT) ? r.u32() : r.u16();
    const data = r.slice(ms);
    // Use first palette, first image
    const pal = palettes[0] ? palettes[0][0] : null;
    if (!pal) { exported.push(null); continue; }
    const pixels = decodeTexture(data, ms, dataFmt, pal, m.w, m.h);
    if (pixels) {
      const png = makePNG(m.w, m.h, Buffer.from(pixels));
      const fn = `${name}_m${i}_${m.w}x${m.h}.png`;
      fs.writeFileSync(path.join(outDir, fn), png);
      exported.push(fn);
    } else {
      exported.push(null);
    }
    if (has(F.MODULE_IMAGES_FX)) {
      // Skip flipped version
      if (has(F.IMAGE_SIZE_INT)) r.skip(4 + r.u32()); else r.skip(2 + r.u16());
    }
  }

  return { ok: true, modules: modules.length, exported: exported.filter(Boolean).length, pixFmt: '0x' + pixFmt.toString(16), dataFmt: '0x' + dataFmt.toString(16) };
}

// Main
const inDir = path.join(__dirname, '..', 'unpacked');
const outDir = path.join(__dirname, '..', 'sprite_pngs');
fs.mkdirSync(outDir, { recursive: true });

const files = fs.readdirSync(inDir).filter(f => f.endsWith('.bin'));
let ok = 0, fail = 0, totalPngs = 0;
const failList = [];

for (const f of files) {
  const raw = fs.readFileSync(path.join(inDir, f));
  if (raw.length < 8 || raw.readUInt16LE(1) !== 0x05DF) continue;
  const base = f.replace('.bin', '');
  const subDir = path.join(outDir, base);
  fs.mkdirSync(subDir, { recursive: true });
  try {
    const result = parseBSprite(raw.slice(1), base, subDir);
    if (result.ok) {
      ok++;
      totalPngs += result.exported;
      if (result.exported > 0) {
        console.log(`OK  ${f}  modules=${result.modules}  pngs=${result.exported}  pix=${result.pixFmt} data=${result.dataFmt}`);
      }
    } else {
      fail++;
      failList.push(`${f}: ${result.reason}`);
    }
  } catch (e) {
    fail++;
    failList.push(`${f}: ${e.message}`);
  }
}

console.log(`\n=== Summary ===`);
console.log(`Parsed OK: ${ok}, Failed: ${fail}, Total PNGs: ${totalPngs}`);
if (failList.length > 0) {
  console.log(`\nFailures:`);
  failList.slice(0, 20).forEach(f => console.log(`  ${f}`));
}
