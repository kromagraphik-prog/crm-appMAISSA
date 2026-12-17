// v5.24 — MIME / email : décodage (RFC 2047, quoted-printable, base64), extraction du texte,
// construction des messages sortants (multipart/alternative ou mixed, pièces jointes). Sans dépendance.
import { tsStr } from './db.mjs';
// décodages MIME : en-têtes RFC 2047 (=?UTF-8?B?…?= / Q), quoted-printable, base64, entités HTML
const decodeWords = s => String(s ?? '').replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (m, cs, k, v) => {
  try {
    const utf = /utf-?8/i.test(cs);
    if (k.toLowerCase() === 'b') return Buffer.from(v, 'base64').toString(utf ? 'utf8' : 'latin1');
    return Buffer.from(v.replace(/_/g, ' ').replace(/=([0-9a-fA-F]{2})/g, (x, h) => String.fromCharCode(parseInt(h, 16))), 'binary').toString(utf ? 'utf8' : 'latin1');
  } catch { return m; }
});
const qpDec = (s, utf) => decBytes(Buffer.from(String(s).replace(/=\r?\n/g, '').replace(/=([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'binary'), utf);
const b64Dec = (s, utf) => decBytes(Buffer.from(String(s).replace(/[^A-Za-z0-9+/=]/g, ''), 'base64'), utf);
// décode des octets : UTF-8 si demandé, avec repli latin1 si des séquences invalides (souvent
// des messages « charset=UTF-8 » mal encodés en latin1) produiraient des caractères illisibles
const decBytes = (b, utf) => { const u = b.toString('utf8'); return utf && !u.includes('\uFFFD') ? u : b.toString('latin1'); };
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', ccedil: 'ç', ugrave: 'ù', ocirc: 'ô', icirc: 'î', auml: 'ä', ouml: 'ö', uuml: 'ü', euro: '€', deg: '°', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–' };
// en-têtes bruts envoyés en UTF-8 sans encodage RFC 2047 (courant chez certains expéditeurs) :
// réassemble les octets latin1 en UTF-8 valide, sans toucher aux accents latin1 déjà corrects
const tryUtf8 = s => {
  try {
    s = String(s);
    if (!/[^\x00-\x7f]/.test(s)) return s;
    const b = Buffer.from(s, 'binary');
    const out = b.toString('utf8');
    if (out.includes('\uFFFD') || Buffer.from(out, 'utf8').toString('latin1') !== s) return s;
    return out;
  } catch { return String(s); }
};
const htmlText = h => String(h || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<(br|\/p|\/div|\/tr|\/h[1-6]|\/li|\/table)\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(parseInt(n, 10)); } catch { return ' '; } })
  .replace(/&#x([0-9a-fA-F]+);/g, (m, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch { return ' '; } })
  .replace(/&([a-zA-Z]+);/g, (m, w) => ENT[w.toLowerCase()] || ' ')
  .split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
// découpe en-têtes / corps (les en-têtes multi-lignes sont recollés)
const mailSplit = raw => {
  const m = raw.match(/\r?\n\r?\n/);
  const hRaw = m ? raw.slice(0, m.index) : raw;
  const body = m ? raw.slice(m.index + m[0].length) : '';
  const H = { __last: '' };
  for (const line of hRaw.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && H.__last) H[H.__last] += ' ' + line.trim();
    else { const i = line.indexOf(':'); if (i > 0) { const k = line.slice(0, i).trim().toLowerCase(); H[k] = line.slice(i + 1).trim(); H.__last = k; } }
  }
  return { H, body };
};
// extrait le texte lisible d'un message (ou d'une partie MIME) : préfère text/plain, sinon text/html nettoyé
const partText = (raw, depth = 0) => {
  if (depth > 5) return '';
  const { H, body } = mailSplit(raw);
  const ct = H['content-type'] || '';
  const cte = (H['content-transfer-encoding'] || '').toLowerCase().trim();
  const utf = /utf-?8/i.test(ct) || !/charset/i.test(ct);
  const bm = ct.match(/boundary\s*=\s*"?([^";]+)"?/i);
  if (/multipart/i.test(ct) && bm) {
    const b = bm[1].trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = body.split(new RegExp('--' + b + '(?:--)?'));
    let plain = '', any = '';
    for (const p0 of parts) {
      const p = p0.replace(/^\r?\n/, '').replace(/\r?\n$/, ''); // chaque segment suit immédiatement la ligne frontière
      if (!p.trim()) continue;
      if (!/^[a-z0-9-]+\s*:/i.test(p.slice(0, 150))) continue; // préambule / épilogue sans en-têtes
      const { H: H2 } = mailSplit(p);
      const t = partText(p, depth + 1);
      if (!t) continue;
      if (/text\/plain/i.test(H2['content-type'] || '')) plain = plain ? plain + '\n\n' + t : t;
      else any = any ? any + '\n\n' + t : t;
    }
    return plain || any;
  }
  if (ct && !/^text\//i.test(ct) && !/message\//i.test(ct)) return '';
  let t = body;
  if (cte.includes('quoted-printable')) t = qpDec(body, utf);
  else if (cte.includes('base64')) t = b64Dec(body, utf);
  else t = decBytes(Buffer.from(body, 'binary'), utf);
  if (/text\/html/i.test(ct) || (!ct && /^\s*</.test(t))) t = htmlText(t);
  return t.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
};
const mailParse = raw => {
  const { H } = mailSplit(raw);
  const from = tryUtf8(decodeWords(H.from || ''));
  let fromName = '', fromAddr = from || '';
  const am = from.match(/^\s*"?(.*?)"?\s*<\s*([^>\s]+)\s*>\s*$/);
  if (am) { fromName = (am[1] || '').trim(); fromAddr = am[2].trim(); }
  else { const b = from.match(/^\s*([^\s<]+@[^\s>]+)\s*$/); if (b) fromAddr = b[1].trim(); }
  const subject = tryUtf8(decodeWords(H.subject || '')).replace(/\s+/g, ' ').trim() || '(sans objet)';
  let received = '';
  try { const d = new Date(H.date || ''); if (!isNaN(d)) received = tsStr(d); } catch {}
  const text = partText(raw).slice(0, 200000);
  return { fromName: fromName || fromAddr, fromAddr, subject, preview: text.replace(/\s+/g, ' ').slice(0, 180), text, received: received || tsStr(new Date()) };
};

// encode le sujet en RFC 2047 (UTF-8 base64) si des accents sont présents
const encWord = s => /^[\x00-\x7F]*$/.test(s) ? s : '=?UTF-8?B?' + Buffer.from(String(s), 'utf8').toString('base64') + '?=';
// quoted-printable UTF-8 : chaque ligne ≤ 75 caractères, séquences =XX jamais coupées
const qpEnc = s => {
  const b = Buffer.from(String(s).replace(/\r?\n/g, '\r\n'), 'utf8');
  let out = '', line = '';
  const push = tok => { if (line.length + tok.length > 74) { out += line + '=\r\n'; line = ''; } line += tok; };
  for (const byte of b) {
    if (byte === 0x0a) { out += line + '\r\n'; line = ''; continue; }
    if (byte === 0x0d) continue;
    if (byte === 0x3d || byte < 0x20 || byte > 0x7e) push('=' + byte.toString(16).toUpperCase().padStart(2, '0'));
    else push(String.fromCharCode(byte));
  }
  return out + line;
};
// base64 SMTP : lignes de 76 caractères maximum
const b64Smtp = buf => buf.toString('base64').replace(/(.{76})/g, '$1\r\n');
// construit le message complet (en-têtes + texte + HTML [+ pièces jointes v5.16]) — lignes séparées par CRLF, comme l'exige SMTP
const smtpBuild = ({ from, fromName, tos, subject, text, html, atts }) => {
  const CRLF = '\r\n';
  const bnd = '=_crm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const bnd2 = '=_crma_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const part = (ct, c) => '--' + bnd2 + CRLF + 'Content-Type: ' + ct + CRLF + 'Content-Transfer-Encoding: quoted-printable' + CRLF + CRLF + c + CRLF;
  const alt = part('text/plain; charset=UTF-8', qpEnc(text)) + part('text/html; charset=UTF-8', qpEnc(html)) + '--' + bnd2 + '--' + CRLF;
  const H = [
    'From: ' + (fromName ? '"' + String(fromName).replace(/["\\]/g, '') + '" ' : '') + '<' + from + '>',
    'To: ' + tos.map(t => '<' + t + '>').join(', '),
    'Subject: ' + encWord(subject),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + Date.now().toString(36) + '.' + Math.random().toString(36).slice(2, 10) + '@crm>',
    'MIME-Version: 1.0',
    Array.isArray(atts) && atts.length ? 'Content-Type: multipart/mixed; boundary="' + bnd + '"' : 'Content-Type: multipart/alternative; boundary="' + bnd2 + '"',
  ].join(CRLF);
  if (!(Array.isArray(atts) && atts.length)) return H + CRLF + CRLF + alt;
  const safe = f => String(f || '').replace(/["\r\n]/g, '_');
  const attParts = atts.map(f =>
    '--' + bnd + CRLF +
    'Content-Type: ' + (f.type || 'application/octet-stream') + '; name="' + safe(f.filename) + '"' + CRLF +
    'Content-Transfer-Encoding: base64' + CRLF +
    'Content-Disposition: attachment; filename="' + safe(f.filename) + '"' + CRLF + CRLF +
    b64Smtp(f.data) + CRLF
  ).join('');
  return H + CRLF + CRLF + '--' + bnd + CRLF + 'Content-Type: multipart/alternative; boundary="' + bnd2 + '"' + CRLF + CRLF + alt + CRLF + attParts + '--' + bnd + '--' + CRLF;
};

export { decodeWords, qpDec, b64Dec, decBytes, tryUtf8, htmlText, mailSplit, partText, mailParse, encWord, qpEnc, b64Smtp, smtpBuild };
