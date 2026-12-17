// v5.24 — génération de PDF professionnels pour devis et factures (sans dépendance).
// PDF 1.4, polices Helvetica/Helvetica-Bold (WinAnsi), logo de l'entreprise (JPEG ou PNG embarqué),
// table de lignes avec pagination, TVA, total TTC, conditions de paiement, numéro et date.
// Export : buildInvoicePdf(doc) → Buffer PDF.
import zlib from 'node:zlib';

const PAGE_W = 595.28, PAGE_H = 841.89, M = 48;
const ACCENT = [0.314, 0.275, 0.898], DARK = [0.06, 0.09, 0.16], GRAY = [0.39, 0.45, 0.55], LINE = [0.93, 0.94, 0.96];

// ---------- encodage WinAnsi (cp1252) : accents français + tirets/guillemets typographiques ----------
const WINMAP = { '\u20AC': 0x80, '\u201A': 0x82, '\u0192': 0x83, '\u201E': 0x84, '\u2026': 0x85, '\u2020': 0x86, '\u2021': 0x87, '\u02C6': 0x88, '\u2030': 0x89, '\u0160': 0x8A, '\u2039': 0x8B, '\u0152': 0x8C, '\u017D': 0x8E, '\u2018': 0x91, '\u2019': 0x92, '\u201C': 0x93, '\u201D': 0x94, '\u2022': 0x95, '\u2013': 0x96, '\u2014': 0x97, '\u02DC': 0x98, '\u0161': 0x9A, '\u203A': 0x9B, '\u0153': 0x9C, '\u017E': 0x9E, '\u0178': 0x9F };
const winStr = s => {
  let out = '';
  for (const ch of String(s ?? '')) {
    const c = ch.codePointAt(0);
    if (c <= 0xff) out += ch;
    else if (WINMAP[ch] !== undefined) out += String.fromCharCode(WINMAP[ch]);
    else out += '?'; // caractère non représentable (ex. arabe) → « ? »
  }
  return out;
};
const esc = s => winStr(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

// largeur approximative d'un caractère Helvetica (part de la taille) — précis pour les chiffres (0.556)
const chW = c => {
  if (/[0-9]/.test(c)) return 0.556;
  if (c === ' ') return 0.278;
  if (/[iIljJt!.,:;'\u2019|()\[\]frs]/.test(c)) return 0.32;
  if (/[mMWw@]/.test(c)) return 0.85;
  if (/[A-ZÀ-Þ$&#_]/.test(c)) return 0.68;
  return 0.52;
};
const txtW = (s, size, bold) => winStr(s).split('').reduce((a, c) => a + chW(c) * size * (bold ? 1.08 : 1), 0);
const truncW = (s, size, bold, maxW) => {
  let out = winStr(String(s ?? ''));
  if (txtW(out, size, bold) <= maxW) return out;
  while (out.length > 1 && txtW(out + '…', size, bold) > maxW) out = out.slice(0, -1);
  return out + '…';
};
const fmtMoney = v => (Math.round((+v || 0) * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ' ').replace('.', ',');
const fmtDate = d => { const p = n => String(n).padStart(2, '0'); const x = new Date(d || Date.now()); return p(x.getDate()) + '/' + p(x.getMonth() + 1) + '/' + x.getFullYear(); };

// ---------- décodage PNG (RGB/RGBA/palette/gris, 8 bits, sans entrelacement) pour embarquer le logo ----------
function pngDecode(buf) {
  try {
    if (buf.readUInt32BE(0) !== 0x89504e47) return null;
    let off = 8, W = 0, H = 0, depth = 8, color = 2, palette = null, idat = [];
    while (off + 8 <= buf.length) {
      const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
      const data = buf.slice(off + 8, off + 8 + len);
      if (type === 'IHDR') { W = data.readUInt32BE(0); H = data.readUInt32BE(4); depth = data[8]; color = data[9]; }
      else if (type === 'PLTE') palette = data;
      else if (type === 'IDAT') idat.push(data);
      else if (type === 'IEND') break;
      off += 12 + len;
    }
    if (!W || !H || depth !== 8 || (color !== 0 && color !== 2 && color !== 3 && color !== 6)) return null;
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const chN = color === 0 ? 1 : color === 2 ? 3 : color === 3 ? 1 : 4;
    const stride = W * chN;
    if (raw.length < H * (stride + 1)) return null;
    const px = Buffer.alloc(W * H * chN);
    let prev = Buffer.alloc(stride);
    for (let y = 0; y < H; y++) {
      const f = raw[y * (stride + 1)];
      const line0 = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      const cur = Buffer.alloc(stride);
      for (let x = 0; x < stride; x++) {
        const a = x >= chN ? cur[x - chN] : 0, b = prev[x], c = x >= chN ? prev[x - chN] : 0;
        let v = line0[x];
        if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        cur[x] = v & 0xff;
      }
      cur.copy(px, y * stride);
      prev = cur;
    }
    const rgb = Buffer.alloc(W * H * 3), alpha = Buffer.alloc(W * H);
    for (let i = 0, n = W * H; i < n; i++) {
      const o = i * chN;
      if (color === 2) { rgb[i * 3] = px[o]; rgb[i * 3 + 1] = px[o + 1]; rgb[i * 3 + 2] = px[o + 2]; alpha[i] = 255; }
      else if (color === 6) { rgb[i * 3] = px[o]; rgb[i * 3 + 1] = px[o + 1]; rgb[i * 3 + 2] = px[o + 2]; alpha[i] = px[o + 3]; }
      else if (color === 0) { const g = px[o]; rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = g; alpha[i] = 255; }
      else { const idx = px[o] * 3; rgb[i * 3] = palette[idx]; rgb[i * 3 + 1] = palette[idx + 1]; rgb[i * 3 + 2] = palette[idx + 2]; alpha[i] = 255; }
    }
    return { w: W, h: H, rgb, alpha, hasAlpha: color === 6 };
  } catch { return null; }
}
function jpegDims(buf) {
  try {
    for (let i = 2; i < buf.length - 9;) {
      if (buf[i] !== 0xff) { i++; continue; }
      const mk = buf[i + 1];
      if (mk === 0xc0 || mk === 0xc1 || mk === 0xc2) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      if (mk === 0xd8 || mk === 0xd9) { i += 2; continue; }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  } catch {}
  return null;
}

// ---------- construction du PDF ----------
// doc = { type:'devis'|'facture', number, date, due, company:{name,logo,email,phone,address},
//         client:{name,company,email,phone}, items:[{desc,qty,price}], tva, currency, terms }
export function buildInvoicePdf(doc) {
  const isDevis = String(doc.type || 'devis') !== 'facture';
  const title = isDevis ? 'DEVIS' : 'FACTURE';
  const items = (Array.isArray(doc.items) ? doc.items : []).filter(it => it && (it.desc || it.label)).map(it => ({ desc: String(it.desc || it.label || ''), qty: Math.max(0, +it.qty || 1), price: Math.max(0, +it.price || 0) }));
  const tva = Math.max(0, Math.min(100, +doc.tva || 19));
  const currency = String(doc.currency || 'DA');
  const co = doc.company || {}, cl = doc.client || {};
  const totalHT = items.reduce((a, it) => a + it.qty * it.price, 0);
  const tvaAmt = totalHT * tva / 100, totalTTC = totalHT + tvaAmt;
  const terms = String(doc.terms || (isDevis
    ? "Devis valable 30 jours à compter de sa date d'émission. Paiement : 50 % à la commande, solde à la livraison. Pour toute question, contactez-nous aux coordonnées ci-dessus."
    : "Paiement attendu dans les 15 jours suivant la date de la facture, par virement bancaire ou espèces. Merci de préciser le numéro de facture en référence du virement."));

  // ---- pages de contenu (opérateurs PDF) ----
  const pages = [];
  let cur = null;
  const put = s => cur.push(s);
  const fillRect = (x, y, w, h, col) => put(`${col.join(' ')} rg ${x} ${y} ${w} ${h} re f`);
  const strokeRect = (x, y, w, h, col) => put(`${col.join(' ')} RG 1 w ${x} ${y} ${w} ${h} re S`);
  const text = (x, y, s, size, bold, col) => put(`BT ${col.join(' ')} rg /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${esc(s)}) Tj ET`);
  const textR = (xr, y, s, size, bold, col) => text(xr - txtW(s, size, bold), y, s, size, bold, col);
  const line = (x1, y1, x2, y2, col) => put(`${col.join(' ')} RG 0.8 w ${x1} ${y1} m ${x2} ${y2} l S`);

  const xQty = 385, xPu = 465, xTot = 547, rowH = 21, headH = 24;
  let y = 0, rowInPage = 0, firstY = 286;
  let logoIm = null;
  try { logoIm = readLogo(co.logo); } catch { logoIm = null; }

  function beginPage() {
    cur = [];
    pages.push(cur);
    let logoH = 0;
    if (logoIm) {
      const lw = logoIm.kind === 'png' ? logoIm.png.w : logoIm.w;
      const lh = logoIm.kind === 'png' ? logoIm.png.h : logoIm.h;
      const H0 = Math.min(84, lh), W0 = Math.max(24, Math.min(160, H0 * lw / lh));
      const realH = W0 * lh / lw;
      put(`q ${W0} 0 0 ${realH} ${M} ${PAGE_H - M - realH} cm /Im1 Do Q`);
      logoH = realH;
    } else {
      const S = 56;
      fillRect(M, PAGE_H - M - S, S, S, ACCENT);
      text(M + S / 2 - txtW((co.name || 'C')[0] || 'C', 22, 1) / 2, PAGE_H - M - S / 2 - 8, (co.name || 'C')[0] || 'C', 22, 1, [1, 1, 1]);
      logoH = S;
    }
    const sy = PAGE_H - M - logoH - 22;
    text(M, sy, truncW(co.name || 'Mon entreprise', 15, 1, 250), 15, 1, DARK);
    [co.email, co.phone, co.address].filter(Boolean).forEach((l, i) => text(M, sy - 15 - i * 12, truncW(String(l), 8.5, 0, 250), 8.5, 0, GRAY));
    textR(PAGE_W - M, PAGE_H - M - 14, title, 26, 1, ACCENT);
    textR(PAGE_W - M, PAGE_H - M - 38, 'N° ' + (doc.number || (isDevis ? 'DEV' : 'FAC') + '-' + Date.now().toString().slice(-6)), 11, 1, DARK);
    textR(PAGE_W - M, PAGE_H - M - 54, 'Date : ' + fmtDate(doc.date), 10, 0, GRAY);
    if (doc.due) textR(PAGE_W - M, PAGE_H - M - 68, (isDevis ? 'Validité : ' : 'Échéance : ') + fmtDate(doc.due), 10, 0, GRAY);
    const boxY = PAGE_H - M - logoH - 66 - 84;
    fillRect(M, boxY, PAGE_W - 2 * M, 84, [0.965, 0.969, 0.976]);
    strokeRect(M, boxY, PAGE_W - 2 * M, 84, LINE);
    text(M + 14, boxY + 66, 'CLIENT', 8, 1, GRAY);
    text(M + 14, boxY + 48, truncW(cl.name || 'Client', 12.5, 1, 320), 12.5, 1, DARK);
    let cy = boxY + 32;
    for (const l of [cl.company, cl.email, cl.phone].filter(Boolean)) { text(M + 14, cy, truncW(String(l), 9.5, 0, 330), 9.5, 0, GRAY); cy -= 13; }
    firstY = boxY - 36; // la table commence juste sous le bloc client
    y = firstY;
    fillRect(M, y - headH + 6, PAGE_W - 2 * M, headH, ACCENT);
    text(M + 8, y - 10, 'DÉSIGNATION', 9, 1, [1, 1, 1]);
    textR(xQty, y - 10, 'QTÉ', 9, 1, [1, 1, 1]);
    textR(xPu, y - 10, 'PRIX UNITAIRE', 9, 1, [1, 1, 1]);
    textR(xTot, y - 10, 'TOTAL', 9, 1, [1, 1, 1]);
    y -= headH + 10;
    rowInPage = 0;
  }
  function finishPage() {
    line(M, 64, PAGE_W - M, 64, LINE);
    const foot = `${co.name || 'CRM'} · ${title} ${doc.number || ''} · généré le ${fmtDate(new Date())}`;
    text(PAGE_W / 2 - txtW(foot, 8, 0) / 2, 50, foot, 8, 0, GRAY);
  }

  beginPage();
  items.forEach((it, i) => {
    if (rowInPage >= 15) { finishPage(); beginPage(); }
    if (i % 2 === 1) fillRect(M, y - rowH + 4, PAGE_W - 2 * M, rowH, [0.973, 0.977, 0.986]);
    text(M + 8, y - 6, truncW(it.desc, 9.5, 0, 280), 9.5, 0, DARK);
    textR(xQty, y - 6, fmtMoney(it.qty), 9.5, 0, DARK);
    textR(xPu, y - 6, fmtMoney(it.price) + ' ' + currency, 9.5, 0, DARK);
    textR(xTot, y - 6, fmtMoney(it.qty * it.price) + ' ' + currency, 9.5, 1, DARK);
    line(M, y + 4, PAGE_W - M, y + 4, LINE);
    y -= rowH;
    rowInPage++;
  });
  y -= 16;
  const tx = PAGE_W - M - 240;
  text(tx, y, 'Total HT', 10.5, 0, GRAY); textR(PAGE_W - M, y, fmtMoney(totalHT) + ' ' + currency, 10.5, 0, DARK); y -= 17;
  text(tx, y, `TVA (${String(tva).replace('.', ',')} %)`, 10.5, 0, GRAY); textR(PAGE_W - M, y, fmtMoney(tvaAmt) + ' ' + currency, 10.5, 0, DARK); y -= 17;
  fillRect(tx - 10, y - 8, PAGE_W - M - tx + 10, 26, [0.937, 0.933, 0.988]);
  text(tx, y, 'TOTAL TTC', 12, 1, ACCENT); textR(PAGE_W - M - 8, y, fmtMoney(totalTTC) + ' ' + currency, 12, 1, ACCENT); y -= 44;
  text(M, y, 'Conditions de paiement', 10.5, 1, DARK); y -= 16;
  let ln = '';
  for (const w of terms.split(/\s+/)) {
    if (txtW(ln + ' ' + w, 9, 0) > PAGE_W - 2 * M) { text(M, y, ln, 9, 0, GRAY); y -= 13; ln = w; }
    else ln = ln ? ln + ' ' + w : w;
  }
  if (ln) text(M, y, ln, 9, 0, GRAY);
  finishPage();

  // ---- objets PDF (chaque entrée : string, ou {dict, data} pour un flux) ----
  const O = [];
  const addObj = o => { O.push(o); return O.length; };
  const F1 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const F2 = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  let xres = '';
  if (logoIm && logoIm.kind === 'png') {
    const { png, rgbZ, alZ } = logoIm;
    let smN = null;
    if (png.hasAlpha) smN = addObj({ dict: `<< /Type /XObject /Subtype /Image /Width ${png.w} /Height ${png.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${alZ.length} >>`, data: alZ });
    const imgN = addObj({ dict: `<< /Type /XObject /Subtype /Image /Width ${png.w} /Height ${png.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${rgbZ.length}${smN ? ' /SMask ' + smN + ' 0 R' : ''} >>`, data: rgbZ });
    xres = ` /XObject << /Im1 ${imgN} 0 R >>`;
  } else if (logoIm && logoIm.kind === 'jpeg') {
    const { bytes, w, h } = logoIm;
    const imgN = addObj({ dict: `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`, data: bytes });
    xres = ` /XObject << /Im1 ${imgN} 0 R >>`;
  }
  const kids = [];
  for (const pg of pages) {
    const stream = Buffer.from(winStr(pg.join('\n')), 'latin1');
    const cN = addObj({ dict: `<< /Length ${stream.length} >>`, data: stream });
    // ##PAGES## : numéro de l'objet Pages substitué après coup (les pages précèdent l'objet Pages)
    kids.push(addObj(`<< /Type /Page /Parent ##PAGES## 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${F1} 0 R /F2 ${F2} 0 R >>${xres} >> /Contents ${cN} 0 R >>`));
  }
  const pagesN = addObj(`<< /Type /Pages /Kids [${kids.map(n => n + ' 0 R').join(' ')}] /Count ${kids.length} >>`);
  for (let i = 0; i < O.length; i++) if (typeof O[i] === 'string' && O[i].includes('##PAGES##')) O[i] = O[i].replace(/##PAGES##/g, String(pagesN));
  addObj(`<< /Type /Catalog /Pages ${pagesN} 0 R >>`);

  // ---- sérialisation + xref ----
  const chunks = [Buffer.from('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n', 'latin1')];
  const offsets = [];
  O.forEach((o, i) => {
    offsets.push(chunks.reduce((a, c) => a + c.length, 0));
    chunks.push(Buffer.from(`${i + 1} 0 obj\n`, 'latin1'));
    if (typeof o === 'string') chunks.push(Buffer.from(o + '\n', 'latin1'));
    else { chunks.push(Buffer.from(o.dict + '\nstream\n', 'latin1')); chunks.push(o.data); chunks.push(Buffer.from('\nendstream\n', 'latin1')); }
    chunks.push(Buffer.from('endobj\n', 'latin1'));
  });
  const xrefAt = chunks.reduce((a, c) => a + c.length, 0);
  let xref = `xref\n0 ${O.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += String(off).padStart(10, '0') + ' 00000 n \n';
  chunks.push(Buffer.from(xref + `trailer\n<< /Size ${O.length + 1} /Root ${O.length} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(chunks);
}

// logo : data URL → { kind:'png'|'jpeg', w, h, bytes... }
function readLogo(dataUrl) {
  const m = /^data:image\/(jpeg|png);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const bytes = Buffer.from(m[2], 'base64');
  if (!bytes.length || bytes.length > 2000000) return null;
  if (m[1] === 'jpeg') {
    const d = jpegDims(bytes);
    if (!d || !d.w || !d.h) return null;
    return { kind: 'jpeg', bytes, w: d.w, h: d.h };
  }
  const png = pngDecode(bytes);
  if (!png) return null;
  const rgbZ = zlib.deflateSync(png.rgb);
  const alZ = png.hasAlpha ? zlib.deflateSync(png.alpha) : null;
  return { kind: 'png', png: { w: png.w, h: png.h, hasAlpha: png.hasAlpha }, rgbZ, alZ };
}
