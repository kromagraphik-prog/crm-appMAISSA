// v5.24 — ZIP sans dépendance (en-têtes locaux + central directory, deflate zlib).
import zlib from 'node:zlib';

// ---------- v5.3 : ZIP sans dépendance (en-têtes locaux + central directory, deflate zlib) ----------
const CRC_T = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const zipFiles = entries => {
  const parts = [], cd = []; let off = 0;
  const dt = new Date();
  const dTime = ((dt.getHours() << 11) | (dt.getMinutes() << 5) | (dt.getSeconds() >> 1)) & 0xFFFF;
  const dDate = (((dt.getFullYear() - 1980) << 9) | ((dt.getMonth() + 1) << 5) | dt.getDate()) & 0xFFFF;
  for (const ent of entries) {
    const name = Buffer.from(ent.name, 'utf8');
    const crc = crc32(ent.data);
    const def = zlib.deflateRawSync(ent.data, { level: 6 });
    const useDef = def.length < ent.data.length;
    const data = useDef ? def : ent.data;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); // drapeau UTF-8
    h.writeUInt16LE(useDef ? 8 : 0, 8); h.writeUInt16LE(dTime, 10); h.writeUInt16LE(dDate, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(ent.data.length, 22);
    h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    parts.push(h, name, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(useDef ? 8 : 0, 10); c.writeUInt16LE(dTime, 12); c.writeUInt16LE(dDate, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(ent.data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(0, 38); c.writeUInt32LE(off, 42);
    cd.push(Buffer.concat([c, name]));
    off += 30 + name.length + data.length;
  }
  const cdBuf = Buffer.concat(cd);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cdBuf, eocd]);
};

export { crc32, zipFiles };
