// 探测 unpacked 中所有 bsprite(v5, 0x05DF) 的 flags / 模块 / 帧 / 图像段格式常量
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'unpacked');

const F = {
  BS_MODULES: 1 << 0, BS_MODULES_XY: 1 << 1, BS_MODULES_IMG: 1 << 2,
  BS_MODULE_IMAGES_TC_BMP: 1 << 3, BS_MODULES_WH_SHORT: 1 << 4, BS_MODULES_XY_SHORT: 1 << 5,
  BS_MODULES_USAGE: 1 << 6, BS_IMAGE_SIZE_INT: 1 << 7, BS_FRAMES: 1 << 8,
  BS_FM_OFF_SHORT: 1 << 10, BS_NFM_SHORT: 1 << 11, BS_SKIP_FRAME_RC: 1 << 12,
  BS_FRAME_COLL_RC: 1 << 13, BS_FM_PALETTE: 1 << 14, BS_FRAME_RECTS: 1 << 15,
  BS_ANIMS: 1 << 16, BS_NO_AF_START: 1 << 17, BS_AF_OFF_SHORT: 1 << 18,
  BS_NAF_SHORT: 1 << 19, BS_FM_INDEX_SHORT: 1 << 20, BS_AF_INDEX_SHORT: 1 << 21,
  BS_EXTRA_FLAGS: 1 << 22, BS_MODULE_IMAGES_FX: 1 << 23, BS_MODULE_IMAGES: 1 << 24,
  BS_PNG_CRC: 1 << 25, BS_KEEP_PAL: 1 << 26, BS_TRANSP_FIRST: 1 << 27,
  BS_TRANSP_LAST: 1 << 28, BS_SINGLE_IMAGE: 1 << 29, BS_MULTIPLE_IMAGES: 1 << 30
};

function probe(buf, name) {
  let p = 0;
  const u8 = () => buf[p++];
  const u16 = () => { const v = buf.readUInt16LE(p); p += 2; return v; };
  const u32 = () => { const v = buf.readUInt32LE(p); p += 2, p += 2; return v; };
  if (u16() !== 0x05DF) return null;
  const flags = buf.readUInt32LE(p); p += 4;
  const has = (f) => (flags & f) !== 0;
  const info = { name, flags: '0x' + flags.toString(16), nm: 0, nf: 0, na: 0, pixfmt: '-', datafmt: '-', np: 0, nc: 0, sizesOk: true };

  if (has(F.BS_MODULES)) {
    const nm = u16(); info.nm = nm;
    for (let i = 0; i < nm; i++) {
      const t = buf[p];
      if (t === 0xFF || t === 0xFE) { p += 1 + 4 + (has(F.BS_MODULES_WH_SHORT) ? 4 : 2); }
      else if (t === 0xFD) { p += 1 + (has(F.BS_MODULES_WH_SHORT) ? 4 : 2); }
      else if (t === 0xFC || t === 0xFB) { p += 1 + 4 + (has(F.BS_MODULES_WH_SHORT) ? 4 : 2) + 4; }
      else if (t === 0xFA || t === 0xF9) { p += 1 + 4 + 8; }
      else if (t === 0x00) {
        p += 1;
        if (has(F.BS_MODULES_IMG)) p += 1;
        if (has(F.BS_MODULES_XY_SHORT)) p += 4; else if (has(F.BS_MODULES_XY)) p += 2;
        p += has(F.BS_MODULES_WH_SHORT) ? 4 : 2;
      } else { info.badModule = i + ':0x' + t.toString(16); return info; }
    }
    if (has(F.BS_MODULES_USAGE)) p += nm;
  }
  if (has(F.BS_FRAMES)) {
    const tnfm = u16();
    let fmSize = (has(F.BS_FM_INDEX_SHORT) ? 2 : 1) + (has(F.BS_FM_OFF_SHORT) ? 4 : 2) + (has(F.BS_FM_PALETTE) ? 1 : 0) + 1;
    p += tnfm * fmSize;
    if (has(F.BS_FRAME_RECTS)) { const tnfrc = u16(); p += tnfrc * (has(F.BS_FM_OFF_SHORT) ? 8 : 4); }
    const nf = u16(); info.nf = nf;
    p += nf * ((has(F.BS_NFM_SHORT) ? 2 : 1) + 2 + (has(F.BS_FRAME_RECTS) ? 1 : 0));
    if (!has(F.BS_SKIP_FRAME_RC)) p += nf * (has(F.BS_FM_OFF_SHORT) ? 8 : 4);
    if (has(F.BS_FRAME_COLL_RC)) p += nf * (has(F.BS_FM_OFF_SHORT) ? 8 : 4);
  }
  if (has(F.BS_ANIMS)) {
    const tnaf = u16();
    p += tnaf * ((has(F.BS_AF_INDEX_SHORT) ? 2 : 1) + 1 + (has(F.BS_AF_OFF_SHORT) ? 4 : 2) + 1);
    const na = u16(); info.na = na;
    p += na * ((has(F.BS_NAF_SHORT) ? 2 : 1) + (has(F.BS_NO_AF_START) ? 0 : 2));
  }
  if (has(F.BS_MODULE_IMAGES)) {
    info.pixfmt = '0x' + u16().toString(16);
    let ni = 1;
    if (has(F.BS_MULTIPLE_IMAGES)) ni = u8();
    for (let img = 0; img < ni; img++) {
      const np = u8(), nc = u8(); info.np = np; info.nc = nc;
      let cb = 2;
      if (info.pixfmt === '0x8888') cb = 4; else if (info.pixfmt === '0x332') cb = 1;
      p += np * nc * cb;
    }
    info.datafmt = '0x' + u16().toString(16);
    info.imgDataStart = p;
    info.remaining = buf.length - p;
  }
  return info;
}

const files = fs.readdirSync(dir).filter(f => f.endsWith('.bin'));
const stats = {};
let bad = 0;
for (const f of files) {
  const raw = fs.readFileSync(path.join(dir, f));
  if (raw[0] !== 2 || raw.length < 8 || raw.readUInt16LE(1) !== 0x05DF) continue;
  let r = null;
  try { r = probe(raw.slice(1), f); } catch (e) { stats['PARSE_FAIL'] = (stats['PARSE_FAIL'] || 0) + 1; continue; }
  if (!r) continue;
  if (r.badModule) { bad++; console.log('BAD', f, r.badModule); continue; }
  const key = `flags=${r.flags} pix=${r.pixfmt} data=${r.datafmt}`;
  stats[key] = (stats[key] || 0) + 1;
}
console.log('--- combos ---');
for (const k of Object.keys(stats)) console.log(k, '->', stats[k]);
// 详细打印几个样本
for (const f of ['11_0.bin', '5_0.bin', '13_0.bin', '9_0.bin', '12_0.bin']) {
  try {
    const raw = fs.readFileSync(path.join(dir, f));
    if (raw.readUInt16LE(1) === 0x05DF) console.log(f, JSON.stringify(probe(raw.slice(1), f)));
  } catch (e) { }
}
