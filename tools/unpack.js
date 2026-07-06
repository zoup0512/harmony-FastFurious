// Gameloft FAF6 资源容器解包：将所有 pack 条目导出为独立文件
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'jar_extract');
const out = path.join(__dirname, '..', 'unpacked');
fs.mkdirSync(out, { recursive: true });

function parseOffsets(buf, tableStart) {
  // u32 偏移表：从 tableStart 开始，首个值 = 数据区起点；持续读取直到到达该起点
  const offs = [];
  const first = buf.readUInt32LE(tableStart);
  let p = tableStart;
  while (p < tableStart + (first - tableStart) || offs.length === 0) {
    if (p + 4 > buf.length) break;
    offs.push(buf.readUInt32LE(p));
    p += 4;
    if (p >= first) break;
  }
  return offs;
}

const files = fs.readdirSync(dir).filter(f => /^\d+(\.\d+)?$/.test(f));
const summary = [];
for (const name of files) {
  const buf = fs.readFileSync(path.join(dir, name));
  if (buf.length < 8) continue;
  let offs;
  if (!name.includes('.')) {
    // 主文件：u16 total, u16 partCount, partCount*u16 startIdx, 然后 u32 偏移表
    const total = buf.readUInt16LE(0);
    const parts = buf.readUInt16LE(2);
    const tableStart = 4 + parts * 2;
    if (parts === 0 || parts > 64 || tableStart >= buf.length) { continue; }
    offs = parseOffsets(buf, tableStart);
  } else {
    offs = parseOffsets(buf, 0);
  }
  if (!offs || offs.length < 2) continue;
  if (offs[offs.length - 1] !== buf.length) {
    console.log(`SKIP ${name}: last offset ${offs[offs.length - 1]} != len ${buf.length}`);
    continue;
  }
  for (let i = 0; i < offs.length - 1; i++) {
    const chunk = buf.slice(offs[i], offs[i + 1]);
    const magic = chunk.slice(0, 4).toString('hex');
    const fn = `${name}_${i}.bin`;
    fs.writeFileSync(path.join(out, fn), chunk);
    summary.push(`${fn}\tlen=${chunk.length}\tmagic=${magic}`);
  }
}
fs.writeFileSync(path.join(out, '_summary.txt'), summary.join('\n'));
console.log(summary.length + ' entries extracted');
console.log(summary.slice(0, 60).join('\n'));
