import crypto from 'node:crypto';

// v5.24 — sécurité : hachage de mots de passe (scrypt), limitation des tentatives de connexion,
// masquage de secret, vérification CSRF, nettoyage HTML (anti-XSS) et en-têtes de sécurité.
// Module pur : aucune dépendance à la base ni à l'environnement global.
// ---------- v5.24 : sécurité — IP cliente, anti-bruteforce, masquage de clé, CSRF, sanitize, en-têtes ----------
// IP cliente : derrière le proxy Coolify, l'IP réelle est dans x-forwarded-for (premier maillon).
const CLIENT_IP = req => { const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); return xf || req.socket.remoteAddress || '?'; };
// Limitation des tentatives de connexion : 5 échecs max par IP + identifiant sur 15 minutes,
// puis blocage temporaire (HTTP 429). Chaque blocage est journalisé (Journal des erreurs).
const LOGIN_WINDOW_MS = 15 * 60000, LOGIN_MAX_FAILS = 5;
const LOGIN_TRIES = new Map();
const loginGuard = {
  hit(ip, user) {
    const e = LOGIN_TRIES.get(ip + '|' + String(user || '').toLowerCase());
    const now = Date.now();
    if (!e || now - e.t > LOGIN_WINDOW_MS) return { ok: 1, left: LOGIN_MAX_FAILS, wait: 0 };
    return { ok: e.n >= LOGIN_MAX_FAILS ? 0 : 1, left: Math.max(0, LOGIN_MAX_FAILS - e.n), wait: e.t + LOGIN_WINDOW_MS - now };
  },
  fail(ip, user) {
    const k = ip + '|' + String(user || '').toLowerCase();
    const now = Date.now();
    const e = LOGIN_TRIES.get(k);
    if (!e || now - e.t > LOGIN_WINDOW_MS) LOGIN_TRIES.set(k, { n: 1, t: now });
    else e.n++;
    if (LOGIN_TRIES.size > 5000) LOGIN_TRIES.clear(); // garde-fou mémoire
  },
  reset(ip, user) { LOGIN_TRIES.delete(ip + '|' + String(user || '').toLowerCase()); },
};
// v5.24 : masque la clé API (et les valeurs ?key=/?token=) avant toute écriture dans les logs
const maskSecret = (s, key) => {
  let out = String(s ?? '');
  if (key) { try { out = out.replace(new RegExp(String(key).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '***'); } catch {} }
  out = out.replace(/([?&](?:key|token)=)[^&\s"']+/gi, '$1***');
  return out;
};
// v5.24 : protection CSRF — les requêtes POST/PUT/DELETE authentifiées PAR COOKIE doivent venir
// de la même origine (en-tête Origin, sinon Referer). Les accès par clé API (Bearer / ?key=) sont
// hors champ (pas de cookie volable). Un client sans Origin ni Referer (curl, n8n) passe.
const urlHost = u => { try { return new URL(u).host; } catch { return ''; } };
const csrfOk = (req, res, env) => {
  const host = String(req.headers.host || '');
  const pubHost = urlHost(String(env.PUBLIC_URL || ''));
  const ok = v => { const h = urlHost(v); return !!h && (h === host || (pubHost && h === pubHost)); };
  const o = req.headers.origin, r = req.headers.referer;
  const bad = v => { res.writeHead(403, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'Origine non autorisée (protection CSRF) — requête bloquée.' })); };
  if (o !== undefined) { if (!ok(o)) { bad(o); return false; } return true; }
  if (r !== undefined) { if (!ok(r)) { bad(r); return false; } return true; }
  return true;
};
// v5.24 : nettoyage du HTML entrant (corps d'email HTML, signature) — supprime scripts/iframes/
// objets, attributs on*, et les URLs javascript:/vbscript:. Utilisé avant tout envoi ou stockage HTML.
const sanitizeHtml = h => {
  let s = String(h || '');
  s = s.replace(/<\s*(script|iframe|object|embed|link|meta|base|form)\b[\s\S]*?(?:<\/\s*\1\s*>|$)/gi, ' ');
  s = s.replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, ' ');
  s = s.replace(/(href|src|action|formaction|background)\s*=\s*(["'])\s*(?:javascript|vbscript|data:text\/html)[^"']*\2/gi, '$1="#"');
  s = s.replace(/(href|src|action|formaction|background)\s*=\s*(?:javascript|vbscript|data:text\/html)[^\s>]*/gi, '$1="#"');
  return s;
};
// v5.24 : en-têtes de sécurité sur TOUTES les réponses (appliqués au début du gestionnaire HTTP).
// CSP adaptée à l'appli : scripts et styles inline conservés (l'interface en dépend), polices Google
// (Poppins/Inter) autorisées, images externes et data: permises (logos), rien d'autre.
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

const hashPass = p => { const s = crypto.randomBytes(16).toString('hex'); return s + ':' + crypto.scryptSync(String(p), s, 32).toString('hex'); };
const checkPass = (p, st) => { try { const [s, h] = String(st || '').split(':'); if (!s || !h) return false; return crypto.timingSafeEqual(Buffer.from(h, 'hex'), crypto.scryptSync(String(p), s, 32)); } catch { return false; } };

export { CLIENT_IP, loginGuard, maskSecret, csrfOk, sanitizeHtml, CSP, hashPass, checkPass };
