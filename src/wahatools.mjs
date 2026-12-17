// v5.24 — outils WhatsApp + multipart : normalisation des numéros, personnalisation des
// messages groupés, normalisation des messages WAHA et analyse multipart/form-data (sans dépendance).
import { tsStr } from './db.mjs';

// normalise un destinataire WhatsApp : « +213 (555) 12-34-56 » → « 213555123456@c.us » ; @c.us/@g.us/@lid → inchangé
const wahaChatId = v => {
  let s = String(v || '').trim();
  if (!s) return '';
  s = s.replace(/[\s\-()]/g, '');
  if (/^\+?\d+$/.test(s)) return s.replace(/^\+/, '') + '@c.us';
  if (/^[\w.\-]+@(c\.us|g\.us|lid|newsletter|broadcast)$/i.test(s)) return s;
  return '';
};
const digitsOf = s => String(s || '').replace(/\D/g, '');

// v5.21 : personnalisation d'un message groupé — {prenom}, {nom}, {email} (accolades simples ou doubles)
const persTxt = (s, c) => String(s || '')
  .replace(/\{\{?\s*(?:prenom|prénom)\s*\}\}?/gi, c.prenom || String(c.name || '').split(' ')[0] || '')
  .replace(/\{\{?\s*(?:nom|name)\s*\}\}?/gi, c.name || '')
  .replace(/\{\{?\s*email\s*\}\}?/gi, c.email || '');

// normalise un message renvoyé par WAHA (formats récent et ancien) pour insertion dans wa_msgs
const waMsgNorm = m => {
  if (!m || typeof m !== 'object') return null;
  // v5.21 : pièce jointe éventuelle (média WhatsApp) — on garde le nom du fichier
  const med = (m.media && typeof m.media === 'object' && m.media) || (m._data && typeof m._data.media === 'object' && m._data.media) || null;
  const fname = String((med && (med.filename || med.name)) || m.filename || '').trim().slice(0, 190);
  let body = String(m.body ?? m.text ?? '').trim();
  if (!body && (m.hasMedia === true || m.has_media === true || med || fname)) body = '[Pièce jointe]';
  if (!body) return null;
  const fm = m.fromMe === true || m.from_me === true || (typeof m.id === 'string' && m.id.startsWith('true_'));
  let t = Number(m.timestamp || m.messageTimestamp || (m._data && m._data.messageTimestamp) || 0);
  if (t > 0 && t < 1e12) t *= 1000;
  if (!t && m.createdAt) t = Date.parse(m.createdAt);
  const d = new Date(t || Date.now());
  let mid = String((typeof m.id === 'string' && m.id) || (m.id && (m.id._serialized || m.id.id)) || m._id || '');
  if (!mid) mid = (fm ? 't_' : 'f_') + String(t || d.getTime()) + '_' + body.slice(0, 40);
  const who = String(m.pushname || m.notifyName || (m._data && m._data.notifyName) || '').slice(0, 120);
  return { mid: mid.slice(0, 190), dir: fm ? 'out' : 'in', body: body.slice(0, 4000), fname: fname || null, who: who || (fm ? 'Moi' : ''), ts: isNaN(d.getTime()) ? tsStr(new Date()) : tsStr(d) };
};

// analyse multipart/form-data (upload de documents) — tampons binaires, sans dépendance
const multipartParts = (buf, ct) => {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(ct || ''));
  if (!m || !buf || !buf.length) return [];
  const bnd = Buffer.from('--' + (m[1] || m[2]).trim().replace(/^"+|"+$/g, ''));
  const parts = [];
  let i = buf.indexOf(bnd);
  while (i >= 0) {
    const h0 = buf.indexOf('\r\n\r\n', i);
    if (h0 < 0) break;
    const nx = buf.indexOf(bnd, h0);
    if (nx < 0) break;
    const head = buf.slice(i + bnd.length + 2, h0).toString('utf8');
    const data = buf.slice(h0 + 4, nx - 2);
    const hh = {};
    head.split('\r\n').forEach(l => { const j = l.indexOf(':'); if (j > 0) hh[l.slice(0, j).toLowerCase().trim()] = l.slice(j + 1).trim(); });
    const cd = hh['content-disposition'] || '';
    const nm = /name="([^"]*)"/i.exec(cd), fn = /filename="([^"]*)"/i.exec(cd);
    parts.push({ name: nm ? nm[1] : '', filename: fn ? fn[1] : '', type: hh['content-type'] || '', data });
    i = nx;
  }
  return parts;
};

export { wahaChatId, digitsOf, persTxt, waMsgNorm, multipartParts };
