import http from 'node:http';
import { buildInvoicePdf } from './src/pdf.mjs'; // v5.24 : PDF devis/factures
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import tls from 'node:tls';
import net from 'node:net';
import { DatabaseSync } from 'node:sqlite';

const env = process.env;
// v5.24 : identifiants jamais par défaut — KEY et ADMIN_PASS sont résolus dans resolveSecrets()
// (appelée après l'ouverture de la base, avant la création des comptes et le démarrage du serveur).
// Tant qu'ils ne sont pas résolus, ils restent vides : aucune requête n'est servie avant (listen est après).
const VERSION = '5.33.0';
let KEY = env.API_KEY && env.API_KEY !== 'change-me' ? env.API_KEY : ''; // complétée par resolveSecrets() si vide
let ADMIN_PASS = env.ADMIN_PASS && env.ADMIN_PASS !== 'admin' ? env.ADMIN_PASS : ''; // idem — « admin » refusé
const HOOK = env.N8N_WEBHOOK_URL;
const PORT = env.PORT || 3000;
const LIMIT = Math.max(1, parseInt(env.MEMORY_LIMIT, 10) || 30);
const INDEX_FILE = env.INDEX_FILE || '/app/index.html';
const LOGO = env.LOGO_URL || '';
const ALERT_DAYS = Math.max(1, parseInt(env.ALERT_DAYS, 10) || 15);
// ---------- v5.16 : Documents + WhatsApp (WAHA) ----------
const WAHA_URL = (env.WAHA_URL || env.WHATSAPP_URL || '').replace(/\/+$/, '');
const WAHA_KEY = env.WAHA_API_KEY || env.WHATSAPP_API_KEY || '';
const WAHA_SESSION = env.WAHA_SESSION || env.WHATSAPP_SESSION || 'default';
// v5.20 : intervalle de la synchronisation WhatsApp en tâche de fond (secondes, défaut 15, min 10)
const WA_SYNC_MS = Math.max(10, parseInt(env.WA_SYNC, 10) || 15) * 1000;
// v5.23 : anti-blocage des envois de masse — pause entre chaque message (millisecondes).
// WhatsApp : WA_BULK_MS (défaut 1500, min 100) — ~1 message toutes les 1,5 s protège le numéro.
// Email : MAIL_BULK_MS (défaut 400, min 0) — ménage le fournisseur SMTP (limites minute/heure).
const WA_BULK_MS = Math.max(100, parseInt(env.WA_BULK_MS, 10) || 1500);
// v5.26 : mode « envoi seul » — aucune lecture des conversations WAHA (ni sync, ni chats, ni historique, ni webhook entrant) ;
// l'onglet WhatsApp devient un écran d'envois (état, envoi, journal, messages programmés). Fonctionne avec WAHA et avec le canal cloud.
const WA_SEND_ONLY = String(env.WA_SEND_ONLY || '0') === '1';
// v5.26 : plafond quotidien des messages WhatsApp automatiques (file wa_queue) — défaut 50/jour
const WA_DAILY_MAX = Math.max(1, parseInt(env.WA_DAILY_MAX, 10) || 50);
// v5.24 : canal WhatsApp — « waha » (défaut, conteneur WAHA) ou « cloud » (API officielle WhatsApp
// Business Cloud, activable par variable : WA_CHANNEL=cloud + WA_CLOUD_TOKEN + WA_CLOUD_PHONE_ID).
const WA_CHANNEL = String(env.WA_CHANNEL || 'waha').toLowerCase() === 'cloud' ? 'cloud' : 'waha';
const WA_CLOUD_TOKEN = env.WA_CLOUD_TOKEN || env.WHATSAPP_CLOUD_TOKEN || '';
const WA_CLOUD_PHONE_ID = env.WA_CLOUD_PHONE_ID || env.WHATSAPP_PHONE_NUMBER_ID || '';
const WA_CLOUD_API = (env.WA_CLOUD_API || 'https://graph.facebook.com/v20.0').replace(/\/+$/, '');
const MAIL_BULK_MS = Math.max(0, parseInt(env.MAIL_BULK_MS, 10) || 400);
const DOCS_MAX = Math.max(1, parseInt(env.DOCS_MAX_MB, 10) || 25) * 1048576;

// ---------- authentification v5.4 : utilisateurs & rôles (admin + utilisateurs), session signée 30 jours ----------
const ADMIN_USER = env.ADMIN_USER || 'admin';
// v5.24 : le secret de session ne dérive PLUS du mot de passe admin ni d'une valeur par défaut fixe.
// Source : variable SECRET_KEY si définie, sinon secret aléatoire généré UNE FOIS et persisté dans la
// table settings (clé « auth_secret »). Changer le mot de passe admin n'invalide plus les sessions.
let AUTH_SECRET = null; // tampon secret — posé par resolveSecrets() au démarrage
const sign = pl => crypto.createHmac('sha256', AUTH_SECRET).update(pl).digest('base64url');
// Le token contient l'utilisateur, son id et son rôle — signé, valable 30 jours
const makeToken = u => { const pl = Buffer.from(JSON.stringify({ u: u.username, uid: u.id, role: u.role, exp: Date.now() + 30 * 864e5 })).toString('base64url'); return pl + '.' + sign(pl); };
const tokenUser = t => {
  if (!t || !t.includes('.')) return null;
  const [pl, s] = t.split('.');
  try { if (sign(pl) !== s) return null; const o = JSON.parse(Buffer.from(pl, 'base64url').toString()); return o.exp > Date.now() ? o : null; } catch { return null; }
};
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(x => x.trim()).filter(Boolean).map(x => { const i = x.indexOf('='); return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))]; }));

// v5.24 : sécurité extraite dans src/security.mjs — hash scrypt, anti-bruteforce, CSRF, sanitize HTML, en-têtes
import { CLIENT_IP, loginGuard, maskSecret, csrfOk, sanitizeHtml, CSP, hashPass, checkPass } from './src/security.mjs';
const maskKey = s => maskSecret(s, KEY); // v5.24 : masque la clé API (et ?key=/?token=) dans les logs
// Session navigateur (cookie) OU clé API (Bearer / ?key=) pour n8n, LibreChat, MCP et les scripts (droits admin complets)
// v5.24 : la clé dans l'URL (?key= / ?token=) est DÉPRÉCIÉE — Authorization: Bearer recommandé.
// L'avertissement (log console) n'est émis qu'une fois par heure pour ne pas polluer les logs.
let KEYURL_WARN = 0;
const warnKeyUrl = () => { if (Date.now() - KEYURL_WARN > 3600000) { KEYURL_WARN = Date.now(); console.warn('Clé API passée dans l\u2019URL (?key=/?token=) : DÉPRÉCIÉ — utilisez l\u2019en-tête Authorization: Bearer ' + '(l\u2019URL avec clé finit dans les journaux d\u2019accès et les historiques de navigateur).'); } };
const isAuthed = (req, q) => req.headers.authorization === 'Bearer ' + KEY || (q.get('key') === KEY && (warnKeyUrl(), true)) || !!tokenUser(cookies(req).crm_auth);

// ---------- v5.4 : rôles & accès par rubrique ----------
// L'admin voit tout (« all »). Un utilisateur ne voit que les rubriques cochées par l'admin
// (page Utilisateurs) — par défaut : Accueil, Contacts, Tâches, Alertes, Contrats, Paiements.
const SECTIONS = ['dash', 'contacts', 'students', 'tasks', 'alerts', 'contracts', 'payments', 'cal', 'n8n', 'mail', 'hooks', 'ai', 'memoire', 'sites', 'docs', 'wa', 'tpl', 'set'];
const SECT_LB = { dash: 'Accueil', contacts: 'Contacts', students: 'Élèves', tasks: 'Tâches', alerts: 'Alertes', contracts: 'Contrats', payments: 'Paiements', n8n: 'Automatisations n8n', mail: 'Email', hooks: 'Instructions du chatbot', ai: 'Assistant IA (LibreChat)', memoire: 'Base de connaissances IA', sites: 'Sites et ressources', docs: 'Documents', wa: 'WhatsApp', tpl: 'Modèles de messages', cal: 'Agenda', set: 'Paramètres' };
const DEF_PERMS = ['dash', 'contacts', 'tasks', 'alerts', 'contracts', 'payments'];
const normPerms = v => { try { const a = Array.isArray(v) ? v : JSON.parse(v || '[]'); return [...new Set((a || []).filter(x => SECTIONS.includes(x)))]; } catch { return []; } };
const permsOf = u => (u.role === 'admin' ? ['all'] : normPerms(u.perms));
// Identité de la requête : clé API (= admin, pour n8n/agents) OU session d'un utilisateur de la table users
const authOf = async (req, q) => {
  if (req.headers.authorization === 'Bearer ' + KEY || q.get('key') === KEY) return { via: 'key', user: ADMIN_USER, dname: null, uid: null, role: 'admin', perms: ['all'] };
  const t = tokenUser(cookies(req).crm_auth);
  if (!t) return null;
  if (!t.uid) return t.role === 'admin' ? { via: 'session', user: t.u, dname: null, uid: null, role: 'admin', perms: ['all'] } : null;
  const u = await one('SELECT * FROM users WHERE id=?', t.uid);
  if (!u || !u.active) return null;
  return { via: 'session', user: u.username, dname: u.dname || null, uid: u.id, role: u.role, perms: permsOf(u) };
};
const isAdmin = a => !!a && a.role === 'admin';
const can = (a, ...secs) => !!a && (a.perms.includes('all') || secs.some(s => a.perms.includes(s)));

// Page de connexion (servie tant que l'utilisateur n'est pas connecté)
const LOGIN_PAGE = () => `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CRM — Connexion</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400..800&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{min-height:100vh;display:grid;place-items:center;font-family:"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f7f7f8;color:#18181b;padding:20px;-webkit-font-smoothing:antialiased}
.c{position:relative;z-index:1;width:100%;max-width:400px;background:#ffffff;border:1px solid #e8e8eb;border-radius:16px;padding:36px 32px 28px;box-shadow:0 1px 2px rgba(18,18,20,.04),0 16px 40px -16px rgba(18,18,20,.12)}
.mark{width:44px;height:44px;border-radius:12px;background:#18181b;display:grid;place-items:center;margin:0 auto 16px;color:#fff}
.mark svg{width:24px;height:24px}
.mark img{width:100%;height:100%;object-fit:cover;border-radius:inherit}
h1{font-size:18px;font-weight:650;text-align:center;letter-spacing:-.02em;color:#18181b}
.su{font-size:13px;color:#6b6c72;text-align:center;margin:6px 0 24px;line-height:1.45}
label{display:block;font-size:12px;font-weight:600;margin:0 0 6px;color:#3f3f46}
.iw{position:relative;margin-bottom:15px}
.iw svg{position:absolute;left:12px;top:50%;transform:translateY(-50%);width:15px;height:15px;color:#a0a1a8}
input{width:100%;padding:11px 12px 11px 36px;border:1px solid #dcdce0;border-radius:10px;font-size:14px;font-family:inherit;background:#ffffff;color:#18181b;outline:none;transition:border .15s,box-shadow .15s,background .15s}
input::placeholder{color:#a0a1a8}
input:focus{border-color:#6e56cf;box-shadow:0 0 0 3px rgba(110,86,207,.13);background:#ffffff}
button{width:100%;padding:12px;border:0;border-radius:10px;background:#6e56cf;color:#fff;font-size:14px;font-weight:600;font-family:inherit;cursor:pointer;margin-top:6px;box-shadow:0 1px 2px rgba(18,18,20,.08);transition:background .15s,transform .1s}
button:hover{background:#5d48b8}
button:active{transform:scale(.98)}
button:disabled{opacity:.6;cursor:default}
.err{display:none;background:#fceeef;color:#c92f39;border:1px solid rgba(217,56,67,.25);border-radius:10px;padding:9px 12px;font-size:12.5px;margin-bottom:14px}
.ft{text-align:center;font-size:11.5px;color:#a0a1a8;margin-top:18px}
</style>
</head>
<body>
<form class="c" id="f">
  <div class="mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></div>
  <h1 id="bn">CRM</h1>
  <div class="su">Connexion sécurisée — chacun avec son compte</div>
  <div class="err" id="err"></div>
  <label for="u">Identifiant</label>
  <div class="iw"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg><input id="u" autocomplete="username" autofocus placeholder="admin"></div>
  <label for="p">Mot de passe</label>
  <div class="iw"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg><input id="p" type="password" autocomplete="current-password" placeholder="••••••••"></div>
  <button id="b">Se connecter</button>
  <div class="ft">Session valable 30 jours</div>
</form>
<script>
const f=document.getElementById("f"),err=document.getElementById("err"),b=document.getElementById("b");
(async()=>{try{const r=await fetch("/api/config");const c=await r.json();if(c&&c.company){document.getElementById("bn").textContent=c.company;document.title=c.company+" — Connexion";if(c.logo){const m=document.querySelector(".mark");const g=s=>String(s||"").replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");m.innerHTML='<img src="'+g(c.logo)+'" alt="">'}}}catch{}})();
f.onsubmit=async ev=>{ev.preventDefault();err.style.display="none";b.disabled=true;b.textContent="Connexion…";try{const r=await fetch("/api/auth/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({user:document.getElementById("u").value.trim(),pass:document.getElementById("p").value})});if(r.ok)return void(location.href="/");const j=await r.json().catch(()=>({}));err.textContent=j.error||"Identifiant ou mot de passe incorrect";err.style.display="block"}catch{err.textContent="Connexion impossible — réessayez";err.style.display="block"}b.disabled=false;b.textContent="Se connecter"};
</script>
</body>
</html>`;

// ---------- agent HTTP keep-alive : réutilise les connexions TCP/TLS vers n8n et LibreChat ----------
let AGENT = null;
try { const { Agent } = await import('undici'); AGENT = new Agent({ connections: 16, keepAliveTimeout: 60000, keepAliveMaxTimeout: 600000 }); console.log('Agent keep-alive actif'); } catch {}
const DISPATCH = AGENT ? { dispatcher: AGENT } : {};

// ---------- n8n : détection souple des variables ----------
const norm = u => { u = (u || '').trim(); if (!u) return ''; if (!/^https?:\/\//i.test(u)) u = 'https://' + u; return u.replace(/\/+$/, '').replace(/\/api\/v1$/i, ''); };
let hookOrigin = ''; try { hookOrigin = HOOK ? new URL(HOOK).origin : ''; } catch {}
const N8N_BASE = norm(env.N8N_API_URL || env.N8N_URL || env.N8N_BASE_URL || env.N8N_HOST || env.N8N_INSTANCE_URL || hookOrigin);
const N8N_KEY = env.N8N_API_KEY || env.N8N_KEY || env.N8N_API_TOKEN || '';

// ---------- base de données : PostgreSQL permanent si POSTGRES_URL, sinon SQLite (volume /data) — module src/db.mjs ----------
import { initDb } from './src/db.mjs';
const { DIALECT, pool, db, dataDir, DOCS_DIR, tsStr, all, one, run, setSetting, getSetting, F, FA, HAS, identOk, insert, update } = await initDb(env);

// ---------- v5.33 : module Élèves — échéancier de tranches (paiement complet ou par tranches) ----------
// « YYYY-MM-DD » du jour (fuseau serveur, même convention que les échéances de paiements)
const day0 = () => tsStr(new Date()).slice(0, 10);
// découpe un total en n tranches égales — le reste de la division (non divisible) va sur la DERNIÈRE
// tranche, pour que la somme fasse toujours exactement le total (aucune perte d'un dinar)
const splitTranches = (total, n) => {
  const t = Math.round(+total || 0), k = Math.max(1, Math.min(24, parseInt(n, 10) || 1));
  const base = Math.floor(t / k), arr = [];
  for (let i = 0; i < k; i++) arr.push(i === k - 1 ? t - base * (k - 1) : base);
  return arr;
};
// échéance suivante : date ISO + n jours (choix « école » : l'école règle l'écart, défaut 30 j)
// — nom distinct de addDays(n) existant (jours depuis aujourd'hui)
const addDaysISO = (d, n) => {
  const x = new Date(String(d || day0()).slice(0, 10) + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + (parseInt(n, 10) || 0));
  return x.toISOString().slice(0, 10);
};
// génère l'échéancier d'une inscription : 1 tranche si paiement complet, n sinon
const genSchedule = async (enrollmentId, total, n, firstDue, gap) => {
  const amounts = splitTranches(total, n);
  const f0 = /^\d{4}-\d{2}-\d{2}$/.test(String(firstDue || '')) ? firstDue : day0();
  const g0 = Math.max(1, Math.min(365, parseInt(gap, 10) || 30));
  for (let i = 0; i < amounts.length; i++) await insert('installments', { enrollment_id: enrollmentId, seq: i + 1, amount: amounts[i], due: addDaysISO(f0, i * g0) });
};

// ---------- v5.24 : résolution des secrets au premier démarrage (plus aucun identifiant par défaut) ----------
// Clé API : variable API_KEY si valable, sinon clé générée une fois et persistée en base (settings),
// affichée UNE SEULE FOIS dans les logs. Mot de passe admin : même logique (ADMIN_PASS absente ou
// « admin » → génération + affichage unique + mise à jour du compte admin si celui-ci utilise encore
// le mot de passe par défaut). Secret de session : SECRET_KEY, sinon secret aléatoire persistant.
async function resolveSecrets() {
  if (!KEY) {
    KEY = (await getSetting('api_key_generated')) || '';
    if (!KEY) {
      KEY = crypto.randomBytes(24).toString('hex');
      await setSetting('api_key_generated', KEY);
      console.log('');
      console.log('****************************************************************************');
      console.log('***  CLÉ API GÉNÉRÉE AUTOMATIQUEMENT (API_KEY absente ou « change-me »)  ***');
      console.log('***                                                                      ***');
      console.log('***  ' + KEY + '  ***');
      console.log('***                                                                      ***');
      console.log('***  Affichée UNE SEULE FOIS : recopiez-la (Paramètres → 3 · API CRM),   ***');
      console.log('***  ou définissez votre propre API_KEY dans Coolify puis redéployez.    ***');
      console.log('****************************************************************************');
      console.log('');
      logSys('warn', 'sécurité', 'Clé API générée automatiquement au premier démarrage', 'API_KEY absente ou « change-me » : une clé forte a été générée, affichée une seule fois dans les logs du conteneur et enregistrée en base (settings.api_key_generated).', 'démarrage', '');
    }
  }
  if (!ADMIN_PASS) {
    ADMIN_PASS = (await getSetting('admin_pass_generated')) || '';
    if (!ADMIN_PASS) {
      ADMIN_PASS = crypto.randomBytes(12).toString('base64url');
      await setSetting('admin_pass_generated', ADMIN_PASS);
      console.log('');
      console.log('****************************************************************************');
      console.log('***  MOT DE PASSE ADMIN GÉNÉRÉ (ADMIN_PASS absente ou « admin »)         ***');
      console.log('***                                                                      ***');
      console.log('***  Utilisateur : ' + ADMIN_USER.padEnd(24) + '                          ***');
      console.log('***  Mot de passe : ' + ADMIN_PASS.padEnd(22) + '                    ***');
      console.log('***                                                                      ***');
      console.log('***  Affiché UNE SEULE FOIS : connectez-vous puis changez-le dans la      ***');
      console.log('***  page Utilisateurs, ou définissez ADMIN_PASS dans Coolify.           ***');
      console.log('****************************************************************************');
      console.log('');
      logSys('warn', 'sécurité', 'Mot de passe administrateur généré automatiquement au premier démarrage', 'ADMIN_PASS absente ou « admin » : un mot de passe fort a été généré, affiché une seule fois dans les logs du conteneur et enregistré en base (settings.admin_pass_generated). Le compte ' + ADMIN_USER + ' utilisant encore « admin » a été mis à jour avec ce nouveau mot de passe.', 'démarrage', '');
      // si le compte admin existe déjà avec l'ANCIEN mot de passe par défaut, il bascule sur le nouveau
      try {
        const adm = await one("SELECT id,pass FROM users WHERE lower(username)=lower(?) AND role='admin' ORDER BY id LIMIT 1", ADMIN_USER);
        if (adm && checkPass('admin', adm.pass)) await run('UPDATE users SET pass=? WHERE id=?', hashPass(ADMIN_PASS), adm.id);
      } catch {}
    }
  }
  // Secret de session : SECRET_KEY prioritaire, sinon secret aléatoire persisté (les sessions
  // survivent aux redéploiements et ne sont plus liées au mot de passe admin).
  if (env.SECRET_KEY) {
    AUTH_SECRET = Buffer.from(String(env.SECRET_KEY), 'utf8');
    console.log('Secret de session : variable SECRET_KEY (' + AUTH_SECRET.length + ' octets)');
  } else {
    let s = (await getSetting('auth_secret')) || '';
    if (!s) {
      s = crypto.randomBytes(48).toString('hex');
      await setSetting('auth_secret', s);
      console.log('Secret de session généré et enregistré en base (SECRET_KEY non définie) — les sessions ne dépendent plus du mot de passe admin.');
    }
    AUTH_SECRET = Buffer.from(s, 'utf8');
  }
}
// ---------- v5.4 : bootstrap des comptes — l'admin est créé au premier démarrage avec les identifiants résolus (ADMIN_USER / mot de passe généré ou ADMIN_PASS) ----------
async function bootstrapUsers() {
  try {
    const nu = await one('SELECT COUNT(*) n FROM users');
    if (!nu || !nu.n) {
      await run('INSERT INTO users(username,pass,role,perms,active,created) VALUES(?,?,?,?,1,?)', ADMIN_USER, hashPass(ADMIN_PASS), 'admin', '["all"]', tsStr(new Date()));
      console.log('Compte administrateur créé : ' + ADMIN_USER + ' (mot de passe : ADMIN_PASS ou généré au premier démarrage)');
    }
    const na = await one("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1");
    if (!na || !na.n) { await run("UPDATE users SET active=1 WHERE role='admin'"); console.warn('Aucun admin actif : comptes administrateur réactivés automatiquement.'); }
  } catch (e) { console.error('Bootstrap utilisateurs : ' + e.message); }
}

// ---------- cache Redis optionnel (accélère le dashboard n8n ; la persistance reste en SQL) ----------
let RC = null;
if (env.REDIS_URL) {
  try { const { createClient } = await import('redis'); RC = createClient({ url: env.REDIS_URL }); RC.on('error', () => {}); await RC.connect(); console.log('Redis connecté : ' + env.REDIS_URL); }
  catch (e) { console.warn('Redis non disponible : ' + e.message); RC = null; }
}
const TTL = Math.max(5, parseInt(env.REDIS_TTL, 10) || 30);
// Cache mémoire + stale-while-revalidate : dès qu'une valeur (même périmée) existe, elle est servie
// instantanément et rafraîchie en arrière-plan — plus d'attente devant n8n, tout reste fluide
const MC = new Map();
const cached = async (key, ttl, fn) => {
  const h = MC.get(key);
  if (h && h.e > Date.now()) return h.v;
  const load = async () => {
    let v;
    if (!RC) v = await fn();
    else {
      try { const r = await RC.get(key); if (r) v = JSON.parse(r); } catch {}
      if (v === undefined) { v = await fn(); try { await RC.set(key, JSON.stringify(v), { EX: ttl }); } catch {} }
    }
    MC.set(key, { v, e: Date.now() + ttl * 1000 });
    if (MC.size > 300) MC.delete(MC.keys().next().value);
    return v;
  };
  if (h) {
    if (h.busy) return h.v; // rafraîchissement déjà en cours : servir la valeur existante
    h.busy = true;
    load().catch(() => {}).finally(() => { const c = MC.get(key); if (c) c.busy = false; });
    return h.v;
  }
  return load();
};

// ---------- webhook sortant CRM -> n8n ----------
const post = async body => { try { const r = await fetch(HOOK, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(10000), ...DISPATCH }); return r.ok ? 'ok' : 'erreur ' + r.status; } catch { return 'échec'; } };
const emit = async (event, data) => {
  try {
    const body = JSON.stringify({ event, data, at: new Date().toISOString() });
    const st = HOOK ? await post(body) : 'non configuré';
    await run('INSERT INTO webhook_log(event,status,payload) VALUES(?,?,?)', event, st, body);
    const m = await one('SELECT MAX(id) m FROM webhook_log');
    if (m && m.m > 500) await run('DELETE FROM webhook_log WHERE id < ?', m.m - 500);
  } catch (e) { console.error('webhook_log : ' + e.message); }
};
const act = async (cid, type, text) => { if (cid) await run('INSERT INTO activities(contact_id,type,text) VALUES(?,?,?)', cid, type, text); };
// Journal d'actions : alimente l'historique complet de la fiche contact
const audit = (contact_id, entity, entity_id, action, detail) => run('INSERT INTO audit_log(contact_id,entity,entity_id,action,detail) VALUES(?,?,?,?,?)', contact_id, entity, entity_id, action, String(detail || '').slice(0, 200));

// ---------- v5.17 : journal des erreurs système ----------
// Chaque anomalie (serveur, intégrations WhatsApp / email / n8n, navigateur) est enregistrée en base
// puis consultable dans l'onglet « Journal des erreurs » (admin) — pour comprendre POURQUOI une
// erreur s'est produite sans avoir à ouvrir les logs du conteneur. Fire-and-forget : ne jamais
// laisser le journal faire échouer une requête.
const logSys = async (level, source, msg, detail, path, who) => {
  try {
    await run('INSERT INTO sys_log(ts,level,source,msg,detail,path,who) VALUES(?,?,?,?,?,?,?)', tsStr(new Date()), level === 'warn' ? 'warn' : 'error', String(source || 'serveur').slice(0, 40), String(msg || 'Erreur inconnue').slice(0, 600), String(detail || '').slice(0, 4000), String(path || '').slice(0, 250), String(who || '').slice(0, 120));
    const m = await one('SELECT MAX(id) m FROM sys_log');
    if (m && m.m > 1000) await run('DELETE FROM sys_log WHERE id <= ?', m.m - 700); // garde ~700 dernières entrées
  } catch {}
};
const hookToken = async () => { let t = await getSetting('contact_hook_token'); if (!t) { t = crypto.randomBytes(16).toString('hex'); await setSetting('contact_hook_token', t); } return t; };
// Token du webhook ALERTES : les workflows n8n poussent leurs alertes via /api/hooks/alerts/<token> (affiché dans Paramètres)
const alertToken = async () => { let t = await getSetting('alert_hook_token'); if (!t) { t = crypto.randomBytes(16).toString('hex'); await setSetting('alert_hook_token', t); } return t; };
// v5.16 : token du webhook WhatsApp entrant (WAHA → CRM)
const wahaToken = async () => { let t = await getSetting('waha_hook_token'); if (!t) { t = crypto.randomBytes(16).toString('hex'); await setSetting('waha_hook_token', t); } return t; };
// v5.26 : token du webhook AGENDA — le chatbot consulte les disponibilités et prend des RDV via /api/hooks/cal/<token>
const calToken = async () => { let t = await getSetting('cal_hook_token'); if (!t) { t = crypto.randomBytes(16).toString('hex'); await setSetting('cal_hook_token', t); } return t; };
const origin0 = () => (env.PUBLIC_URL || '').replace(/\/+$/, '') || 'http://localhost:' + PORT;
// v5.24 : secrets (clé API, mot de passe admin, secret de session) résolus ICI — la base est ouverte
// et tous les utilitaires (getSetting, logSys, hashPass) sont définis ; AVANT la création des comptes
// et le démarrage du serveur. Aucune requête ne peut être servie avec des identifiants par défaut.
await resolveSecrets();
await bootstrapUsers();

// ---------- v5.24 : mode licence simple (OPTIONNEL, désactivé par défaut) ----------
// Pour vendre des installations par client : LICENSE_REQUIRED=1 active le contrôle. Clé au format
// « CLIENT.EXPIRIE(YYYYMMDD).SIGNATURE » où SIGNATURE = HMAC-SHA256(LICENSE_SECRET, 'CLIENT.EXPIRIE')
// en hexadécimal — le vendeur génère les clés, chaque installation vérifie la sienne au démarrage.
// Sans LICENSE_REQUIRED=1, aucune licence n'est exigée (comportement inchangé).
const LICENSE_REQUIRED = env.LICENSE_REQUIRED === '1' || env.LICENSE_REQUIRED === 'true';
const LICENSE_SECRET = env.LICENSE_SECRET || '';
const licenceCheck = () => {
  const k = String(env.LICENSE_KEY || '').trim();
  if (!LICENSE_REQUIRED) return { active: false, state: 'mode licence désactivé (LICENSE_REQUIRED non défini)' };
  const parts = k.split('.');
  if (!LICENSE_SECRET || parts.length !== 3) return { active: false, state: 'LICENSE_KEY ou LICENSE_SECRET absente' };
  const [client, expiry, sig] = parts;
  let sigOk = false;
  try { sigOk = crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(crypto.createHmac('sha256', LICENSE_SECRET).update(client + '.' + expiry).digest('hex'), 'hex')); } catch {}
  if (!sigOk) return { active: false, state: 'signature de licence invalide' };
  const expMs = Date.parse(expiry.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3T23:59:59Z'));
  if (isNaN(expMs) || expMs < Date.now()) return { active: false, state: 'licence expirée le ' + expiry };
  return { active: true, state: 'licence valide — client ' + client + ', expire le ' + expiry };
};
const LIC = licenceCheck();
console.log('Licence : ' + LIC.state);
if (LICENSE_REQUIRED && !LIC.active) { console.error('Licence absente, invalide ou expirée — démarrage refusé (LICENSE_REQUIRED=1). Corrigez LICENSE_KEY puis redéployez.'); process.exit(1); }
const wahaHeaders = () => { const h = { 'content-type': 'application/json' }; if (WAHA_KEY) h['x-api-key'] = WAHA_KEY; return h; };
// v5.24 : outils WhatsApp extraits dans src/wahatools.mjs
import { wahaChatId, digitsOf, waMsgNorm, persTxt, multipartParts } from './src/wahatools.mjs';
// retrouve un contact via les 8 derniers chiffres du numéro (téléphone ou WhatsApp)
const contactByPhone = async num => {
  const d = digitsOf(num);
  if (d.length < 6) return null;
  const suf = d.slice(-8);
  const ctClean = "replace(replace(replace(replace(replace(coalesce(phone,'')||coalesce(whatsapp,''),' ',''),'-',''),'+',''),'(',''),')','')";
  const r2 = await all('SELECT id,name FROM contacts WHERE ' + ctClean + " LIKE ? ORDER BY id DESC LIMIT 1", '%' + suf);
  return r2[0] || null;
};
// v5.21 : envoi de texte WhatsApp partagé (envoi unitaire + envois groupés) — wa_msgs rempli dans les deux cas
const waSendText = async (chat, text, who) => {
  // v5.24 : API officielle WhatsApp Business Cloud (activée par WA_CHANNEL=cloud) — structure prête,
  // recommandée pour un usage professionnel ; WAHA reste le canal par défaut (voir avertissement Paramètres).
  if (WA_CHANNEL === 'cloud') {
    if (!WA_CLOUD_TOKEN || !WA_CLOUD_PHONE_ID) {
      await run('INSERT INTO wa_msgs(chat,dir,body,who,status,err,created) VALUES(?,?,?,?,?,?,?)', chat, 'out', text, who, 'error', 'Variables WA_CLOUD_TOKEN / WA_CLOUD_PHONE_ID manquantes', tsStr(new Date()));
      return { ok: 0, error: 'Canal WhatsApp « cloud » activé mais WA_CLOUD_TOKEN ou WA_CLOUD_PHONE_ID manquant dans Coolify.', detail: 'config cloud incomplète', status: 500 };
    }
    const to0 = String(chat).split('@')[0].replace(/^\+/, '');
    let r0, t2 = '';
    try {
      r0 = await fetch(WA_CLOUD_API + '/' + WA_CLOUD_PHONE_ID + '/messages', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + WA_CLOUD_TOKEN }, body: JSON.stringify({ messaging_product: 'whatsapp', to: to0, type: 'text', text: { body: text } }), signal: AbortSignal.timeout(45000), ...DISPATCH });
      t2 = await r0.text();
    } catch (e0) {
      const cz = String((e0.cause && e0.cause.code) || e0.message).slice(0, 200);
      await run('INSERT INTO wa_msgs(chat,dir,body,who,status,err,created) VALUES(?,?,?,?,?,?,?)', chat, 'out', text, who, 'error', cz, tsStr(new Date()));
      return { ok: 0, error: 'API WhatsApp Cloud injoignable (' + cz + ').', detail: cz, status: 502 };
    }
    let j2; try { j2 = JSON.parse(t2); } catch { j2 = {}; }
    if (!r0.ok || (j2 && j2.error)) {
      const er = String((j2 && j2.error && j2.error.message) || 'Cloud ' + r0.status).slice(0, 220);
      await run('INSERT INTO wa_msgs(chat,dir,body,who,status,err,created) VALUES(?,?,?,?,?,?,?)', chat, 'out', text, who, 'error', er, tsStr(new Date()));
      return { ok: 0, error: 'WhatsApp Cloud a refusé (' + er + ') — vérifiez WA_CLOUD_TOKEN et WA_CLOUD_PHONE_ID.', detail: er, status: r0.status };
    }
    const mid0 = String((j2 && j2.messages && j2.messages[0] && j2.messages[0].id) || '') || null;
    const ins0 = await run('INSERT INTO wa_msgs(chat,dir,body,who,status,mid,created) VALUES(?,?,?,?,?,?,?)', chat, 'out', text, who, 'ok', mid0, tsStr(new Date()));
    return { ok: 1, id: Number(ins0.lastInsertRowid) || null };
  }
  const x = await fetch(WAHA_URL + '/api/sendText', { method: 'POST', headers: wahaHeaders(), body: JSON.stringify({ chatId: chat, text, session: WAHA_SESSION }), signal: AbortSignal.timeout(45000), ...DISPATCH });
  const t2 = await x.text();
  let j2; try { j2 = JSON.parse(t2); } catch { j2 = {}; }
  if (!x.ok) {
    const er = String(j2.message || j2.error || ('WAHA ' + x.status)).slice(0, 220);
    await run('INSERT INTO wa_msgs(chat,dir,body,who,status,err,created) VALUES(?,?,?,?,?,?,?)', chat, 'out', text, who, 'error', er, tsStr(new Date()));
    return { ok: 0, error: 'WAHA a refusé (' + er + ') — vérifiez la session WhatsApp (QR scanné) dans le dashboard WAHA.', detail: er, status: x.status };
  }
  const ins = await run('INSERT INTO wa_msgs(chat,dir,body,who,status,created) VALUES(?,?,?,?,?,?)', chat, 'out', text, who, 'ok', tsStr(new Date()));
  return { ok: 1, id: Number(ins.lastInsertRowid) || null };
};
// v5.19 : l'API messages/chats de WAHA répond-elle ? (null = inconnu · true = oui · false = store désactivé)
let wahaStoreOk = null;
// v5.18 : conversations renvoyées par WAHA, normalisées — servies du cache 30 s (stale-while-revalidate)
// pour que l'onglet WhatsApp ne bloque plus plusieurs secondes à chaque ouverture ou sondage
const wahaChatsRaw = async () => {
  try {
    const x = await fetch(WAHA_URL + '/api/' + encodeURIComponent(WAHA_SESSION) + '/chats?limit=100&offset=0', { headers: wahaHeaders(), signal: AbortSignal.timeout(6000), ...DISPATCH });
    if (!x.ok) { if (x.status === 404) wahaStoreOk = false; return []; }
    wahaStoreOk = true;
    const arr = await x.json().catch(() => []);
    const out = [];
    for (const c of (Array.isArray(arr) ? arr : []).slice(0, 150)) {
      const cid = typeof c.id === 'object' && c.id ? (c.id._serialized || c.id.id || c.id.user || '') : String(c.id || '');
      if (!cid) continue;
      const lm = c.lastMessage || {};
      let pvT = Number(lm.timestamp || lm.messageTimestamp || 0);
      if (pvT > 0 && pvT < 1e12) pvT *= 1000;
      if (!pvT && lm.createdAt) pvT = Date.parse(lm.createdAt) || 0;
      out.push({ chat: cid, name: c.name || (c.contact && c.contact.pushname) || c.pushname || '', pv: String(lm.body || '').slice(0, 120), pvTs: pvT || 0 });
    }
    return out;
  } catch { return []; }
};
// v5.19 : récupération directe des messages d'une conversation depuis WAHA (API store) — la lecture
// des réponses ne dépend plus du webhook WHATSAPP_HOOK_URL ; essai API récente puis ancienne API
const wahaMsgsRaw = async chat => {
  const enc = encodeURIComponent(chat);
  const urls = ['/api/' + encodeURIComponent(WAHA_SESSION) + '/chats/' + enc + '/messages?limit=100&offset=0', '/api/' + encodeURIComponent(WAHA_SESSION) + '/messages?chatId=' + enc + '&limit=100&offset=0&session=' + encodeURIComponent(WAHA_SESSION)];
  for (const u of urls) {
    try {
      const x = await fetch(WAHA_URL + u, { headers: wahaHeaders(), signal: AbortSignal.timeout(6000), ...DISPATCH });
      if (!x.ok) { if (x.status === 404) wahaStoreOk = false; continue; }
      const arr = await x.json().catch(() => null);
      if (Array.isArray(arr)) { wahaStoreOk = true; return arr; }
    } catch {}
  }
  return null;
};
// fusionne les messages WAHA dans l'historique local (dédupliqués par mid) — notifie les réponses fraîches
const waSyncChat = async chat => {
  if (!WAHA_URL || !chat) return 0;
  const raw = await cached('waha:msg:' + WAHA_SESSION + ':' + chat, 6, () => wahaMsgsRaw(chat));
  if (!raw || !raw.length) return 0;
  const msgs = raw.map(waMsgNorm).filter(Boolean).sort((x, y) => (x.ts < y.ts ? -1 : 1));
  if (!msgs.length) return 0;
  const known = new Set((await all('SELECT mid FROM wa_msgs WHERE chat=? AND mid IS NOT NULL ORDER BY id DESC LIMIT 500', chat)).map(x => x.mid));
  let added = 0;
  for (const m of msgs) {
    if (known.has(m.mid)) continue;
    try { await run('INSERT INTO wa_msgs(chat,dir,body,who,status,mid,fname,created) VALUES(?,?,?,?,?,?,?,?)', chat, m.dir, m.body, m.who, 'ok', m.mid, m.fname || null, m.ts); added++; } catch {}
  }
  // notification + activité pour les réponses récupérées fraîchement (moins de 15 min, jamais vues)
  if (added) {
    const c = await contactByPhone(chat);
    for (const m of msgs) {
      if (m.dir !== 'in') continue;
      const age = Date.now() - new Date(m.ts.replace(' ', 'T') + 'Z').getTime();
      if (age > 15 * 60000 || age < -60000) continue;
      await notify({ contact_id: c ? c.id : null, source: 'waha', type: 'whatsapp', severity: 'info', title: 'WhatsApp — ' + (m.who || (c && c.name) || chat.split('@')[0]), message: m.body.slice(0, 300), meta: { chat }, dedupe: 'wahapull:' + m.mid });
      if (c) await act(c.id, 'whatsapp', 'Message WhatsApp reçu : ' + m.body.slice(0, 120));
    }
  }
  return added;
};
// v5.20 : synchronisation en tâche de fond des conversations les plus actives — les messages reçus
// arrivent dans la liste, les badges et les notifications même sans webhook, sans rien ouvrir
let _waSyncBusy = false;
const waSyncAll = async () => {
  if (WA_SEND_ONLY) return 0; // v5.26 : mode envoi seul — aucune lecture des conversations
  if (!WAHA_URL || _waSyncBusy) return 0;
  _waSyncBusy = true;
  try {
    const rows = await all('SELECT chat, MAX(id) mx FROM wa_msgs GROUP BY chat ORDER BY mx DESC LIMIT 60');
    const chats = rows.map(x => x.chat);
    try { for (const c of (await cached('waha:ch:' + WAHA_SESSION, 30, wahaChatsRaw)) || []) if (!chats.includes(c.chat)) chats.push(c.chat); } catch {}
    let n = 0;
    for (const c of chats.slice(0, 20)) { try { n += await waSyncChat(c); } catch {} }
    return n;
  } finally { _waSyncBusy = false; }
};
// v4.6 : normalise une date venue d'une feuille Google Sheets / CSV (« 12/05/2024 » → « 2024-05-12 »)
const nDate = v => {
  const s = String(v).trim();
  let m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) { let y = m[3]; if (y.length === 2) y = '20' + y; return y + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'); }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0') : s.slice(0, 30);
};

// ---------- client n8n ----------
const n8nErr = (m, code = 502) => Object.assign(new Error(m), { code });
const n8n = async (path, params = {}) => {
  if (!N8N_BASE || !N8N_KEY) throw n8nErr('n8n non configuré : définis N8N_URL et N8N_API_KEY dans Coolify', 400);
  const u = new URL(N8N_BASE + '/api/v1' + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  let r;
  try { r = await fetch(u, { headers: { 'X-N8N-API-KEY': N8N_KEY, accept: 'application/json' }, signal: AbortSignal.timeout(45000), ...DISPATCH }); }
  catch (e) { throw n8nErr('n8n injoignable (' + (e.cause?.code || e.message) + ')'); }
  const t = await r.text();
  if (!r.ok) throw n8nErr('n8n ' + r.status + ' — ' + t.slice(0, 180));
  try { return JSON.parse(t); } catch { throw n8nErr('Réponse n8n invalide'); }
};
const pages = async (path, params, max = 1000) => {
  const out = []; let cursor;
  do { const j = await n8n(path, { ...params, cursor }); out.push(...(j.data || [])); cursor = j.nextCursor; } while (cursor && out.length < max);
  return out;
};
const unflat = s => {
  try {
    const a = JSON.parse(s); if (!Array.isArray(a)) return a;
    const seen = new Map();
    const rev = i => {
      if (seen.has(i)) return seen.get(i);
      const v = a[i];
      if (v && typeof v === 'object') { const o = Array.isArray(v) ? [] : {}; seen.set(i, o); for (const k in v) { const x = v[k]; o[k] = typeof x === 'string' ? rev(+x) : x; } return o; }
      return v;
    };
    return rev(0);
  } catch { return null; }
};
const runData = ex => { let d = ex.data; if (typeof d === 'string') d = unflat(d); return d?.resultData?.runData || null; };
const execError = ex => { let d = ex.data; if (typeof d === 'string') d = unflat(d); const e = d?.resultData?.error; return e ? (e.message || String(e)) : null; };
const nodeItems = (rd, node) => { const out = []; for (const r of rd?.[node] || []) for (const br of r?.data?.main || []) for (const it of br || []) out.push(it?.json ?? {}); return out; };
const status = ex => ex.status || (ex.finished ? 'success' : 'error');
const meta = ex => ({ id: ex.id, workflowId: ex.workflowId, status: status(ex), mode: ex.mode, startedAt: ex.startedAt, stoppedAt: ex.stoppedAt, ms: ex.stoppedAt && ex.startedAt ? new Date(ex.stoppedAt) - new Date(ex.startedAt) : null });
const flat = (o, pfx = '', m = {}) => { for (const k in o) { const v = o[k]; const p = pfx ? pfx + '.' + k : k; if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, p, m); else if (Array.isArray(v)) m[p] = v.length ? flat(v[0], p + '[]', {}) && v.length + ' élément(s)' : '[]'; else m[p] = v; } return m; };
const show = v => (v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : v);
const day = d => (d ? new Date(d).toISOString().slice(0, 10) : '');
const lastDays = n => { const o = []; for (let i = n - 1; i >= 0; i--) o.push(new Date(Date.now() - i * 864e5).toISOString().slice(0, 10)); return o; };

const overview = async () => {
  const [wf, ex] = await Promise.all([pages('/workflows', { limit: 250 }, 250), pages('/executions', { limit: 250 }, 300)]);
  const S = {}; const D = Object.fromEntries(lastDays(14).map(d => [d, { d, ok: 0, err: 0 }]));
  for (const x of ex) {
    const w = (S[x.workflowId] ||= { total: 0, success: 0, error: 0, last: null, lastStatus: null, ms: 0, n: 0 });
    const st = status(x); w.total++;
    if (st === 'success') w.success++; else if (['error', 'crashed', 'failed'].includes(st)) w.error++;
    if (!w.last) { w.last = x.startedAt; w.lastStatus = st; }
    const m = meta(x); if (m.ms != null) { w.ms += m.ms; w.n++; }
    const dd = D[day(x.startedAt)]; if (dd) { if (st === 'success') dd.ok++; else if (['error', 'crashed', 'failed'].includes(st)) dd.err++; }
  }
  const workflows = wf.map(w => { const s = S[w.id] || { total: 0, success: 0, error: 0 }; return { id: w.id, name: w.name, active: !!w.active, tags: (w.tags || []).map(t => t.name), updatedAt: w.updatedAt, ...s, avgMs: s.n ? Math.round(s.ms / s.n) : null }; });
  workflows.sort((a, b) => (b.active - a.active) || String(b.last || '').localeCompare(String(a.last || '')));
  return { workflows, days: Object.values(D), executions: ex.length, host: N8N_BASE.replace(/^https?:\/\//, '') };
};

const schema = async wid => {
  const ex = (await n8n('/executions', { workflowId: wid, includeData: 'true', limit: 8 })).data || [];
  const nodes = {};
  for (const x of ex) {
    const rd = runData(x); if (!rd) continue;
    for (const name of Object.keys(rd)) {
      const items = nodeItems(rd, name); const n = (nodes[name] ||= { count: 0, paths: {} });
      n.count = Math.max(n.count, items.length);
      for (const it of items.slice(0, 25)) { const f = flat(it); for (const p of Object.keys(f)) { if (Object.keys(n.paths).length > 250 && !(p in n.paths)) continue; if (!(p in n.paths) || n.paths[p] === '') n.paths[p] = show(f[p]); } }
    }
  }
  for (const n of Object.values(nodes)) n.paths = Object.entries(n.paths).map(([path, sample]) => ({ path, sample: String(sample).slice(0, 80) }));
  return { nodes, sampled: ex.length };
};

// Nombre d'éléments détectés pour chaque node du workflow (dernières exécutions avec données)
const nodeStats = async wid => {
  const ex = (await n8n('/executions', { workflowId: wid, includeData: 'true', limit: 12 })).data || [];
  const nodes = {};
  for (const x of ex) {
    const rd = runData(x); if (!rd) continue;
    for (const name of Object.keys(rd)) {
      const items = nodeItems(rd, name);
      const n = (nodes[name] ||= { count: items.length, runs: 0, max: 0, sum: 0, errors: 0, lastError: null });
      n.runs++; n.count = items.length; n.max = Math.max(n.max, items.length); n.sum += items.length;
      const err = (rd[name].find(e2 => e2.error) || {}).error;
      if (err) { n.errors++; if (!n.lastError) n.lastError = err.message || String(err); }
    }
  }
  const list = Object.entries(nodes).map(([name, n]) => ({ name, count: n.count, runs: n.runs, max: n.max, avg: n.runs ? Math.round(n.sum / n.runs * 10) / 10 : 0, errors: n.errors, lastError: n.lastError })).sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name));
  return { nodes: list, sampled: ex.length };
};

// Résumé rapide d'un workflow pour le choix de suivi : compteurs + output de la dernière exécution réussie
// Les 2 appels n8n partent en parallèle (Promise.allSettled) et la donnée lourde (includeData) est limitée à 2 exécutions
const wfSummary = async wid => {
  const ov = await cached('n8n:ov:' + N8N_BASE, TTL, overview);
  const w = (ov.workflows || []).find(x => String(x.id) === String(wid)) || {};
  const [exsR, wdR] = await Promise.allSettled([
    n8n('/executions', { workflowId: wid, limit: 10 }),
    n8n('/executions', { workflowId: wid, includeData: 'true', limit: 2 })
  ]);
  const exs = exsR.status === 'fulfilled' ? exsR.value.data || [] : [];
  const withData = wdR.status === 'fulfilled' ? wdR.value.data || [] : [];
  const last = withData.find(x => status(x) === 'success') || withData[0] || null;
  let output = null;
  if (last) {
    const rd = runData(last);
    if (rd) {
      let node = null, items = [];
      for (const name of Object.keys(rd)) { const it = nodeItems(rd, name); if (it.length) { node = name; items = it; } }
      const fields = {};
      for (const it of items.slice(0, 25)) { const f = flat(it); for (const p of Object.keys(f)) { if (Object.keys(fields).length >= 40 && !(p in fields)) continue; if (!(p in fields) || fields[p] === '') fields[p] = show(f[p]); } }
      const topPaths = Object.keys(fields).slice(0, 6);
      output = {
        node, executionId: last.id, status: status(last), startedAt: last.startedAt, error: execError(last), count: items.length,
        fields: Object.entries(fields).slice(0, 40).map(([path, sample]) => ({ path, sample: String(sample).slice(0, 60) })),
        rows: items.slice(0, 5).map(it => { const f2 = flat(it); const o2 = {}; for (const p of topPaths) o2[p] = String(show(f2[p])).slice(0, 60); return o2; })
      };
    }
  }
  return { workflow: { id: String(w.id ?? wid), name: w.name || '', active: !!w.active }, total: w.total || 0, success: w.success || 0, errors: w.error || 0, avgMs: w.avgMs ?? null, last: w.last || null, executions: exs.slice(0, 10).map(meta), output };
};

// Sortie (output) du workflow : dernière exécution réussie, liste des nœuds producteurs + lignes aplaties lisibles
// Affichée sur le tableau de bord du workflow et sur l'onglet de suivi — « je veux voir la sortie, pas que les exécutions »
const wfOutput = async (wid, nodeWanted) => {
  const ex = (await n8n('/executions', { workflowId: wid, includeData: 'true', limit: 5 })).data || [];
  const last = ex.find(x => status(x) === 'success') || ex[0] || null;
  if (!last) return { execution: null };
  const rd = runData(last);
  const nodes = rd ? Object.keys(rd).map(name => { const it = nodeItems(rd, name); const err = (rd[name].find(x2 => x2.error) || {}).error; return { name, count: it.length, error: err ? String(err.message || err).slice(0, 160) : null }; }) : [];
  let node = (nodeWanted && nodes.some(n2 => n2.name === nodeWanted)) ? nodeWanted : null;
  if (!node) for (const n2 of nodes) if (n2.count > 0) node = n2.name; // le DERNIER nœud producteur = sortie finale du workflow
  const items = node ? nodeItems(rd, node) : [];
  const flatItems = items.slice(0, 60).map(it => flat(it));
  const keys = [];
  for (const f of flatItems) { for (const k of Object.keys(f)) { if (keys.length >= 12) break; if (!keys.includes(k)) keys.push(k); } if (keys.length >= 12) break; }
  const rows = flatItems.map(f => keys.map(k => { const v = f[k]; return String(v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 200); }));
  return { execution: { id: last.id, status: status(last), startedAt: last.startedAt, ms: meta(last).ms }, nodes, node, keys, rows, total: items.length, error: execError(last), noData: !rd };
};

const trackerData = async t => {
  const cols = JSON.parse(t.cols || '[]');
  const ex = (await n8n('/executions', { workflowId: t.workflow_id, includeData: 'true', limit: Math.min(100, t.lim || 50) })).data || [];
  const rows = []; const K = { execs: 0, success: 0, error: 0, items: 0 }; const D = Object.fromEntries(lastDays(14).map(d => [d, { d, ok: 0, err: 0 }]));
  for (const x of ex) {
    const m = meta(x), rd = runData(x), items = rd ? nodeItems(rd, t.node) : [];
    K.execs++; K.items += items.length;
    const bad = ['error', 'crashed', 'failed'].includes(m.status);
    if (m.status === 'success') K.success++; else if (bad) K.error++;
    const dd = D[day(m.startedAt)]; if (dd) { if (m.status === 'success') dd.ok++; else if (bad) dd.err++; }
    const base = { id: m.id, at: m.startedAt, st: m.status, ms: m.ms };
    if (t.mode === 'runs') rows.push({ ...base, n: items.length, v: cols.map(c => show(getPath(items[0] || {}, c.path))) });
    else for (const it of items) rows.push({ ...base, v: cols.map(c => show(getPath(it, c.path))) });
  }
  const aggs = cols.map((c, i) => {
    const vals = rows.map(r => r.v[i]);
    if (c.agg === 'sum') return { type: 'sum', value: vals.reduce((a, v) => a + (parseFloat(v) || 0), 0) };
    if (c.agg === 'avg') { const n = vals.map(parseFloat).filter(x => !isNaN(x)); return { type: 'avg', value: n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0 }; }
    if (c.agg === 'count') return { type: 'count', value: vals.filter(v => v !== '').length };
    if (c.agg === 'group') { const g = {}; for (const v of vals) if (v !== '') g[v] = (g[v] || 0) + 1; return { type: 'group', values: Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 8) }; }
    return null;
  });
  return { kpis: K, cols, rows: rows.slice(0, 3000), total: rows.length, aggs, days: Object.values(D) };
};
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : (/^\[\d+\]$/.test(k) ? a[+k.slice(1, -1)] : a[k])), o);

// Liste courte des workflows (choix de suivi) — partagée entre la route et le préchauffage du cache
const workflowsList = async () => (await pages('/workflows', { limit: 250 }, 1000)).map(w => ({ id: w.id, name: w.name, active: !!w.active })).sort((a, c) => a.name.localeCompare(c.name));

// Conservation des statistiques d'exécution et des résultats du node (archivage en base)
const saveSnapshot = async (t, d) => {
  await run('INSERT INTO tracker_snapshots(tracker_id,kpis,days,aggs,cols,rows,total) VALUES(?,?,?,?,?,?,?)', t.id, JSON.stringify(d.kpis), JSON.stringify(d.days), JSON.stringify(d.aggs), JSON.stringify(d.cols), JSON.stringify(d.rows.slice(0, 500)), d.total);
  const m = await one('SELECT MAX(id) m FROM tracker_snapshots WHERE tracker_id=?', t.id);
  if (m) await run('DELETE FROM tracker_snapshots WHERE tracker_id=? AND id < ?', t.id, m.m - 40);
};
const snapAge = s => s ? Date.now() - new Date(String(s).includes('T') ? s : String(s).replace(' ', 'T') + 'Z').getTime() : Infinity;
const TB = new Set(); // rafraîchissements de suivis déjà en cours (anti-doublons)

// ---------- alertes & notifications ----------
const todayStr = () => new Date().toISOString().slice(0, 10);
const addDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const notify = async a => {
  if (a.dedupe) { const ex = await one('SELECT id FROM alerts WHERE dedupe=? AND status != ?', a.dedupe, 'resolved'); if (ex) return null; }
  const d = await insert('alerts', { contact_id: a.contact_id || null, source: a.source || 'system', type: a.type || 'info', severity: a.severity || 'info', title: a.title, message: a.message || '', meta: JSON.stringify(a.meta || {}), dedupe: a.dedupe || null, status: 'unread' });
  emit('alert.created', d);
  sendPush(d.title, (d.message || '').slice(0, 200), null, '/#alerts', 'alertes').catch(() => {}); // v5.25/28 : push « nouvelle alerte » (si l'utilisateur l'a choisie)
  return d;
};
// Détection automatique : tâches à échéance, contrats qui expirent, retards de paiement
const scanAlerts = async () => {
  const T = todayStr(), until = addDays(ALERT_DAYS);
  for (const t of await all('SELECT id,contact_id,title,due FROM tasks WHERE done=0 AND due IS NOT NULL AND due<=?', T))
    await notify({ contact_id: t.contact_id, source: 'system', type: 'task', severity: 'warning', title: 'Tâche à échéance : ' + t.title, message: 'Prévue le ' + t.due, meta: { task_id: t.id }, dedupe: 'task:' + t.id + ':' + t.due });
  for (const c of await all("SELECT id,contact_id,name,expiry FROM contracts WHERE status='actif' AND expiry IS NOT NULL AND expiry<=?", until)) {
    const exp = c.expiry <= T;
    await notify({ contact_id: c.contact_id, source: 'system', type: 'contract', severity: exp ? 'critical' : 'warning', title: (exp ? 'Contrat expiré : ' : 'Contrat à expiration : ') + c.name, message: 'Échéance ' + c.expiry, meta: { contract_id: c.id }, dedupe: 'contract:' + c.id + ':' + c.expiry });
  }
  for (const p of await all("SELECT id,contact_id,label,amount,due FROM payments WHERE status NOT IN ('payé','annulé') AND due IS NOT NULL AND due<?", T))
    await notify({ contact_id: p.contact_id, source: 'system', type: 'payment', severity: 'critical', title: 'Retard de paiement : ' + p.label, message: 'Échéance dépassée depuis le ' + p.due, meta: { payment_id: p.id }, dedupe: 'payment:' + p.id + ':' + p.due });
};
let lastScan = 0;
const maybeScan = async () => { if (Date.now() - lastScan < 60000) return; lastScan = Date.now(); try { await scanAlerts(); } catch (e) { console.error('scanAlerts : ' + e.message); } try { await runReminders(); } catch (e) { console.error('runReminders : ' + e.message); } };
const unreadCount = async () => (await one('SELECT COUNT(*) n FROM alerts WHERE status=\'unread\'')).n;

// ===== v5.25 : modèles de messages (variables), push VAPID, rappels automatiques 30/15/7 j, signature devis =====
const moneyFmt = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' DA';
const tplRender = (body, v) => String(body || '').replace(/\{(\w+)\}/g, (m0, k0) => (v[k0] !== undefined && v[k0] !== null && String(v[k0]) !== '' ? String(v[k0]) : m0));
// modèles et segment d'exemple créés une seule fois au premier démarrage
const tplSeed = async () => {
  if ((await one('SELECT COUNT(*) n FROM templates')).n) return;
  for (const t of [
    { name: 'Relance de paiement', kind: 'relance', channel: 'both', subject: 'Rappel : votre règlement du {echeance}', body: 'Bonjour {prenom},\n\nNous vous rappelons que le règlement de {montant} ({objet}) était prévu le {echeance}.\nMerci de nous confirmer le paiement, ou contactez-nous en cas de difficulté.\n\nCordialement,\n{entreprise}' },
    { name: 'Message de bienvenue', kind: 'bienvenue', channel: 'both', subject: 'Bienvenue chez {entreprise} !', body: 'Bonjour {prenom},\n\nBienvenue chez {entreprise} ! Nous sommes ravis de vous accompagner.\nNotre équipe reste disponible pour toute question sur vos contrats et vos échéances.\n\nCordialement,\n{entreprise}' },
    { name: 'Rappel de renouvellement', kind: 'renouvellement', channel: 'both', subject: 'Votre contrat « {contrat} » arrive à échéance le {echeance}', body: 'Bonjour {prenom},\n\nVotre contrat « {contrat} » arrive à échéance le {echeance}.\nPour rester couvert sans interruption, répondez à ce message : nous préparons le renouvellement.\n\nCordialement,\n{entreprise}' },
  ]) await insert('templates', { ...t, created: tsStr(new Date()) });
};
const segSeed = async () => {
  if ((await one('SELECT COUNT(*) n FROM segments')).n) return;
  await insert('segments', { name: 'Clients auto expirant ce mois-ci', filt: JSON.stringify({ exp: 30 }), creator: 'système', created: tsStr(new Date()) });
};
// Notifications push (Web Push VAPID, sans dépendance) : message vide — le service worker
// va chercher le dernier titre/texte dans /api/push/latest puis affiche la notification.
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uS = str => b64u(Buffer.from(String(str)));
const b64uD = s => { let x = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (x.length % 4) x += '='; return Buffer.from(x, 'base64'); };
// ===== v5.30.1 : chiffrement du payload Web Push (RFC 8291 + RFC 8188 « aes128gcm »), sans dépendance =====
// Les constantes de dérivation ont été validées contre deux implémentations de référence (web-push node,
// http_ece python) dans les deux sens : leur chiffré se déchiffre avec ce code et réciproquement.
const hkdf = (salt, ikm, info, len) => {
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  const chunks = [];
  let t = Buffer.alloc(0), i = 1;
  while (Buffer.concat(chunks).length < len) {
    t = crypto.createHmac('sha256', prk).update(Buffer.concat([t, info, Buffer.from([i++])])).digest();
    chunks.push(t);
  }
  return Buffer.concat(chunks).slice(0, len);
};
const pushEncrypt = (payload, p256dh, auth) => {
  const as = crypto.createECDH('prime256v1');
  as.generateKeys();
  const asPub = as.getPublicKey();
  const shared = as.computeSecret(b64uD(p256dh));
  const ikm = hkdf(b64uD(auth), shared, Buffer.concat([Buffer.from('WebPush: info\0'), b64uD(p256dh), asPub]), 32);
  const salt = crypto.randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const h = Buffer.alloc(4); h.writeUInt32BE(4096); // rs = 4096 — payloads courts : un seul enregistrement
  const header = Buffer.concat([salt, h, Buffer.from([asPub.length]), asPub]);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce); // RFC 8188 : aucun AAD
  return Buffer.concat([header, c.update(Buffer.concat([payload, Buffer.from([2])])), c.final(), c.getAuthTag()]);
};
const VAPID_SUBJECT = () => env.VAPID_SUBJECT || 'mailto:crm@local';
// v5.30.2 : les variables d'environnement VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY ont PRIORITÉ ABSOLUE —
// push_pub/push_priv de la base sont ignorés dès qu'une clé privée d'environnement existe (sinon le
// navigateur s'abonne avec une clé et les envois sont signés avec une autre → 403 partout).
// La clé privée d'environnement est un scalaire base64url BRUT de 32 octets (pas un JSON) : on construit
// le JWK { kty:'EC', crv:'P-256', d, x, y } avec x = octets 1..32 et y = 33..64 de la clé publique
// (0x04 || x || y). Un JSON JWK (ancien déploiement) reste accepté. Raisons d'échec précises et journalisées.
const jwkOf = (dBuf, pubBuf) => ({ kty: 'EC', crv: 'P-256', d: dBuf.toString('base64url'), x: pubBuf.slice(1, 33).toString('base64url'), y: pubBuf.slice(33, 65).toString('base64url') });
const vapidOf = async () => {
  const ep = String(env.VAPID_PUBLIC_KEY || '').trim(), ed = String(env.VAPID_PRIVATE_KEY || '').trim();
  if (ed) {
    if (ed.startsWith('{')) { // JSON JWK (déploiements anciens) : d obligatoire, x/y optionnels
      let j0 = null;
      try { j0 = JSON.parse(ed); } catch {}
      const d0 = j0 && j0.d ? b64uD(j0.d) : null;
      if (!d0 || d0.length !== 32) throw new Error('VAPID_PRIVATE_KEY (environnement) invalide : JSON sans d exploitable (attendu : scalaire base64url de 32 octets ou JWK {"kty":"EC","crv":"P-256","d":...})');
      if (j0.x && j0.y) return { pub: Buffer.concat([Buffer.from([4]), b64uD(j0.x), b64uD(j0.y)]).toString('base64url'), jwk: j0, fromEnv: true };
      const c0 = crypto.createECDH('prime256v1'); c0.setPrivateKey(d0); // JWK sans x/y : publique dérivée de d
      const pb0 = c0.getPublicKey();
      return { pub: pb0.toString('base64url'), jwk: jwkOf(d0, pb0), fromEnv: true };
    }
    const d1 = b64uD(ed);
    if (d1.length !== 32) throw new Error('VAPID_PRIVATE_KEY (environnement) invalide : attendu un scalaire base64url de 32 octets, reçu ' + d1.length + ' octet(s)');
    let pb1 = null;
    if (ep) {
      pb1 = b64uD(ep);
      if (pb1.length !== 65 || pb1[0] !== 4) throw new Error('VAPID_PUBLIC_KEY (environnement) invalide : attendu 65 octets commençant par 0x04 (P-256 non compressée), reçu ' + pb1.length + ' octet(s)');
      const c1 = crypto.createECDH('prime256v1'); c1.setPrivateKey(d1); // cohérence privée/publique : journalisée, non bloquante
      if (!c1.getPublicKey().equals(pb1)) {
        const w = "la clé privée VAPID_PRIVATE_KEY ne correspond pas à VAPID_PUBLIC_KEY — le service push refusera les envois (403) ; corrigez la paire dans les variables d'environnement";
        try { await run('INSERT INTO sys_log(level,source,msg,detail) VALUES(?,?,?,?)', ['err', 'push', 'paire VAPID incohérente', w]); } catch {}
        console.error('[push] ' + w);
      }
    } else {
      const c2 = crypto.createECDH('prime256v1'); c2.setPrivateKey(d1); // privée seule : publique dérivée
      pb1 = c2.getPublicKey();
    }
    return { pub: pb1.toString('base64url'), jwk: jwkOf(d1, pb1), fromEnv: true };
  }
  if (ep) {
    const w = 'VAPID_PUBLIC_KEY est définie sans VAPID_PRIVATE_KEY : signature impossible — clés stockées en base utilisées';
    try { await run('INSERT INTO sys_log(level,source,msg,detail) VALUES(?,?,?,?)', ['err', 'push', 'VAPID_PRIVATE_KEY absente', w]); } catch {}
    console.error('[push] ' + w);
  }
  // aucune clé privée d'environnement : clés générées une fois et stockées en base
  let pub = await getSetting('push_pub'), priv = await getSetting('push_priv');
  if (!pub || !priv) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    priv = JSON.stringify(await crypto.subtle.exportKey('jwk', kp.privateKey));
    pub = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
    await run("INSERT INTO settings(key,value) VALUES('push_pub',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", pub);
    await run("INSERT INTO settings(key,value) VALUES('push_priv',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", priv);
  }
  return { pub, jwk: JSON.parse(priv), fromEnv: false };
};
// ===== v5.27 : Assistant IA (OpenRouter) — génération du texte des emails et messages WhatsApp =====
// v5.28 : préférences de notifications d'un utilisateur (toutes activées par défaut)
const pushPrefKey = u => 'push_pref_' + String(u || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
const wantPush = async (user, kind) => {
  if (!['echeances', 'taches', 'alertes', 'envois'].includes(kind)) return true;
  let p0 = null; try { p0 = JSON.parse((await getSetting(pushPrefKey(user))) || '{}'); } catch {}
  return !p0 || p0[kind] !== 0;
};
const aiCfgOf = async () => ({
  key: (await getSetting('ai_or_key')) || env.OPENROUTER_KEY || '',
  model: (await getSetting('ai_or_model')) || env.OPENROUTER_MODEL || 'openai/gpt-4o-mini',
  url: ((await getSetting('ai_or_url')) || env.OPENROUTER_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, ''),
});
const aiGenText = async (cfg, kind, ct, note, to) => {
  const infos = [
    ct && ct.prenom ? 'prénom : ' + ct.prenom : '',
    ct && ct.name ? 'nom : ' + ct.name : '',
    ct && ct.company ? 'société : ' + ct.company : '',
    ct && ct.formation ? 'formation : ' + ct.formation : '',
    ct && ct.statut ? 'statut commercial : ' + ct.statut : '',
    ct && ct.email ? 'email : ' + ct.email : '',
    ct && (ct.whatsapp || ct.phone) ? 'téléphone : ' + (ct.whatsapp || ct.phone) : '',
    ct && ct.commentaire ? 'commentaires : ' + ct.commentaire : '',
    ct && ct.notes ? 'notes : ' + ct.notes : '',
  ].filter(Boolean).join(' ; ') || 'inconnu';
  const consigne = String(note || '').trim().slice(0, 600);
  let sys, usr;
  if (kind === 'wa') {
    sys = "Tu es l'assistant rédaction d'un CRM d'assurance. Tu écris des messages WhatsApp courts, naturels et professionnels en français (1 à 3 phrases, 50 mots maximum, 0 à 2 émojis). Réponds UNIQUEMENT par le texte du message, sans guillemets ni explications.";
    usr = 'Rédige un message WhatsApp. Informations du destinataire : ' + infos + '.' + (consigne ? ' Consigne : ' + consigne + '.' : '') + ' Aucune signature.';
  } else {
    sys = 'Tu es l\'assistant rédaction d\'un CRM d\'assurance. Tu écris des emails professionnels, clairs et chaleureux, en français. Réponds UNIQUEMENT par un objet JSON de la forme {"subject":"…","body":"…"} — pas de markdown ni de bloc de code. Le corps fait 80 à 160 mots, en texte brut, sans signature.';
    usr = 'Rédige un email.' + (to ? ' Destinataire(s) saisi(s) : ' + to + '.' : '') + ' Informations du destinataire : ' + infos + '.' + (consigne ? ' Consigne : ' + consigne + '.' : ' Consigne : un message de suivi commercial adapté.');
  }
  let out = '';
  try {
    const ctl = new AbortController();
    const t0 = setTimeout(() => ctl.abort(), 45000);
    const r0 = await fetch(cfg.url + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.key, 'HTTP-Referer': 'https://crm.local', 'X-Title': 'CRM' },
      body: JSON.stringify({ model: cfg.model, messages: [{ role: 'system', content: sys }, { role: 'user', content: usr }], temperature: 0.7 }),
      signal: ctl.signal,
    });
    clearTimeout(t0);
    const j0 = await r0.json().catch(() => ({}));
    if (!r0.ok) return { error: j0 && j0.error && j0.error.message ? String(j0.error.message).slice(0, 300) : 'OpenRouter a répondu ' + r0.status };
    out = String(((j0.choices || [])[0] || {}).message ? (j0.choices[0].message.content || '') : '');
    if (!out.trim()) return { error: 'Réponse vide du modèle ' + cfg.model };
  } catch (e0) {
    return { error: e0 && e0.name === 'AbortError' ? 'Délai dépassé (45 s) — réessayez ou changez de modèle' : 'OpenRouter injoignable : ' + String((e0 && e0.message) || e0).slice(0, 200) };
  }
  if (kind === 'wa') return { body: out.replace(/^["'\s]+|["'\s]+$/g, '').slice(0, 4000) };
  // email : le modèle doit répondre {"subject":"…","body":"…"}
  const txt = out.trim().replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  try {
    const j1 = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
    return { subject: String(j1.subject || '').slice(0, 200), body: String(j1.body || '').slice(0, 20000) };
  } catch {}
  const l0 = txt.split('\n').filter((x) => x.trim());
  return { subject: (l0[0] || 'Sans objet').replace(/^objet\s*:\s*/i, '').slice(0, 200), body: l0.slice(1).join('\n').trim() || txt };
};
const sendPush = async (title, body, toUser, url, kind) => {
  const want = [];
  for (const s0 of (await all('SELECT * FROM push_subs'))) {
    if (toUser && s0.uname !== toUser) continue;
    if (!(await wantPush(toUser || s0.uname, kind || 'alertes'))) continue; // v5.28 : chacun choisit ses notifications
    want.push(s0);
  }
  const subs = want;
  if (!subs.length) return { sent: 0, total: 0, errors: [] };
  await run('INSERT INTO push_queue(uname,title,body,url,created) VALUES(?,?,?,?,?)', toUser || '', String(title || '').slice(0, 120), String(body || '').slice(0, 220), String(url || '').slice(0, 120), tsStr(new Date()));
  const mx = await one('SELECT MAX(id) m FROM push_queue');
  if (mx && mx.m > 200) await run('DELETE FROM push_queue WHERE id <= ?', mx.m - 200);
  let pub, kp;
  try {
    const v0 = await vapidOf();
    pub = v0.pub;
    kp = crypto.createPrivateKey({ key: v0.jwk, format: 'jwk' }); // v5.30.2 : JWK objet normalisé par vapidOf (env ou base)
  } catch (e0) {
    const why = String((e0 && e0.message) || e0).slice(0, 200); // raison exacte : quelle clé, pourquoi
    try { await run('INSERT INTO sys_log(level,source,msg,detail) VALUES(?,?,?,?)', ['err', 'push', 'clés VAPID inutilisables', why]); } catch {}
    return { sent: 0, total: subs.length, errors: [why] };
  }
  // v5.30.1 : payload chiffré {title, body, url} — Apple (web.push.apple.com) et Google (FCM) refusent
  // un POST sans corps chiffré ; le service worker déchiffre event.data.json() directement.
  const payload = Buffer.from(JSON.stringify({ title: String(title || '').slice(0, 120), body: String(body || '').slice(0, 220), url: String(url || '/').slice(0, 120) }), 'utf8');
  let sent = 0;
  const errors = [];
  await Promise.all(subs.map(async s0 => {
    try {
      const aud = new URL(s0.endpoint).origin;
      const h = b64uS(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), pl = b64uS(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: VAPID_SUBJECT() }));
      const sig = crypto.sign('sha256', Buffer.from(h + '.' + pl), { key: kp, dsaEncoding: 'ieee-p1363' }).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const enc = pushEncrypt(payload, s0.p256dh, s0.auth);
      const r0 = await fetch(s0.endpoint, { method: 'POST', headers: { Authorization: 'vapid t=' + h + '.' + pl + ', k=' + pub, TTL: '120', 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', 'Content-Length': String(enc.length) }, body: enc });
      if (r0.status === 404 || r0.status === 410) { await run('DELETE FROM push_subs WHERE id=?', s0.id); errors.push('appareil périmé, abonnement supprimé (HTTP ' + r0.status + ')'); }
      else if (r0.ok) sent++;
      else {
        const tx = (await r0.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 140);
        const why = 'HTTP ' + r0.status + (tx ? ' — ' + tx : '');
        errors.push(why);
        try { await run('INSERT INTO sys_log(level,source,msg,detail) VALUES(?,?,?,?)', ['err', 'push', 'envoi refusé par le service push', s0.endpoint.slice(0, 60) + ' : ' + why]); } catch {}
      }
    } catch (e0) {
      const why = String((e0 && e0.message) || e0).slice(0, 140);
      errors.push(why);
      try { await run('INSERT INTO sys_log(level,source,msg,detail) VALUES(?,?,?,?)', ['err', 'push', 'erreur réseau push', s0.endpoint.slice(0, 60) + ' : ' + why]); } catch {}
    }
  }));
  return { sent, total: subs.length, errors: errors.slice(0, 5) };
};
// ===== v5.26 : agenda de rendez-vous — horaires d'ouverture, créneaux libres, prise de RDV (manuel + chatbot) =====
const calCfgOf = async () => {
  const h0 = await getSetting('cal_hours');
  let hours = null;
  try { hours = h0 ? JSON.parse(h0) : null; } catch {}
  if (!hours || typeof hours !== 'object') hours = { '1': ['09:00', '17:00'], '2': ['09:00', '17:00'], '3': ['09:00', '17:00'], '4': ['09:00', '17:00'], '5': ['09:00', '17:00'], '6': [], '7': [] };
  const slot = Math.min(120, Math.max(10, parseInt(await getSetting('cal_slot'), 10) || 30));
  const horizon = Math.min(365, Math.max(7, parseInt(await getSetting('cal_days'), 10) || 60));
  return { hours, slot, horizon };
};
// créneaux libres d'une journée : horaires d'ouverture moins les RDV déjà pris (statut « prévu »)
const slotsFor = async dateStr => {
  const { hours, slot } = await calCfgOf();
  const d0 = new Date(String(dateStr) + 'T12:00:00');
  if (isNaN(d0)) return [];
  const dow = String(((d0.getDay() + 6) % 7) + 1); // 1 = lundi … 7 = dimanche
  const win = hours[dow];
  if (!Array.isArray(win) || win.length !== 2) return [];
  const p0 = String(win[0] || '').split(':'), p1 = String(win[1] || '').split(':');
  const m0 = (parseInt(p0[0], 10) || 0) * 60 + (parseInt(p0[1], 10) || 0);
  const m1 = (parseInt(p1[0], 10) || 0) * 60 + (parseInt(p1[1], 10) || 0);
  if (m1 <= m0) return [];
  const taken = new Set((await all('SELECT start FROM appointments WHERE start LIKE ? AND status=?', dateStr + ' %', 'prévu')).map(a => String(a.start)));
  const out = [];
  for (let m = m0; m + 30 <= m1; m += slot) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0'), mm = String(m % 60).padStart(2, '0');
    if (!taken.has(dateStr + ' ' + hh + ':' + mm)) out.push(hh + ':' + mm);
  }
  return out;
};
const calBook = async (d0, t0, who, dur, title, note, source) => {
  // who : contact existant {id} ou {name, phone, email} — crée le contact si nécessaire
  let c = who && who.id ? await one('SELECT * FROM contacts WHERE id=?', who.id) : null;
  if (!c) {
    const ph = String((who && who.phone) || '').trim(), em = String((who && who.email) || '').trim().toLowerCase();
    if (ph) c = await contactByPhone(wahaChatId(ph) || ph);
    if (!c && em) c = await one('SELECT * FROM contacts WHERE lower(email)=?', em);
    if (!c) c = await insert('contacts', { name: String((who && who.name) || em || ph || 'Client RDV').slice(0, 120), phone: ph || '', email: em || '', statut: 'Contacté', source: source === 'chatbot' ? 'Chatbot' : (source || 'Agenda') });
  }
  const dur2 = Math.min(480, Math.max(10, parseInt(dur, 10) || 30));
  const ins = await insert('appointments', { contact_id: c.id, title: String(title || 'Rendez-vous').slice(0, 200), start: d0 + ' ' + t0, duration: dur2, note: String(note || '').slice(0, 1000), status: 'prévu', source: source === 'chatbot' ? 'chatbot' : 'manuel', by: source === 'chatbot' ? 'chatbot' : (source || '') });
  await act(c.id, 'Système', (source === 'chatbot' ? 'RDV pris par le chatbot : ' : 'RDV planifié : ') + d0 + ' à ' + t0);
  await audit(c.id, 'appointments', ins.id, 'création', (source === 'chatbot' ? 'RDV pris via chatbot — ' : 'RDV créé — ') + (title || '') + ' le ' + d0 + ' à ' + t0);
  if (source === 'chatbot') await notify({ contact_id: c.id, source: 'chatbot', type: 'rdv', severity: 'info', title: 'RDV pris par le chatbot : ' + (c.name || '') + ' — ' + d0 + ' à ' + t0, message: String(title || 'Rendez-vous') + (note ? ' · ' + String(note).slice(0, 120) : ''), meta: { appointment_id: ins.id }, dedupe: 'cal:' + ins.id });
  return { appointment: ins, contact: { id: c.id, name: c.name } };
};

// ===== v5.26 : WhatsApp automatique — règles (wa_rules), file d'attente (wa_queue), worker unique =====
// Règles : « X jours avant l'échéance d'un contrat », « X jours avant un paiement », « à la création d'un contact ».
// Heure d'envoi réglable + jours autorisés ; plafond quotidien WA_DAILY_MAX ; pause WA_BULK_MS entre chaque message ;
// jamais deux messages pour la même règle et le même objet (déduplication) ; disjoncteur après 5 échecs consécutifs.
const waNextSlot = async ru => {
  const wd = String(ru.wdays || '1,2,3,4,5').split(',').map(x => parseInt(x, 10)).filter(x => x >= 1 && x <= 7);
  if (!wd.length) wd.push(1, 2, 3, 4, 5);
  const h0w = parseInt(ru.hour, 10);
  const hour = isNaN(h0w) ? 9 : Math.min(23, Math.max(0, h0w));
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  for (let i = 0; i < 15; i++) {
    const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const dow = ((d0.getDay() + 6) % 7) + 1;
    if (!wd.includes(dow)) continue;
    const cand = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), hour, 0, 0);
    // jour 0 : le créneau du jour reste valable même s'il vient de passer (rattrapage le même jour) ;
    // jours suivants : créneau strictement futur. Le worker envoie quand due <= maintenant.
    if (i === 0 ? cand.getTime() >= todayStart : cand.getTime() > Date.now()) return cand.toISOString().slice(0, 16).replace('T', ' ');
  }
  return new Date(Date.now() + 864e5).toISOString().slice(0, 16).replace('T', ' ');
};
const waScanRules = async () => {
  const rules = await all('SELECT * FROM wa_rules WHERE active=1');
  const comp = (await getSetting('company')) || env.COMPANY || 'notre équipe';
  let added = 0;
  for (const ru of rules) {
    const due = await waNextSlot(ru);
    const mk = (c, vars, kind, ref) => async () => {
      const ex = await one('SELECT id FROM wa_queue WHERE rule_id=? AND kind=? AND ref_id=?', ru.id, kind, ref);
      if (ex) return;
      const chat = wahaChatId(c.whatsapp || c.phone || '');
      if (!chat) return;
      await run('INSERT INTO wa_queue(rule_id,kind,ref_id,contact_id,chat,text,due,status,error,created) VALUES(?,?,?,?,?,?,?,?,?,?)', ru.id, kind, ref, c.id || c.contact_id || null, chat, tplRender(ru.template || '', { ...vars, entreprise: comp }), due, c.optout_wa ? 'ignoré' : 'en attente', c.optout_wa ? 'désinscrit' : '', tsStr(new Date()));
      added++;
    };
    if (ru.kind === 'contract') {
      for (const c of await all("SELECT c.*, ct.id cid, ct.name AS ct_name, ct.prenom, ct.phone, ct.whatsapp, ct.optout_wa FROM contracts c LEFT JOIN contacts ct ON ct.id=c.contact_id WHERE c.status='actif' AND c.expiry=?", addDays(ru.days || 0)))
        await mk({ id: c.cid, name: c.ct_name, prenom: c.prenom, phone: c.phone, whatsapp: c.whatsapp, optout_wa: c.optout_wa }, { prenom: String(c.prenom || String(c.ct_name || '').split(' ')[0] || 'client').trim(), nom: c.ct_name || '', echeance: c.expiry, montant: c.premium ? moneyFmt(c.premium) : '', contrat: c.name || '' }, 'contract', c.id)();
    } else if (ru.kind === 'payment') {
      for (const c of await all("SELECT pp.*, ct.id cid, ct.name AS ct_name, ct.prenom, ct.phone, ct.whatsapp, ct.optout_wa FROM payments pp LEFT JOIN contacts ct ON ct.id=pp.contact_id WHERE pp.status NOT IN ('payé','annulé') AND pp.due=?", addDays(ru.days || 0)))
        await mk({ id: c.cid, name: c.ct_name, prenom: c.prenom, phone: c.phone, whatsapp: c.whatsapp, optout_wa: c.optout_wa }, { prenom: String(c.prenom || String(c.ct_name || '').split(' ')[0] || 'client').trim(), nom: c.ct_name || '', echeance: c.due, montant: moneyFmt(c.amount), contrat: c.label || '' }, 'payment', c.id)();
    } else if (ru.kind === 'contact_new') {
      const since = addDays(-3); // couvre les créations récentes (redémarrages inclus) — la déduplication évite les doublons
      for (const c of await all("SELECT id, name, prenom, phone, whatsapp, optout_wa FROM contacts WHERE date(created) >= date(?)", since))
        await mk(c, { prenom: String(c.prenom || String(c.name || '').split(' ')[0] || 'client').trim(), nom: c.name || '', echeance: '', montant: '', contrat: '' }, 'contact_new', c.id)();
    }
  }
  return added;
};
let _waWorkerBusy = false, waBreak = 0;
const waWorker = async () => {
  if (_waWorkerBusy) return { busy: 1 };
  _waWorkerBusy = true;
  try {
    if ((await getSetting('wa_paused')) === '1') return { paused: 1 };
    const T = todayStr();
    const sent0 = (await one("SELECT COUNT(*) n FROM wa_queue WHERE status='envoyé' AND sent_at LIKE ?", T + '%')).n;
    let sent = 0, failed = 0, ignored = 0, capped = 0;
    for (const it of await all("SELECT * FROM wa_queue WHERE status='en attente' AND due<=? ORDER BY id LIMIT 30", tsStr(new Date()))) {
      if (sent0 + sent >= WA_DAILY_MAX) { capped++; continue; } // plafond quotidien atteint → le reste attend demain
      const c = it.contact_id ? await one('SELECT optout_wa FROM contacts WHERE id=?', it.contact_id) : null;
      if (c && c.optout_wa) { await run("UPDATE wa_queue SET status='ignoré', error='désinscrit' WHERE id=?", it.id); ignored++; continue; }
      let rs = null;
      try { rs = await waSendText(it.chat, it.text, 'Envoi automatique'); }
      catch (e0) { rs = { ok: 0, error: 'WhatsApp injoignable (' + String((e0.cause && e0.cause.code) || e0.message || '').slice(0, 120) + ')' }; } // v5.26 : le disjoncteur doit voir les échecs réseau
      if (rs && rs.ok) { await run("UPDATE wa_queue SET status='envoyé', sent_at=?, error='' WHERE id=?", tsStr(new Date()), it.id); sent++; waBreak = 0; }
      else {
        failed++; waBreak++;
        await run("UPDATE wa_queue SET status='échec', error=? WHERE id=?", String((rs && rs.error) || 'WhatsApp injoignable').slice(0, 300), it.id);
        if (waBreak >= 5) { // disjoncteur : on arrête la file pour protéger le numéro
          await run("INSERT INTO settings(key,value) VALUES('wa_paused','1') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
          await logSys('error', 'whatsapp', 'File WhatsApp en pause (disjoncteur) : 5 échecs consécutifs', 'Le worker automatique a été arrêté. Vérifiez la connexion WhatsApp (QR scanné ou jeton cloud), puis « Reprendre la file » dans l\'onglet WhatsApp (ou POST /api/wa/resume).', 'worker WhatsApp', '');
          await notify({ source: 'system', type: 'whatsapp', severity: 'critical', title: 'File WhatsApp en pause (disjoncteur)', message: '5 échecs consécutifs d\'affilée — la file est suspendue pour protéger le numéro. Reprenez-la depuis l\'onglet WhatsApp.', dedupe: 'wa-breaker' });
          break;
        }
      }
      await new Promise(z => setTimeout(z, WA_BULK_MS)); // même protection anti-blocage que les envois groupés
    }
    return { sent, failed, ignored, capped };
  } finally { _waWorkerBusy = false; }
};

// Rappels automatiques : à J-30, J-15 et J-7 de l'échéance (contrat actif ou paiement non réglé),
// envoi email (boîte connectée) et/ou WhatsApp (WAHA) au client — sans action manuelle.
// Anti-doublon : un envoi par (objet, jour, canal) grâce à la table reminders ; lancement toutes les heures.
const REM_SG_C = 'Bonjour {prenom},\n\nVotre contrat « {contrat} » arrive à échéance le {echeance}.\nPour rester couvert sans interruption, contactez-nous pour le renouveler.\n\nCordialement,\n{entreprise}';
const REM_SG_P = 'Bonjour {prenom},\n\nNous vous rappelons le règlement de {montant} ({objet}) prévu le {echeance}.\nMerci de nous confirmer le paiement, ou répondez à ce message en cas de difficulté.\n\nCordialement,\n{entreprise}';
let lastRem = 0;
const runReminders = async force => {
  if ((await getSetting('remind_on')) === '0') return { skip: 'Rappels désactivés' };
  if (!force && Date.now() - lastRem < 1800000) return { skip: 'vérifié il y a moins de 30 minutes' };
  lastRem = Date.now();
  const T = todayStr();
  const days = String(await getSetting('remind_days') || '30,15,7').split(',').map(x => parseInt(x, 10) || 0).filter(n0 => n0 > 0 && n0 <= 90);
  const chans = String(await getSetting('remind_channels') || 'email,whatsapp').split(',').map(x => x.trim()).filter(x0 => ['email', 'whatsapp'].includes(x0));
  const [mc, sc] = await Promise.all([mailCfg(), smtpCfg()]);
  const mailOk = !!(mc.host && mc.user && sc.host && sc.user);
  const waOk = !!WAHA_URL || (WA_CHANNEL === 'cloud' && WA_CLOUD_TOKEN && WA_CLOUD_PHONE_ID);
  const comp = (await getSetting('company')) || env.COMPANY || 'Notre équipe';
  const sent = [];
  for (const d0 of days) {
    const due0 = addDays(d0);
    for (const c of await all("SELECT c.*, ct.name AS ct_name, ct.prenom, ct.email, ct.whatsapp, ct.phone FROM contracts c LEFT JOIN contacts ct ON ct.id=c.contact_id WHERE c.status='actif' AND c.expiry=?", due0)) {
      // v5.28 : notification push à J-7, J-3 et J (canal « push », anti-doublon via la table reminders)
      if ([7, 3, 0].includes(d0) && !(await one('SELECT id FROM reminders WHERE kind=? AND ref_id=? AND days=? AND channel=?', 'contract', c.id, d0, 'push'))) {
        await run('INSERT INTO reminders(kind,ref_id,contact_id,days,channel,sent,status,error,who) VALUES(?,?,?,?,?,?,?,?,?)', 'contract', c.id, c.contact_id, d0, 'push', tsStr(new Date()), await wantPush('', 'echeances') ? 'push' : 'ignoré', '', 'push');
        sendPush('Échéance de contrat dans ' + (d0 || '0') + ' jour' + (d0 ? (d0 > 1 ? 's' : '') : ''), 'Contrat « ' + String(c.name || '').slice(0, 60) + ' » — ' + (c.ct_name || 'client') + ', échéance le ' + c.expiry, null, '/#contracts', 'echeances').catch(() => {});
      }
      const v = { prenom: String(c.prenom || String(c.ct_name || '').split(' ')[0] || 'client').trim(), nom: c.ct_name || '', echeance: c.expiry, montant: c.premium ? moneyFmt(c.premium) : '', contrat: c.name || '', objet: c.name || '', entreprise: comp };
      for (const ch of chans) {
        if (await one('SELECT id FROM reminders WHERE kind=? AND ref_id=? AND days=? AND channel=?', 'contract', c.id, d0, ch)) continue;
        let st = 'erreur', er = '', who = '';
        if (ch === 'email' && c.email && mailOk) {
          const r3 = await mailSend({ to: c.email, subject: 'Rappel : renouvellement de votre contrat « ' + (c.name || '') + ' »', body: tplRender(String(await getSetting('remind_msg_contract') || REM_SG_C), v), sig: '1' });
          who = c.email; st = r3.error ? 'erreur' : 'envoyé'; er = r3.error || '';
        } else if (ch === 'whatsapp' && waOk && wahaChatId(c.whatsapp || c.phone || '')) {
          who = wahaChatId(c.whatsapp || c.phone);
          const r3 = await waSendText(who, tplRender(String(await getSetting('remind_msg_contract') || REM_SG_C), v), 'Rappels automatiques');
          st = r3 && r3.ok ? 'envoyé' : 'erreur'; er = (r3 && r3.error) || '';
        } else continue;
        await run('INSERT INTO reminders(kind,ref_id,contact_id,days,channel,sent,status,error,who) VALUES(?,?,?,?,?,?,?,?,?)', 'contract', c.id, c.contact_id, d0, ch, tsStr(new Date()), st, String(er).slice(0, 300), String(who).slice(0, 190));
        if (st === 'envoyé') sent.push('contrat « ' + (c.name || c.id) + ' » → ' + who);
      }
    }
    for (const pp of await all("SELECT pp.*, ct.name AS ct_name, ct.prenom, ct.email, ct.whatsapp, ct.phone FROM payments pp LEFT JOIN contacts ct ON ct.id=pp.contact_id WHERE pp.status NOT IN ('payé','annulé') AND pp.due=?", due0)) {
      // v5.28 : notification push à J-7, J-3 et J (paiements)
      if ([7, 3, 0].includes(d0) && !(await one('SELECT id FROM reminders WHERE kind=? AND ref_id=? AND days=? AND channel=?', 'payment', pp.id, d0, 'push'))) {
        await run('INSERT INTO reminders(kind,ref_id,contact_id,days,channel,sent,status,error,who) VALUES(?,?,?,?,?,?,?,?,?)', 'payment', pp.id, pp.contact_id, d0, 'push', tsStr(new Date()), await wantPush('', 'echeances') ? 'push' : 'ignoré', '', 'push');
        sendPush('Paiement à ' + (d0 ? 'dans ' + d0 + ' jour' + (d0 > 1 ? 's' : '') : "échéance aujourd'hui"), moneyFmt(pp.amount) + ' — ' + (pp.ct_name || 'client') + ', prévu le ' + pp.due, null, '/#payments', 'echeances').catch(() => {});
      }
      const v = { prenom: String(pp.prenom || String(pp.ct_name || '').split(' ')[0] || 'client').trim(), nom: pp.ct_name || '', echeance: pp.due, montant: moneyFmt(pp.amount), contrat: pp.label || '', objet: pp.label || '', entreprise: comp };
      for (const ch of chans) {
        if (await one('SELECT id FROM reminders WHERE kind=? AND ref_id=? AND days=? AND channel=?', 'payment', pp.id, d0, ch)) continue;
        let st = 'erreur', er = '', who = '';
        if (ch === 'email' && pp.email && mailOk) {
          const r3 = await mailSend({ to: pp.email, subject: 'Rappel : règlement de ' + moneyFmt(pp.amount) + ' prévu le ' + pp.due, body: tplRender(String(await getSetting('remind_msg_payment') || REM_SG_P), v), sig: '1' });
          who = pp.email; st = r3.error ? 'erreur' : 'envoyé'; er = r3.error || '';
        } else if (ch === 'whatsapp' && waOk && wahaChatId(pp.whatsapp || pp.phone || '')) {
          who = wahaChatId(pp.whatsapp || pp.phone);
          const r3 = await waSendText(who, tplRender(String(await getSetting('remind_msg_payment') || REM_SG_P), v), 'Rappels automatiques');
          st = r3 && r3.ok ? 'envoyé' : 'erreur'; er = (r3 && r3.error) || '';
        } else continue;
        await run('INSERT INTO reminders(kind,ref_id,contact_id,days,channel,sent,status,error,who) VALUES(?,?,?,?,?,?,?,?,?)', 'payment', pp.id, pp.contact_id, d0, ch, tsStr(new Date()), st, String(er).slice(0, 300), String(who).slice(0, 190));
        if (st === 'envoyé') sent.push('paiement « ' + (pp.label || pp.id) + ' » → ' + who);
      }
    }
  }
  if (sent.length) await notify({ source: 'system', type: 'reminder', severity: 'info', title: 'Rappels automatiques envoyés (' + sent.length + ')', message: sent.slice(0, 6).join(' · '), dedupe: 'reminders:' + T });
  return { ok: 1, envoyes: sent.length, detail: sent };
};
// Page publique de signature d'un devis : le client ouvre le lien, entre son nom, accepte ou refuse.
const SIGN_PAGE = (row, comp) => {
  let items = [];
  try { items = JSON.parse(row.items || '[]'); } catch {}
  const esc = x => String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const done = row.sign_status ? (row.sign_status === 'accepté'
    ? '<div class="ban ok"><b>Devis accepté' + (row.sign_name ? ' par ' + esc(row.sign_name) : '') + '</b><span>le ' + esc(row.sign_at || '') + ' — merci ! L\'équipe a été prévenue.</span></div>'
    : '<div class="ban no"><b>Devis refusé</b><span>le ' + esc(row.sign_at || '') + ' — l\'équipe a été prévenue et vous recontactera.</span></div>') : '';
  const btns = done ? '' : '<div class="act0"><input id="nm" placeholder="Votre nom et prénom" maxlength="80"><div class="btns"><button id="ok" class="b ok">✓ Accepter le devis</button><button id="no" class="b no">✕ Refuser</button></div><div id="msg"></div></div>';
  const rows2 = (items || []).map(it => '<tr><td>' + esc(it.desc || it.d || '') + '</td><td class="n">' + esc(it.qty || 1) + '</td><td class="n">' + esc(new Intl.NumberFormat('fr-FR').format(Number(it.price || it.p || 0))) + '</td></tr>').join('');
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Signature du devis ' + esc(row.number || '#' + row.id) + '</title><style>body{font-family:system-ui,Segoe UI,Arial,sans-serif;background:#f1f5f9;margin:0;padding:24px 14px;color:#0f172a}.c{max-width:640px;margin:0 auto;background:#fff;border-radius:16px;padding:28px;box-shadow:0 10px 30px rgba(15,23,42,.12)}h1{font-size:20px;margin:0 0 4px}.m{color:#64748b;font-size:13.5px;margin-bottom:18px}table{width:100%;border-collapse:collapse;margin:14px 0;font-size:14px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #e2e8f0}.n{text-align:right}.t{font-weight:700;font-size:16px;text-align:right;margin:10px 0 18px}.ban{border-radius:12px;padding:14px 16px;font-size:14.5px}.ban.ok{background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46}.ban.no{background:#fef2f2;border:1px solid #fecaca;color:#991b1b}.ban span{display:block;color:#475569;font-size:13px;margin-top:3px}#nm{width:100%;box-sizing:border-box;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px;margin-bottom:12px}.btns{display:flex;gap:10px}.b{flex:1;padding:13px;border:0;border-radius:10px;font-size:15px;font-weight:600;cursor:pointer}.b.ok{background:#059669;color:#fff}.b.no{background:#fff;color:#b91c1c;border:1px solid #fca5a5}.b:disabled{opacity:.55;cursor:default}#msg{margin-top:12px;font-size:13.5px;color:#64748b;min-height:18px}</style></head><body><div class="c"><h1>' + esc(row.type === 'facture' ? 'Facture' : 'Devis') + ' ' + esc(row.number || '#' + row.id) + '</h1><div class="m">' + esc(comp || 'Notre entreprise') + (row.contact_name ? ' · Pour : ' + esc(row.contact_name) : '') + '</div>' + (rows2 ? '<table><thead><tr><th>Désignation</th><th class="n">Qté</th><th class="n">Prix</th></tr></thead><tbody>' + rows2 + '</tbody></table>' : '') + '<div class="t">Total TTC : ' + esc(new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(Number(row.total) || 0)) + ' DA</div>' + done + btns + '<p class="m" style="margin-top:18px">En acceptant, vous validez ce ' + esc(row.type === 'facture' ? 'document' : 'devis') + ' électroniquement. L\'équipe est notifiée immédiatement.</p></div><script>var T=' + JSON.stringify(String(row.sign_token || '')) + ';function send0(d){var b0=document.getElementById(d==="accept"?"ok":"no"),m0=document.getElementById("msg");b0.disabled=true;fetch("/api/sign/"+T,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({decision:d,name:document.getElementById("nm").value.trim()})}).then(function(r){return r.json()}).then(function(j){if(j.error){m0.textContent=j.error;b0.disabled=false;return}location.reload()}).catch(function(e){m0.textContent="Connexion impossible — réessayez.";b0.disabled=false})}document.getElementById("ok")&&(document.getElementById("ok").onclick=function(){return send0("accept")}),document.getElementById("no")&&(document.getElementById("no").onclick=function(){return send0("refuse")});</script></body></html>';
};

// ---------- v4.8 : rubrique Email — lecture de la boîte (client POP3 natif tls/net, sans dépendance) + alerte à l'arrivée ----------
// Réglages stockés dans la table settings : mail_host, mail_port, mail_user, mail_pass, mail_tls (1/0), mail_active (1/0).
// À chaque vérification : connexion POP3, comparaison des UIDL avec la table emails, les nouveaux messages sont
// enregistrés (aperçu + texte) et une alerte « email » est créée → toast 🔔, cloche et onglet Alertes.
// v5.0 : ENVOI d'emails — client SMTP natif (sans dépendance), signature jointe automatiquement,
// chaque envoi est archivé dans mail_sent → onglet « Envoyés ».
const MAIL_POLL = Math.max(30, parseInt(env.MAIL_POLL, 10) || 60) * 1000;
// signature par défaut jointe aux emails envoyés (modifiable dans Réglages → Email → Signature)
const DEFAULT_SIG = `<p>Cordialement,</p>
<table cellspacing="0" cellpadding="0" border="0" style="font-family: Arial, sans-serif; max-width: 500px;">
  <tr>
    <td style="padding: 0; border-top: 3px solid #1c1c1c;">
      <table cellspacing="0" cellpadding="0" border="0" style="margin-top:12px;">
        <tr>
          <td style="padding-right: 15px;">
            <img src="https://i.imgur.com/Il6C8IA.png" width="80" alt="Libre École" style="display:block; max-width:80px;">
          </td>
          <td style="border-left:2px solid #1c1c1c; padding-left:15px;">
            <div style="margin:0 0 5px 0; font-size:16px; font-weight:bold; color:#1c1c1c;">Yacine Seniani</div>
            <div style="margin:0 0 8px 0; font-size:13px; color:#666666;">Manager de Libre École</div>
            <div style="margin:0 0 5px 0; font-size:12px; color:#666666;">0775 16 78 56</div>
            <div style="margin:0 0 8px 0; font-size:11px; color:#888888;">Rue Ahmed Faouci, Villa N°107, Reghaia, ALGER</div>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
const mailCfg = async () => ({
  // v5.2 : la configuration peut venir des variables d'environnement (Coolify) OU des Réglages.
  // Priorité : valeur enregistrée en base (Réglages → Email) sinon variable d'environnement.
  // Ainsi, même après un redéploiement qui vide la base, la boîte reste connectée si les
  // variables MAIL_HOST / MAIL_USER / MAIL_PASS / SMTP_HOST… sont définies dans Coolify.
  host: (await getSetting('mail_host')) || env.MAIL_HOST || '',
  port: parseInt((await getSetting('mail_port')) || env.MAIL_PORT || '', 10) || 995,
  user: (await getSetting('mail_user')) || env.MAIL_USER || env.MAIL_USERNAME || '',
  pass: (await getSetting('mail_pass')) || env.MAIL_PASS || env.MAIL_PASSWORD || '',
  tls: ((await getSetting('mail_tls')) || (env.MAIL_TLS === '0' ? '0' : '')) !== '0',
  active: ((await getSetting('mail_active')) || (env.MAIL_ACTIVE === '0' ? '0' : '')) !== '0',
});
// v5.2 : d'où vient la configuration (base de données ou variables d'environnement) — affiché dans Réglages
const mailEnvSource = {
  pop: !!(env.MAIL_HOST || env.MAIL_USER || env.MAIL_PASS),
  smtp: !!(env.SMTP_HOST || env.SMTP_USER || env.SMTP_PASS || env.MAIL_FROM_NAME || env.MAIL_SIG),
};
// v5.0 : réglages d'envoi (serveur sortant SMTP). Identifiant et mot de passe : par défaut ceux de
// la boîte (mail_user / mail_pass) — des champs smtp_user / smtp_pass permettent une exception.
const smtpCfg = async () => {
  const m = await mailCfg();
  const s2 = k => getSetting(k);
  const envSec = ['ssl', 'starttls', 'none'].includes(String(env.SMTP_SEC || '').toLowerCase()) ? String(env.SMTP_SEC).toLowerCase() : '';
  const sec = ['ssl', 'starttls', 'none'].includes((await s2('smtp_sec')) || envSec) ? ((await s2('smtp_sec')) || envSec) : 'ssl';
  const sigDb = await s2('mail_sig');
  return {
    host: (await s2('smtp_host')) || env.SMTP_HOST || '',
    port: parseInt((await s2('smtp_port')) || env.SMTP_PORT || '', 10) || (sec === 'starttls' ? 587 : 465),
    sec,
    user: (await s2('smtp_user')) || env.SMTP_USER || env.SMTP_USERNAME || m.user,
    pass: (await s2('smtp_pass')) || env.SMTP_PASS || env.SMTP_PASSWORD || m.pass,
    fromName: (await s2('mail_from_name')) || env.MAIL_FROM_NAME || '',
    sig: sigDb === undefined || sigDb === null ? (env.MAIL_SIG || DEFAULT_SIG) : sigDb,
  };
};
const mailUnread = async () => (await one('SELECT COUNT(*) n FROM emails WHERE seen=0')).n;
// v4.9 : ajoute un uid à la liste d'oubli (jamais réimporté, jamais réalerté) + plafonne la table
const mailForget = async uid => {
  if (!uid) return 0;
  try { await run(pool ? 'INSERT INTO mail_deleted(uid) VALUES(?) ON CONFLICT (uid) DO NOTHING' : 'INSERT OR IGNORE INTO mail_deleted(uid) VALUES(?)', uid); return 1; } catch { return 0; }
};
const mailForgetCap = async () => { try { const mx = await one('SELECT MAX(id) m FROM mail_deleted'); if (mx && mx.m > 8000) await run('DELETE FROM mail_deleted WHERE id <= ?', mx.m - 6000); } catch {} };
// résout les alertes « email » liées aux emails supprimés (sinon elles restent dans la cloche pour rien)
// uids = uids POP3 des emails supprimés ; undefined = reset complet (toutes les alertes email)
const mailAlertsOff = async uids => {
  try {
    if (Array.isArray(uids)) {
      if (!uids.length) return; // liste explicite vide : rien à résoudre
      const ph = uids.map(() => '?').join(',');
      await run(`UPDATE alerts SET status='resolved' WHERE type='email' AND dedupe IN (${ph})`, ...uids.map(u => 'email:' + u));
    } else await run(`UPDATE alerts SET status='resolved' WHERE type='email'`); // undefined : reset complet
  } catch {}
};

// v5.24 : MIME email extrait dans src/mime.mjs (décodage POP3 + construction SMTP)
import { htmlText, mailParse, encWord, qpEnc, b64Smtp, smtpBuild } from './src/mime.mjs';
// session POP3 : ouverture, authentification, liste des UIDL, téléchargement des nouveaux messages
const popOpen = cfg => new Promise((res, rej) => {
  let sock;
  const to = setTimeout(() => { try { sock.destroy(); } catch {} rej(new Error('Délai dépassé — serveur ' + cfg.host + ':' + cfg.port + ' injoignable')); }, 20000);
  const up = () => { clearTimeout(to); res(sock); };
  try {
    if (cfg.tls) { sock = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized: false }); sock.once('secureConnect', up); }
    else { sock = net.connect({ host: cfg.host, port: cfg.port }); sock.once('connect', up); }
  } catch (e) { clearTimeout(to); return rej(new Error('Connexion impossible : ' + e.message)); }
  sock.once('error', e => { clearTimeout(to); rej(new Error('Connexion impossible (' + (e.code || e.message) + ') — vérifiez le serveur, le port et le réglage TLS')); });
});
const popSync = async (cfg, countOnly = false) => {
  const sock = await popOpen(cfg);
  let buf = '', pending = null;
  sock.on('data', d => { buf += d.toString('latin1'); const p = pending; if (p) { pending = null; p(); } });
  const until = pred => new Promise((res, rej) => {
    const to = setTimeout(() => { pending = null; rej(new Error('Délai dépassé — réponse POP3 incomplète')); }, 60000);
    // pred() scanne le tampon et renvoie la valeur complète (en consommant buf) ou null s'il faut attendre ;
    // il n'est JAMAIS rappelé après avoir produit une valeur (sinon il lirait un tampon déjà consommé)
    const run = () => { let r; try { r = pred(); } catch (e) { clearTimeout(to); pending = null; rej(e); return undefined; } return r; };
    let r = run();
    if (r === undefined) return; // exception déjà transmise à rej
    if (r !== null) { clearTimeout(to); res(r); return; }
    const poll = () => {
      const r2 = run();
      if (r2 === undefined) return;
      if (r2 !== null) { clearTimeout(to); pending = null; res(r2); } else pending = poll;
    };
    pending = poll;
  });
  const check = l => { if (/^\+OK/i.test(l)) return l; throw new Error(String(l).replace(/^-ERR\s*/i, '').trim() || 'Refus du serveur POP3'); };
  const line1 = () => until(() => { const i = buf.indexOf('\r\n'); if (i < 0) return null; const l = buf.slice(0, i); buf = buf.slice(i + 2); return l; });
  const cmd1 = async c => { sock.write(c + '\r\n'); return check(await line1()); };
  const block = () => until(() => {
    const j = buf.indexOf('\r\n');
    if (j < 0) return null;
    const st = buf.slice(0, j);
    if (/^-ERR/i.test(st)) { buf = buf.slice(j + 2); throw new Error(st.replace(/^-ERR\s*/i, '').trim() || 'Refus du serveur POP3'); }
    const end = buf.indexOf('\r\n.\r\n', j);
    if (end < 0) return null;
    const payload = buf.slice(j + 2, end);
    buf = buf.slice(end + 5);
    return payload;
  });
  const cmdB = async c => { sock.write(c + '\r\n'); return (await block()).replace(/\r\n\.\./g, '\r\n.'); };
  try {
    check(await line1()); // bannière d'accueil du serveur
    await cmd1('USER ' + cfg.user);
    await cmd1('PASS ' + cfg.pass);
    const stat = await cmd1('STAT'); // +OK <nb messages> <taille>
    const total = parseInt(String(stat).split(/\s+/)[1], 10) || 0;
    if (countOnly) { try { sock.write('QUIT\r\n'); sock.destroy(); } catch {} return { messages: total, added: 0 }; }
    let uids = [];
    if (total > 0) {
      const ul = await cmdB('UIDL');
      uids = ul.split('\r\n').map(l => l.trim()).filter(Boolean).map(l => { const i2 = l.indexOf(' '); return i2 < 0 ? [l, l] : [l.slice(0, i2), l.slice(i2 + 1)]; });
    }
    // v4.9 : première vérification d'une boîte (baseline) → tout ce qui existe déjà sur le serveur est
    // ignoré : le CRM n'affiche et n'alerte que les emails qui arrivent APRÈS la connexion. Les anciens
    // messages ne sont jamais téléchargés — pas de rafale d'import ni d'alertes sur le stock existant.
    if ((await getSetting('mail_baseline')) !== '1') {
      for (const [, u] of uids) await mailForget(u);
      await run('DELETE FROM emails'); // vide aussi les anciens emails importés par une version précédente
      await setSetting('mail_baseline', '1');
      await mailForgetCap();
      if (uids.length) {
        try { sock.write('QUIT\r\n'); sock.destroy(); } catch {}
        return { messages: total, added: 0, baseline: uids.length };
      }
    }
    // v4.9 : un uid supprimé/ignoré (mail_deleted) n'est plus jamais considéré comme nouveau —
    // corrige le bug où chaque vérification réimportait les emails supprimés ou sortis par rétention
    const known = new Set((await all('SELECT uid FROM emails')).map(x => x.uid));
    for (const g of await all('SELECT uid FROM mail_deleted')) known.add(g.uid);
    const fresh = uids.filter(x => !known.has(x[1])).slice(0, 50);
    let added = 0;
    for (const [n, u] of fresh) {
      try {
        const raw = await cmdB('RETR ' + n);
        const p = mailParse(raw.slice(0, 15000000));
        try { await run('INSERT INTO emails(uid,from_name,from_addr,subject,preview,body,received,size,seen) VALUES(?,?,?,?,?,?,?,?,0)', u, p.fromName.slice(0, 200), p.fromAddr.slice(0, 200), p.subject.slice(0, 300), p.preview, p.text, p.received, raw.length); }
        catch { continue; } // déjà présent (index unique sur uid)
        await notify({ source: 'mail', type: 'email', severity: 'info', title: 'Nouvel email de ' + (p.fromName || p.fromAddr) + ' — ' + p.subject, message: p.preview, meta: { from: p.fromAddr }, dedupe: 'email:' + u });
        added++;
      } catch (e2) { console.error('email #' + n + ' : ' + (e2.message || e2)); }
    }
    try { sock.write('QUIT\r\n'); sock.destroy(); } catch {}
    const mx = await one('SELECT MAX(id) m FROM emails');
    if (mx && mx.m > 400) { // rétention : 400 derniers — les uids sortis passent en liste d'oubli (sinon ils reviendraient à chaque vérification)
      for (const o of await all('SELECT uid FROM emails WHERE id <= ?', mx.m - 400)) await mailForget(o.uid);
      await run('DELETE FROM emails WHERE id <= ?', mx.m - 400);
      await mailForgetCap();
    }
    return { messages: total, added };
  } catch (e) { try { sock.destroy(); } catch {} throw e; }
};
let MAILBUSY = 0;
const mailCheck = async manual => {
  const cfg = await mailCfg();
  if (!cfg.host || !cfg.user || !cfg.pass) return { ok: 0, error: 'non configuré' };
  if (!cfg.active && !manual) return { ok: 0, error: 'surveillance désactivée' };
  if (MAILBUSY) return { ok: 1, skipped: 1, added: 0 };
  MAILBUSY = 1;
  try {
    const r = await popSync(cfg);
    await setSetting('mail_last_check', tsStr(new Date()));
    await setSetting('mail_last_error', '');
    return { ok: 1, ...r };
  } catch (e) {
    console.error('vérification email : ' + (e && e.stack ? e.stack : e));
    await setSetting('mail_last_error', String(e.message || e).slice(0, 250));
    logSys('error', 'mail', 'Vérification de la boîte impossible : ' + String(e.message || e).slice(0, 250), e && e.stack ? String(e.stack).slice(0, 1500) : '', 'POP3 (tâche de fond)', '');
    return { ok: 0, error: String(e.message || e).slice(0, 250) };
  } finally { MAILBUSY = 0; }
};
setTimeout(() => mailCheck().catch(() => {}), 6000);
setInterval(() => mailCheck().catch(() => {}), MAIL_POLL);
// v5.20 : synchronisation WhatsApp de fond — liste et notifications à jour en continu
setTimeout(() => waSyncAll().catch(() => {}), 8000);
setInterval(() => waSyncAll().catch(() => {}), WA_SYNC_MS);

// =====================================================================
// v5.3 : AUTOBACKUP — sauvegarde automatique de la base, chaque 24 h
//  - PostgreSQL  : un fichier .sql complet (CREATE TABLE + INSERT) — restauration « psql -f »,
//    PAS besoin d'un 2ᵉ PostgreSQL : les fichiers sont écrits dans le volume de données.
//  - SQLite      : un instantané .db cohérent (VACUUM INTO).
//  - Rétention   : les 10 dernières sauvegardes AUTO sont conservées — à la 11ᵉ, la plus ancienne
//    est écrasée automatiquement (rotation 10 jours).
//  - Variables Coolify (facultatives) : BACKUP_INTERVAL_H (défaut 24), BACKUP_KEEP (défaut 10),
//    BACKUP_DIR (défaut <volume>/backups).
//  - n8n : l'adresse /api/hooks/backup/<token> (affichée dans Paramètres) déclenche la sauvegarde ;
//    le workflow prêt à importer est téléchargeable depuis Paramètres.
// =====================================================================
const BACKUP_DIR = env.BACKUP_DIR || (dataDir + '/backups');
const BK_INT_H = Math.max(1, parseInt(env.BACKUP_INTERVAL_H, 10) || 24); // intervalle en heures
const BK_KEEP = Math.max(1, parseInt(env.BACKUP_KEEP, 10) || 10);        // sauvegardes auto conservées (10 jours)
try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); } catch {}
const BKNAME = /^crm-backup-(\d{4}-\d{2}-\d{2}_\d{6})-(auto|manual)(?:-\d+)?\.(sql|db)$/;
const hSize = n => (n > 1048576 ? (n / 1048576).toFixed(1) + ' Mo' : n > 1024 ? Math.round(n / 1024) + ' Ko' : (n || 0) + ' o');
const qIdent = s => '"' + String(s).replace(/"/g, '""') + '"';
// Token du hook BACKUP : n8n déclenche la sauvegarde via /api/hooks/backup/<token> (affiché dans Paramètres)
const backupToken = async () => { let t = await getSetting('backup_hook_token'); if (!t) { t = crypto.randomBytes(16).toString('hex'); await setSetting('backup_hook_token', t); } return t; };
// Liste des fichiers de sauvegarde (les plus récents d'abord)
const backupFiles = () => {
  try {
    return fs.readdirSync(BACKUP_DIR).filter(f => BKNAME.test(f)).map(f => {
      const st = fs.statSync(BACKUP_DIR + '/' + f);
      return { file: f, size: st.size, sizeH: hSize(st.size), created: tsStr(st.mtime), kind: (f.match(BKNAME) || [])[2] || 'auto' };
    }).sort((a, b) => b.file.localeCompare(a.file));
  } catch { return []; }
};
// Littéral SQL PostgreSQL avec dollar-quoting ($b$…$b$) : gère apostrophes, backslash, HTML, accents
const sqlStr = v => {
  const s = String(v);
  let tag = '$b$', i = 0;
  while (s.includes(tag)) tag = '$b' + (++i) + '$';
  return tag + s + tag;
};
// Dump SQL complet de la base PostgreSQL : schéma réel (tables, séquences, contraintes, index)
// + toutes les données — restaurable dans une base VIDE avec « psql -f » (auto-incréments inclus)
const pgBackupSql = async () => {
  const L = [];
  L.push('-- Sauvegarde CRM (PostgreSQL) du ' + tsStr(new Date()) + ' UTC');
  L.push('-- Restauration dans une base VIDE :  psql -h HOTE -U UTILISATEUR -d BASE -f ' + 'crm-backup-….sql');
  L.push("-- Les 10 dernières sauvegardes automatiques sont conservées par le CRM (rotation 10 jours).");
  L.push("SET client_encoding = 'UTF8';");
  L.push("SET search_path = public, pg_catalog;");
  L.push('BEGIN;');
  const tabs = (await all("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).map(r => r.tablename);
  for (const t of tabs) {
    const tq = qIdent(t);
    // colonnes réelles (type lisible via format_type) + valeur par défaut + NOT NULL
    const cols = await all("SELECT a.attname name, pg_catalog.format_type(a.atttypid,a.atttypmod) type, a.attnotnull notnull, pg_get_expr(d.adbin,d.adrelid) def FROM pg_attribute a LEFT JOIN pg_attrdef d ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE a.attrelid='public." + t + "'::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum");
    if (!cols.length) continue;
    // colonnes SERIAL (id…) : la séquence est créée AVANT la table pour que le DEFAULT nextval soit valide
    const seqs = [];
    for (const c of cols) {
      if (!(c.def && /nextval\(/.test(c.def))) continue;
      try {
        const sq = await all("SELECT pg_get_serial_sequence('public." + t + "','" + String(c.name).replace(/'/g, "''") + "') seq");
        const full = sq[0] && sq[0].seq;
        if (!full) continue;
        const bare = full.split('.').pop().replace(/"/g, '');
        let sp = null;
        try { sp = (await all("SELECT data_type, start_value, increment_by, min_value, max_value, cache_size, cycle FROM pg_sequences WHERE schemaname='public' AND sequencename='" + bare.replace(/'/g, "''") + "'"))[0]; } catch {}
        seqs.push({ col: c.name, bare, full, sp });
        L.push(sp
          ? 'CREATE SEQUENCE IF NOT EXISTS ' + qIdent(bare) + ' AS ' + sp.data_type + ' START WITH ' + sp.start_value + ' INCREMENT BY ' + sp.increment_by + ' MINVALUE ' + sp.min_value + ' MAXVALUE ' + sp.max_value + ' CACHE ' + sp.cache_size + (sp.cycle ? ' CYCLE' : ' NO CYCLE') + ';'
          : 'CREATE SEQUENCE IF NOT EXISTS ' + qIdent(bare) + ';');
      } catch {}
    }
    const defs = cols.map(c => {
      let s = '  ' + qIdent(c.name) + ' ' + c.type;
      if (c.def) s += ' DEFAULT ' + c.def; // DEFAULT nextval valide : la séquence vient d'être créée
      if (c.notnull) s += ' NOT NULL';
      return s;
    });
    // contraintes (clé primaire, uniques…) — l'ordre des INSERT suit ensuite le schéma réel
    try { const cons = await all("SELECT pg_get_constraintdef(oid) def FROM pg_constraint WHERE conrelid='public." + t + "'::regclass AND contype IN ('p','u')"); for (const c of cons) defs.push('  ' + c.def); } catch {}
    L.push('CREATE TABLE IF NOT EXISTS ' + tq + ' (\n' + defs.join(',\n') + '\n);');
    const rows = await all('SELECT * FROM ' + tq);
    if (rows.length) {
      const cn = Object.keys(rows[0]);
      const head = 'INSERT INTO ' + tq + ' (' + cn.map(qIdent).join(', ') + ') VALUES ';
      for (const r of rows) {
        const vals = cn.map(k => {
          const v = r[k];
          if (v === null || v === undefined) return 'NULL';
          if (typeof v === 'number') return String(v);
          if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
          return sqlStr(v);
        });
        L.push(head + '(' + vals.join(', ') + ') ON CONFLICT DO NOTHING;');
      }
      // rattache les séquences à leur colonne (comme un SERIAL natif) — AVANT le setval :
      // pg_get_serial_sequence ne résout qu'une fois l'appartenance (OWNED BY) établie
      for (const s of seqs) { try { L.push('ALTER SEQUENCE ' + qIdent(s.bare) + ' OWNED BY ' + tq + '.' + qIdent(s.col) + ';'); } catch {} }
      // resynchronise la séquence de la colonne id (INSERT avec id explicites) — nom littéral de la
      // séquence si détecté (le setval(pg_get_serial_sequence(…)) peut renvoyer NULL sur une table fraîchement restaurée)
      const idSeq = seqs.find(s => s.col === 'id');
      if (cn.includes('id')) {
        try {
          L.push(idSeq
            ? "SELECT setval('" + idSeq.full.replace(/'/g, "''") + "', GREATEST((SELECT COALESCE(MAX(id),1) FROM " + tq + "), 1), true);"
            : "SELECT setval(pg_get_serial_sequence('" + t + "', 'id'), GREATEST((SELECT COALESCE(MAX(id),1) FROM " + tq + "), 1), true);");
        } catch {}
      }
    }
  }
  // index secondaires (recréés après les données)
  try { for (const i of await all("SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname NOT LIKE '%_pkey'")) L.push(i.indexdef.replace(/^CREATE UNIQUE INDEX /, 'CREATE UNIQUE INDEX IF NOT EXISTS ').replace(/^CREATE INDEX /, 'CREATE INDEX IF NOT EXISTS ') + ';'); } catch {}
  L.push('COMMIT;');
  return L.join('\n') + '\n';
};
// Création d'une sauvegarde (kind = 'auto' ou 'manual') + rotation des 10 dernières AUTO
let BK_BUSY = false;
const createBackup = async kind => {
  if (BK_BUSY) return { error: 'Une sauvegarde est déjà en cours — réessayez dans quelques secondes.' };
  BK_BUSY = true;
  try {
    const d = new Date(), p2 = n => String(n).padStart(2, '0');
    const stamp = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + '_' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
    const ext = pool ? '.sql' : '.db';
    let file = 'crm-backup-' + stamp + '-' + kind + ext;
    for (let n = 2; fs.existsSync(BACKUP_DIR + '/' + file); n++) file = 'crm-backup-' + stamp + '-' + kind + '-' + n + ext; // deux sauvegardes la même seconde : suffixe
    const path = BACKUP_DIR + '/' + file;
    if (pool) await fs.promises.writeFile(path, await pgBackupSql(), 'utf8');
    else db.exec("VACUUM INTO '" + path.replace(/'/g, "''") + "'"); // instantané SQLite cohérent (crée le fichier)
    if (kind === 'auto') for (const f of backupFiles().filter(x => x.kind === 'auto').slice(BK_KEEP)) { try { fs.unlinkSync(BACKUP_DIR + '/' + f.file); } catch {} }
    const st = fs.statSync(path);
    await setSetting('backup_last_at', tsStr(new Date()));
    await setSetting('backup_last_file', file);
    await setSetting('backup_last_size', String(st.size));
    await setSetting('backup_last_error', '');
    const kept = kind === 'auto' ? backupFiles().filter(x => x.kind === 'auto').length : undefined;
    emit('backup.created', { file, size: st.size, kind });
    console.log('Sauvegarde créée : ' + file + ' (' + hSize(st.size) + ')');
    return { ok: 1, file, size: st.size, sizeH: hSize(st.size), kind, kept };
  } catch (e) {
    try { await setSetting('backup_last_error', String(e.message || e).slice(0, 200)); } catch {}
    return { error: String(e.message || e) };
  } finally { BK_BUSY = false; }
};
// État complet des sauvegardes (pour l'UI Paramètres)
const backupStatus = async () => {
  const files = backupFiles();
  const last = await getSetting('backup_last_at');
  const next = last ? new Date(new Date(String(last).replace(' ', 'T') + 'Z').getTime() + BK_INT_H * 3600e3) : null;
  return {
    enabled: (await getSetting('backup_auto')) !== '0', // activé par défaut
    intervalH: BK_INT_H, keep: BK_KEEP, dialect: DIALECT, dir: BACKUP_DIR,
    last, lastFile: await getSetting('backup_last_file'), lastSizeH: hSize(parseInt(await getSetting('backup_last_size'), 10) || 0),
    next: next && !isNaN(next) ? tsStr(next) : '', error: (await getSetting('backup_last_error')) || '',
    files, count: files.length, totalSizeH: hSize(files.reduce((s, f) => s + f.size, 0)),
  };
};
// Planificateur : toutes les 10 minutes, si l'autobackup est actif et que 24 h se sont écoulées → sauvegarde
let BK_CHECK = false;
const backupTick = async () => {
  if (BK_CHECK) return;
  BK_CHECK = true;
  try {
    if ((await getSetting('backup_auto')) === '0') return;
    const last = await getSetting('backup_last_at');
    const lastMs = last ? new Date(String(last).replace(' ', 'T') + 'Z').getTime() : 0;
    if (Date.now() - lastMs >= BK_INT_H * 3600e3) {
      const r = await createBackup('auto');
      if (r.error) console.error('Autobackup échoué : ' + r.error);
    }
  } catch (e) { console.error('backupTick : ' + (e.message || e)); }
  finally { BK_CHECK = false; }
};
setTimeout(() => backupTick().catch(() => {}), 15000);
setInterval(() => backupTick().catch(() => {}), 10 * 60e3);

// v5.24 : ZIP extrait dans src/zip.mjs (sans dépendance)
import { zipFiles } from './src/zip.mjs';
// Fichier d'explication joint au ZIP téléchargeable sur le PC
const BK_README = () => [
  'SAUVEGARDE CRM — ' + tsStr(new Date()) + ' UTC',
  '',
  'Contenu : une sauvegarde complète de la base du CRM.',
  DIALECT === 'postgres'
    ? 'Fichiers .sql (PostgreSQL) — restauration dans une base VIDE :\n  psql -h HOTE -U UTILISATEUR -d BASE -f crm-backup-….sql'
    : 'Fichiers .db (SQLite) — restauration : arrêtez le CRM puis remplacez /data/crm.db par le fichier .db.',
  '',
  'Les 10 dernières sauvegardes automatiques sont conservées (rotation : à la 11ᵉ, la plus ancienne est effacée).',
  'Vous pouvez aussi tout télécharger depuis le CRM : Paramètres → 7 · Sauvegarde automatique → « Tout télécharger (ZIP) ».',
  '',
].join('\n');

// ---------- v5.0 : ENVOI d'emails — client SMTP natif (tls/net, sans dépendance) + signature ----------
// L'email est construit en multipart/alternative (texte brut + HTML), la signature (Réglages → Email)
// est ajoutée à la fin, le message est envoyé puis archivé dans mail_sent → onglet « Envoyés ».
const smtpOpen = cfg => new Promise((res, rej) => {
  let sock;
  const to = setTimeout(() => { try { sock.destroy(); } catch {} rej(new Error('Délai dépassé — serveur SMTP ' + cfg.host + ':' + cfg.port + ' injoignable')); }, 20000);
  const up = () => { clearTimeout(to); res(sock); };
  try {
    if (cfg.sec === 'ssl') { sock = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized: false }); sock.once('secureConnect', up); }
    else { sock = net.connect({ host: cfg.host, port: cfg.port }); sock.once('connect', up); }
  } catch (e) { clearTimeout(to); return rej(new Error('Connexion SMTP impossible : ' + e.message)); }
  sock.once('error', e => { clearTimeout(to); rej(new Error('Connexion SMTP impossible (' + (e.code || e.message) + ') — vérifiez le serveur, le port et le mode de sécurité')); });
});
// session SMTP : EHLO → STARTTLS (optionnel) → AUTH LOGIN → MAIL/RCPT/DATA → QUIT
// msg.test = simple vérification d'authentification sans envoi ; msg.raw = message complet à transmettre
const smtpSession = async (cfg, msg) => {
  let sock = await smtpOpen(cfg);
  let buf = '', pending = null;
  const attach = s => s.on('data', d => { buf += d.toString('utf8'); const p = pending; if (p) { pending = null; p(); } });
  attach(sock);
  const until = pred => new Promise((res, rej) => {
    const to = setTimeout(() => { pending = null; rej(new Error('Délai dépassé — réponse SMTP incomplète')); }, 60000);
    const run = () => { let r; try { r = pred(); } catch (e) { clearTimeout(to); pending = null; rej(e); return undefined; } return r; };
    let r = run();
    if (r === undefined) return;
    if (r !== null) { clearTimeout(to); res(r); return; }
    const poll = () => {
      const r2 = run();
      if (r2 === undefined) return;
      if (r2 !== null) { clearTimeout(to); pending = null; res(r2); } else pending = poll;
    };
    pending = poll;
  });
  const line1 = () => until(() => { const i = buf.indexOf('\r\n'); if (i < 0) return null; const l = buf.slice(0, i); buf = buf.slice(i + 2); return l; });
  // réponse SMTP complète : lignes « 250-… » suivies d'une ligne finale « 250 … »
  const resp = async () => {
    let l = await line1();
    while (/^\d{3}-/.test(l)) l = await line1();
    const code = parseInt(l.slice(0, 3), 10);
    if (isNaN(code) || code >= 400) throw new Error('Le serveur SMTP a refusé : ' + String(l || '?').trim().slice(0, 160));
    return l;
  };
  const cmd = async c => { sock.write(c + '\r\n'); return resp(); };
  try {
    await resp(); // bannière 220
    await cmd('EHLO crm');
    if (cfg.sec === 'starttls') {
      await cmd('STARTTLS');
      const s2 = await new Promise((res, rej) => { const s = tls.connect({ socket: sock, servername: cfg.host, rejectUnauthorized: false }, () => res(s)); s.once('error', e => rej(new Error('Négociation TLS impossible : ' + (e.code || e.message)))); });
      sock.removeAllListeners('data');
      buf = ''; pending = null;
      attach(s2); sock = s2;
      await cmd('EHLO crm');
    }
    if (cfg.user && cfg.pass) {
      await cmd('AUTH LOGIN');
      await cmd(Buffer.from(cfg.user, 'utf8').toString('base64'));
      await cmd(Buffer.from(cfg.pass, 'utf8').toString('base64'));
    }
    if (msg && !msg.test) {
      await cmd('MAIL FROM:<' + msg.from + '>');
      for (const t of msg.tos) await cmd('RCPT TO:<' + t + '>');
      await cmd('DATA'); // 354 : le message suit, terminé par « . » (les lignes commençant par un point sont doublées)
      sock.write(msg.raw.replace(/(^|\r\n)\./g, '$1..') + '\r\n.\r\n');
      await resp();
      await cmd('QUIT');
    } else await cmd('QUIT');
    try { sock.destroy(); } catch {}
    return { ok: 1 };
  } catch (e) { try { sock.destroy(); } catch {} throw e; }
};
// envoi réel : valide les destinataires, construit le message (texte + HTML + signature), envoie en SMTP
// puis archive dans mail_sent (onglet « Envoyés », rétention 1000 derniers). Renvoie { ok, id } ou { error }.
const mailSend = async a => {
  const cfg = await smtpCfg();
  if (!cfg.host || !cfg.user || !cfg.pass) return { error: "Serveur sortant (SMTP) non configuré — ouvrez Réglages dans la rubrique Email et renseignez la partie « Envoi d'emails »." };
  const tos = [...new Set(String(a.to || '').split(/[,;\n]+/).map(s => s.trim().replace(/^<+|>+$/g, '')).filter(s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)))];
  if (!tos.length) return { error: 'Destinataire invalide — indiquez au moins une adresse email valide.' };
  const subject = String(a.subject || '').trim().slice(0, 300) || '(sans objet)';
  const bodyText = String(a.body || '').trim();
  if (!bodyText) return { error: 'Le message est vide.' };
  const wantSig = a.sig === undefined || a.sig === '1' || a.sig === 1 || a.sig === true;
  const sig = wantSig && cfg.sig ? sanitizeHtml(cfg.sig) : ''; // v5.24 : signature nettoyée (pas de script/on*/javascript:)
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const bodyHtml = bodyText.split(/\n{2,}/).map(par => '<p style="margin:0 0 12px 0;line-height:1.55">' + esc(par).replace(/\n/g, '<br>') + '</p>').join('\n');
  const html = bodyHtml + (sig ? '\n<div style="margin-top:20px">' + sig + '</div>' : '');
  const text = bodyText + (sig ? '\n\n' + htmlText(sig) : '');
  // v5.16 : pièces jointes — { attach: [ids de documents] } (fichiers stockés dans l'onglet Documents)
  const atts = [];
  if (Array.isArray(a.attach) && a.attach.length) {
    const ids = [...new Set(a.attach.map(Number).filter(Number.isFinite))].slice(0, 10);
    let totA = 0;
    for (const d0 of ids) {
      const dr = await one('SELECT * FROM docs WHERE id=?', d0);
      if (!dr) continue;
      let fdata; try { fdata = fs.readFileSync(DOCS_DIR + '/' + dr.id); } catch { continue; }
      totA += fdata.length;
      atts.push({ filename: dr.name || 'document', type: dr.mime || 'application/octet-stream', data: fdata });
    }
    if (totA > 20 * 1048576) return { error: 'Pièces jointes trop lourdes (max 20 Mo au total) — compressez vos fichiers ou envoyez moins de pièces.' };
  }
  // v5.24 : pièces jointes déjà construites (ex. PDF du devis/facture) — { rawAtts: [{ filename, type, data }] }
  if (Array.isArray(a.rawAtts) && a.rawAtts.length) {
    let totR = 0;
    for (const ra of a.rawAtts.slice(0, 10)) {
      if (!ra || !Buffer.isBuffer(ra.data)) continue;
      totR += ra.data.length;
      atts.push({ filename: String(ra.filename || 'document').replace(/["\r\n]/g, '_').slice(0, 120), type: ra.type || 'application/pdf', data: ra.data });
    }
    if (totR > 20 * 1048576) return { error: 'Pièces jointes trop lourdes (max 20 Mo au total).' };
  }
  const raw = smtpBuild({ from: cfg.user, fromName: cfg.fromName, tos, subject, text, html, atts });
  try { await smtpSession(cfg, { from: cfg.user, tos, raw }); }
  catch (e) { return { error: String(e.message || e).slice(0, 250) }; }
  let id = null;
  try {
    id = (await run('INSERT INTO mail_sent(to_addr,to_name,subject,preview,body,sent,size) VALUES(?,?,?,?,?,?,?)', tos.join(', '), '', subject, (text.replace(/\s+/g, ' ').slice(0, 160) + (atts.length ? ' — ' + atts.length + ' pièce' + (atts.length > 1 ? 's' : '') + ' jointe' + (atts.length > 1 ? 's' : '') + ' : ' + atts.map(f3 => f3.filename).slice(0, 3).join(', ') : '')).slice(0, 180), text, tsStr(new Date()), raw.length)).lastInsertRowid;
    const mx = await one('SELECT MAX(id) m FROM mail_sent');
    if (mx && mx.m > 1000) await run('DELETE FROM mail_sent WHERE id <= ?', mx.m - 1000);
  } catch {}
  return { ok: 1, id, to: tos.join(', '), subject };
};

// ---------- OpenAPI pour LibreChat ----------
const spec = base => {
  const S = { type: 'string' }, N = { type: 'number' }, I = { type: 'integer' };
  const body = p => ({ required: true, content: { 'application/json': { schema: { type: 'object', properties: p } } } });
  const idp = [{ name: 'id', in: 'path', required: true, schema: I }];
  const op = (id, summary, x = {}) => ({ operationId: id, summary, responses: { 200: { description: 'ok' } }, ...x });
  const paths = {};
  const res = (path, Name, props) => {
    paths['/api/' + path] = { get: op('list' + Name, 'Lister ' + path, { parameters: [{ name: 'contact_id', in: 'query', schema: I }, { name: 'q', in: 'query', schema: S }] }), post: op('create' + Name, 'Créer ' + path, { requestBody: body(props) }) };
    paths['/api/' + path + '/{id}'] = { put: op('update' + Name, 'Modifier ' + path, { parameters: idp, requestBody: body(props) }) };
  };
  res('contacts', 'Contacts', { name: S, prenom: S, email: S, phone: S, whatsapp: S, profile: S, vous_etes: S, company: S, formation: S, statut: S, commentaire: S, date_inscription: S, envois: I, folder_id: I, source: S, tags: S, notes: S, custom_data: S });
  res('tasks', 'Tasks', { contact_id: I, title: S, due: { type: 'string', description: 'YYYY-MM-DD' }, done: I });
  res('activities', 'Activities', { contact_id: I, type: { type: 'string', description: 'Note|Appel|WhatsApp|Email|RDV' }, text: S });
  res('contracts', 'Contracts', { contact_id: I, name: S, type: S, insurer: S, reference: S, premium: N, start: S, expiry: S, status: { type: 'string', description: 'actif|suspendu|terminé' }, notes: S });
  res('payments', 'Payments', { contact_id: I, contract_id: I, label: S, amount: N, due: { type: 'string', description: 'YYYY-MM-DD' }, status: { type: 'string', description: 'en attente|payé|annulé' }, method: S, notes: S });
  res('formations', 'Formations', { name: S, price: N, duration: S, description: S, active: I });
  res('students', 'Students', { name: S, prenom: S, email: S, phone: S, whatsapp: S, status: { type: 'string', description: 'actif|inactif|diplômé' }, notes: S });
  res('enrollments', 'Enrollments', { student_id: I, formation_id: I, mode: { type: 'string', description: 'complet|tranches' }, total: N, tranches: I, first_due: { type: 'string', description: 'YYYY-MM-DD — 1re échéance des tranches' }, gap_days: I, status: S, start: S, notes: S });
  res('installments', 'Installments', { enrollment_id: I, seq: I, amount: N, due: { type: 'string', description: 'YYYY-MM-DD' }, paid: I, paid_at: S, method: S });
  paths['/api/leads'] = { post: op('createLead', 'Créer ou mettre à jour un contact (lead)', { requestBody: body({ name: S, email: S, phone: S, company: S, source: S }) }) };
  paths['/api/emails'] = { get: op('listEmails', 'Lister les emails reçus dans la boîte Email du CRM (expéditeur, sujet, aperçu, lu/non lu) — filtres q (recherche) et unread=1, renvoie aussi des compteurs') };
  paths['/api/emails/{id}'] = { get: op('getEmail', 'Lire le texte complet d\'un email reçu (le marque comme lu)', { parameters: idp }), delete: op('deleteEmail', 'Supprimer un email de la boîte du CRM — il n\'est plus jamais réimporté ni réalerté', { parameters: idp }) };
  paths['/api/emails/send'] = { post: op('sendEmail', 'Envoyer un email depuis la boîte connectée (SMTP) — la signature configurée est ajoutée automatiquement, les pièces jointes (ids de documents) sont attachées et l\'email est archivé dans l\'onglet « Envoyés »', { requestBody: body({ to: { type: 'string', description: 'adresse du destinataire (plusieurs adresses séparées par des virgules possibles)' }, subject: S, body: S, sig: { type: 'boolean', description: 'ajouter la signature (défaut true)' }, attach: { type: 'array', items: { type: 'integer' }, description: 'ids des documents (onglet Documents) à joindre à l\'email' } }) }) };
  paths['/api/emails/sent'] = { get: op('listSentEmails', 'Lister les emails envoyés depuis le CRM (destinataire, sujet, aperçu, date) — filtre q') };
  paths['/api/hooks/alert'] = { post: op('pushAlert', 'Créer une alerte dans le CRM (échec de workflow, retard de paiement, échéance…)', { requestBody: body({ title: S, message: S, severity: { type: 'string', description: 'info|warning|critical' }, contact_id: I, contact_email: S, contact_phone: S }) }) };
  paths['/api/backup'] = { get: op('backupStatus', 'État des sauvegardes : autobackup actif (chaque 24 h, 10 jours conservés), dernière/prochaine sauvegarde, liste des fichiers') };
  paths['/api/backup/run'] = { post: op('runBackup', 'Créer une sauvegarde complète maintenant (fichier .sql PostgreSQL ou .db SQLite, rotation 10 jours)') };
  paths['/api/backup/latest'] = { get: op('latestBackup', 'Télécharger la dernière sauvegarde (pour n8n : envoi vers Drive, un cloud…)', { parameters: [{ name: 'key', in: 'query', schema: S, description: 'clé API (Authorization Bearer acceptée aussi)' }] }) };
  paths['/api/alerts'] = { get: op('listAlerts', 'Lister les alertes et notifications') };
  paths['/api/docs'] = { get: op('listDocs', 'Lister les documents stockés dans le CRM (nom, type, taille, date) — filtre q'), post: op('uploadDocs', 'Téléverser des documents (multipart/form-data, un ou plusieurs champs fichier)') };
  paths['/api/docs/{id}'] = { put: op('renameDoc', 'Renommer un document', { parameters: idp, requestBody: body({ name: S }) }), delete: op('deleteDoc', 'Supprimer un document', { parameters: idp }) };
  paths['/api/docs/{id}/file'] = { get: op('downloadDoc', "Télécharger le fichier d'un document", { parameters: idp }) };
  paths['/api/templates'] = { get: op('listTemplates', 'Lister les modèles de messages (relance, bienvenue, renouvellement…) avec variables {prenom} {nom} {echeance} {montant} {contrat} {entreprise}'), post: op('createTemplate', 'Créer un modèle de message', { requestBody: body({ name: S, kind: S, channel: S, subject: S, body: S }) }) };
  paths['/api/templates/{id}'] = { put: op('updateTemplate', 'Modifier un modèle de message', { parameters: idp, requestBody: body({ name: S, kind: S, channel: S, subject: S, body: S }) }), delete: op('deleteTemplate', 'Supprimer un modèle de message', { parameters: idp }) };
  paths['/api/segments'] = { get: op('listSegments', 'Lister les segments sauvegardés de contacts'), post: op('createSegment', 'Enregistrer un segment (filtre sauvegardé, ex. clients auto expirant ce mois-ci)', { requestBody: body({ name: S, filt: { type: 'object' } }) }) };
  paths['/api/segments/{id}'] = { delete: op('deleteSegment', 'Supprimer un segment', { parameters: idp }) };
  paths['/api/search'] = { get: op('globalSearch', 'Recherche globale : contacts, contrats, devis/factures, paiements (q = texte, 2 caractères minimum)') };
  paths['/api/reminders'] = { get: op('listReminders', 'État des rappels automatiques : activation, jours (30/15/7), canaux (email/WhatsApp), historique des envois') };
  paths['/api/reminders/config'] = { post: op('configReminders', "Configurer les rappels automatiques d'échéances (on, days, channels, msg_contract, msg_payment)", { requestBody: body({ on: { type: 'boolean' }, days: { type: 'array', items: { type: 'integer' } }, channels: { type: 'array', items: S }, msg_contract: S, msg_payment: S }) }) };
  paths['/api/reminders/run'] = { post: op('runRemindersNow', 'Déclencher immédiatement la vérification des rappels (J-30, J-15, J-7 avant contrat ou paiement)') };
  paths['/api/invoices/{id}/sign-link'] = { post: op('invoiceSignLink', "Obtenir le lien public de signature électronique d'un devis — le client ouvre le lien, accepte, et le statut passe à « accepté »", { parameters: idp }) };
  paths['/api/push/key'] = { get: op('pushPublicKey', "Clé publique VAPID pour l'abonnement aux notifications push du navigateur (public)") };
  paths['/api/push/subscribe'] = { post: op('pushSubscribe', "Enregistrer l'abonnement push de cet appareil", { requestBody: body({ endpoint: S, keys: { type: 'object' } }) }) };
  paths['/api/push/test'] = { post: op('pushTest', 'Envoyer une notification de test aux appareils connectés') };
  paths['/api/appointments'] = { get: op('listAppointments', "Lister les rendez-vous (from/to = AAAA-MM-JJ)"), post: op('createAppointment', "Créer un rendez-vous : start 'AAAA-MM-JJ HH:MM', contact_id, title, duration, note", { requestBody: body({ start: S, contact_id: I, title: S, duration: I, note: S }) }) };
  paths['/api/appointments/{id}'] = { put: op('updateAppointment', 'Modifier un RDV (statut prévu|fait|annulé|absent, date, titre)', { parameters: idp, requestBody: body({ status: S, start: S, title: S }) }), delete: op('deleteAppointment', 'Annuler/supprimer un RDV', { parameters: idp }) };
  paths['/api/cal/config'] = { get: op('calConfig', "Horaires d'ouverture, durée des créneaux, lien webhook agenda pour le chatbot") };
  paths['/api/cal/slots'] = { get: op('calSlots', 'Créneaux libres pour une date (date=AAAA-MM-JJ)') };
  paths['/api/wa/rules'] = { get: op('waRules', 'Règles WhatsApp automatiques + état de la file (plafond, pause)'), post: op('waRuleCreate', "Créer une règle : kind contract|payment|contact_new, days, hour, wdays (1-7), template avec {prenom} {nom} {echeance} {montant} {contrat}", { requestBody: body({ name: S, kind: S, days: I, hour: I, wdays: S, template: S }) }) };
  paths['/api/wa/rules/{id}'] = { put: op('waRuleUpdate', 'Modifier/activer/désactiver une règle', { parameters: idp }), delete: op('waRuleDelete', 'Supprimer une règle', { parameters: idp }) };
  paths['/api/wa/queue'] = { get: op('waQueue', "File d'attente des messages WhatsApp automatiques (statut envoyé|échec|ignoré|en attente, plafond du jour)") };
  paths['/api/wa/queue/run'] = { post: op('waQueueRun', 'Traiter immédiatement la file (scan des règles + envoi dans la limite du plafond)') };
  paths['/api/wa/resume'] = { post: op('waResume', 'Réarmer le disjoncteur et reprendre la file WhatsApp') };
  paths['/api/wa/log'] = { get: op('waLog', "Journal des envois WhatsApp (contact, date, texte, état envoyé|échec, raison)") };
  paths['/api/waha/status'] = { get: op('wahaStatus', "État de la connexion WhatsApp (WAHA) : configuré, session, statut de la session") };
  paths['/api/waha/chats'] = { get: op('wahaChats', 'Lister les conversations WhatsApp (historique local + libellés WAHA) et les contacts joignables — filtre q') };
  paths['/api/waha/history'] = { get: op('wahaHistory', "Historique des messages WhatsApp d'un destinataire (?chat=213555123456@c.us) — les messages manquants sont récupérés directement depuis WAHA") };
  paths['/api/waha/send'] = { post: op('wahaSend', 'Envoyer un message WhatsApp via le conteneur WAHA', { requestBody: body({ chat: { type: 'string', description: 'numéro (213555123456) ou identifiant WhatsApp (213555123456@c.us)' }, text: S }) }) };
  paths['/api/waha/file'] = { post: op('wahaSendFile', "Envoyer une pièce jointe WhatsApp via WAHA (multipart/form-data : chat + fichier téléversé, ou doc_id d'un document du CRM + caption facultative)", { requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { chat: S, caption: S, doc_id: I } } } } } }) };
  paths['/api/waha/bulk'] = { post: op('wahaBulk', 'Envoyer un message WhatsApp à plusieurs contacts (ids) — message personnalisé avec {prenom}/{nom}/{email}, un envoi par contact', { requestBody: body({ ids: { type: 'array', items: I }, text: S }) }) };
  paths['/api/emails/bulk'] = { post: op('emailsBulk', 'Envoyer un email personnalisé à plusieurs contacts (ids) — {prenom}/{nom}/{email} remplacés pour chaque contact, pièces jointes (ids de documents) facultatives', { requestBody: body({ ids: { type: 'array', items: I }, subject: S, body: S }) }) };
  paths['/api/logs'] = { get: op('listLogs', "Journal des erreurs système (admin) — erreurs serveur, intégrations et navigateur — filtres : level (error|warn), q (recherche texte), limit"), delete: op('clearLogs', 'Vider le journal des erreurs système (admin)') };
  paths['/api/log-client'] = { post: op('logClient', "Enregistrer une erreur JavaScript survenue dans le navigateur de l'utilisateur", { requestBody: body({ message: S, detail: S, path: S }) }) };
  paths['/api/stats'] = { get: op('getStats', 'Compteurs du CRM : contacts, tâches dues, alertes non lues, contrats à échéance, retards de paiement') };
  paths['/api/auth/me'] = { get: op('whoAmI', 'Utilisateur connecté : identifiant, nom affiché, rôle (admin|user) et rubriques autorisées') };
  paths['/api/users'] = { get: op('listUsers', 'Lister les comptes utilisateurs (admin) — identifiant, nom affiché, rôle, rubriques autorisées, actif, dernière connexion'), post: op('createUser', 'Créer un compte utilisateur (admin) : identifiant, mot de passe, nom affiché, rôle et rubriques autorisées', { requestBody: body({ username: S, pass: S, dname: { type: 'string', description: 'nom affiché (accueil « Bonjour … »)' }, role: { type: 'string', description: 'user|admin (défaut user)' }, perms: { type: 'array', items: { type: 'string' }, description: 'rubriques : dash, contacts, tasks, alerts, contracts, payments, n8n, mail, hooks, ai, memoire, sites, docs, wa, set' } }) }) };
  paths['/api/users/{id}'] = { put: op('updateUser', 'Modifier un compte (admin) : nom affiché, mot de passe, rôle, rubriques, actif/désactivé', { parameters: idp, requestBody: body({ username: S, pass: S, dname: S, role: S, perms: { type: 'array', items: { type: 'string' } } }) }), delete: op('deleteUser', 'Supprimer un compte utilisateur (admin)', { parameters: idp }) };
  paths['/api/invoices'] = { get: op('listInvoices', 'Lister les devis et factures (filtre contact_id)'), post: op('createInvoice', "Créer un devis ou une facture — numéro généré automatiquement (DEV-AAAA-NNNN / FAC-AAAA-NNNN), total calculé", { requestBody: body({ contact_id: I, type: { type: 'string', description: 'devis|facture (défaut devis)' }, items: { type: 'array', description: 'lignes [{ desc, qty, price }]', items: { type: 'object', properties: { desc: S, qty: N, price: N } } }, tva: N, status: S }) }) };
  paths['/api/invoices/{id}'] = { put: op('updateInvoice', 'Modifier un devis/facture (total recalculé)', { parameters: idp, requestBody: body({ type: S, status: S, items: { type: 'array', items: { type: 'object', properties: { desc: S, qty: N, price: N } } }, tva: N }) }), delete: op('deleteInvoice', 'Supprimer un devis/facture', { parameters: idp }) };
  paths['/api/invoices/{id}/pdf'] = { get: op('invoicePdf', "Télécharger le PDF professionnel du devis/facture (logo, coordonnées, lignes, TVA, total, conditions de paiement)", { parameters: idp }) };
  paths['/api/invoices/{id}/email'] = { post: op('invoiceEmail', "Envoyer le PDF du devis/facture au client par email (SMTP connecté requis)", { parameters: idp, requestBody: body({ to: S }) }) };
  return { openapi: '3.0.0', info: { title: 'CRM', version: VERSION }, servers: [{ url: base }], paths, components: { securitySchemes: { k: { type: 'http', scheme: 'bearer' } } }, security: [{ k: [] }] };
};

// ---------- chat / mémoire ----------
const resolve = async (a, s) => { if (s && s !== 'current') return s; const r = await one('SELECT session FROM chat_messages WHERE agent=? ORDER BY id DESC LIMIT 1', a); return r ? r.session : 'main'; };
const hist = async (a, s, n) => { const rows = await all('SELECT id,role,content,created FROM chat_messages WHERE agent=? AND session=? ORDER BY id DESC LIMIT ?', a, s, n); rows.reverse(); return rows; };
const addMsg = (a, s, r, c) => run('INSERT INTO chat_messages(agent,session,role,content) VALUES(?,?,?,?)', a, s, r, c);

const readJson = async req => { let s = ''; for await (const c of req) s += c; try { return JSON.parse(s || '{}'); } catch { return {}; } };

// ---------- MCP CRM (Model Context Protocol) : vos agents IA lisent et modifient le CRM ----------
// Endpoint : POST /mcp?token=API_KEY  (JSON-RPC 2.0, transport « streamable HTTP » sans état)
// v5.29 : numérotation et PDF des devis/factures — au niveau module pour les routes HTTP ET le serveur MCP
const invoiceNum = async type0 => {
  const y = new Date().getUTCFullYear();
  const pref = (type0 === 'facture' ? 'FAC' : 'DEV') + '-' + y + '-';
  const rows0 = await all('SELECT number FROM invoices WHERE number LIKE ?', pref + '%');
  let mx = 0;
  for (const r0 of rows0) { const m0 = /-(\d+)$/.exec(String(r0.number || '')); if (m0) mx = Math.max(mx, parseInt(m0[1], 10) || 0); }
  return pref + String(mx + 1).padStart(4, '0');
};
const invoicePdf = async iid => {
  const inv = await one('SELECT * FROM invoices WHERE id=?', iid);
  if (!inv) return null;
  const c0 = inv.contact_id ? await one('SELECT * FROM contacts WHERE id=?', inv.contact_id) : null;
  const S0 = Object.fromEntries((await all("SELECT key,value FROM settings WHERE key IN ('company','logo','company_email','company_phone','company_address')")).map(x => [x.key, x.value]));
  let its = [];
  try { its = JSON.parse(inv.items || '[]'); } catch {}
  return buildInvoicePdf({
    type: inv.type, number: inv.number, date: inv.created,
    company: { name: S0.company || env.COMPANY || 'Mon entreprise', logo: S0.logo || LOGO, email: S0.company_email || '', phone: S0.company_phone || '', address: S0.company_address || '' },
    client: c0 ? { name: c0.name || 'Client', company: c0.company || '', email: c0.email || '', phone: c0.phone || '' } : { name: 'Client' },
    items: its, tva: inv.tva, total: inv.total, currency: 'DA',
    terms: (await getSetting('invoice_terms')) || ''
  });
};
const MCP_TOOLS = [
  ['list_contacts', 'Lister ou rechercher les contacts du CRM (nom, prénom, email, téléphone, WhatsApp, profile, entreprise, formation, statut, commentaire) — filtre possible par dossier', { type: 'object', properties: { q: { type: 'string', description: 'recherche libre (nom, email, téléphone, formation…)' }, folder_id: { type: 'integer', description: 'ne montrer que les contacts de ce dossier' }, limit: { type: 'integer', description: 'nombre max de résultats (défaut 20)' } } }],
  ['get_contact', 'Lire la fiche complète d\'un contact : infos, tâches, alertes, contrats', { type: 'object', properties: { id: { type: 'integer', description: 'id du contact' } }, required: ['id'] }],
  ['create_contact', 'Créer un contact dans le CRM (dossier de classement possible)', { type: 'object', properties: { name: { type: 'string' }, prenom: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, whatsapp: { type: 'string' }, profile: { type: 'string' }, vous_etes: { type: 'string', description: 'Particulier|Entreprise|Étudiant|Salarié…' }, company: { type: 'string', description: 'nom de l\'entreprise' }, formation: { type: 'string', description: 'formation souhaitée' }, statut: { type: 'string', description: 'Nouveau|Contacté|Qualifié|Client|Perdu' }, commentaire: { type: 'string' }, date_inscription: { type: 'string', description: 'date YYYY-MM-DD' }, envois: { type: 'integer' }, folder_id: { type: 'integer', description: 'id du dossier' }, folder: { type: 'string', description: 'nom du dossier (créé au besoin)' }, source: { type: 'string' }, tags: { type: 'string' } } }],
  ['update_contact', 'Modifier un contact existant (nom, prénom, email, téléphone, WhatsApp, profile, « vous êtes », entreprise, formation, statut, commentaire, dossier…)', { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, prenom: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, whatsapp: { type: 'string' }, profile: { type: 'string' }, vous_etes: { type: 'string' }, company: { type: 'string' }, formation: { type: 'string' }, statut: { type: 'string' }, commentaire: { type: 'string' }, date_inscription: { type: 'string', description: 'date YYYY-MM-DD' }, envois: { type: 'integer' }, folder_id: { type: 'integer', description: 'id du dossier de classement' }, folder: { type: 'string', description: 'nom du dossier (créé au besoin)' }, notes: { type: 'string' } }, required: ['id'] }],
  ['add_note', 'Ajouter une note / activité à la fiche d\'un contact (appel, WhatsApp, RDV, remarque…)', { type: 'object', properties: { contact_id: { type: 'integer' }, text: { type: 'string' }, type: { type: 'string', description: 'Note|Appel|WhatsApp|Email|RDV (défaut Note)' } }, required: ['contact_id', 'text'] }],
  ['list_tasks', 'Lister les tâches (filtre possible par contact)', { type: 'object', properties: { contact_id: { type: 'integer' }, limit: { type: 'integer' } } }],
  ['create_task', 'Créer une tâche (éventuellement liée à un contact)', { type: 'object', properties: { contact_id: { type: 'integer' }, title: { type: 'string' }, due: { type: 'string', description: 'date YYYY-MM-DD' } }, required: ['title'] }],
  ['update_task', 'Modifier une tâche : la marquer terminée (done), changer le titre ou la date', { type: 'object', properties: { id: { type: 'integer' }, title: { type: 'string' }, due: { type: 'string' }, done: { type: 'boolean' } }, required: ['id'] }],
  ['list_contracts', 'Lister les contrats (filtre possible par contact)', { type: 'object', properties: { contact_id: { type: 'integer' }, limit: { type: 'integer' } } }],
  ['list_payments', 'Lister les paiements (filtre possible par contact)', { type: 'object', properties: { contact_id: { type: 'integer' }, limit: { type: 'integer' } } }],
  ['create_alert', 'Créer une alerte dans le CRM (échec de workflow, retard, échéance, suivi client…)', { type: 'object', properties: { title: { type: 'string' }, message: { type: 'string' }, severity: { type: 'string', description: 'info|warning|critical' }, contact_id: { type: 'integer' }, contact_email: { type: 'string' }, contact_phone: { type: 'string' }, type: { type: 'string' }, dedupe: { type: 'string', description: 'clé anti-doublon' } }, required: ['title'] }],
  ['list_alerts', 'Lister les alertes (filtres status : unread|read|resolved, severity : info|warning|critical)', { type: 'object', properties: { status: { type: 'string' }, severity: { type: 'string' }, limit: { type: 'integer' } } }],
  ['get_stats', 'Compteurs du CRM : contacts, tâches à traiter, alertes non lues, contrats à échéance, retards de paiement', { type: 'object', properties: {} }],
  ['cal_slots', "Créneaux libres de l'agenda pour une date (AAAA-MM-JJ) — le chatbot les propose au client", { type: 'object', properties: { date: { type: 'string' } } }],
  ['cal_book', "Prendre un rendez-vous : date (AAAA-MM-JJ), time (HH:MM parmi les créneaux libres), contact (nom/téléphone/email créé si inconnu), title, duration (minutes)", { type: 'object', properties: { date: { type: 'string' }, time: { type: 'string' }, name: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' }, title: { type: 'string' }, duration: { type: 'integer' }, note: { type: 'string' } } }],
  ['list_trackers', 'Lister les suivis de workflows n8n configurés dans le CRM', { type: 'object', properties: {} }],
  ['list_folders', 'Lister les dossiers de classement des contacts avec le nombre de contacts de chacun', { type: 'object', properties: {} }],
  ['create_folder', 'Créer un dossier de classement pour organiser les contacts', { type: 'object', properties: { name: { type: 'string', description: 'nom du dossier' } }, required: ['name'] }],
  ['get_tracker_data', 'Lire les dernières statistiques archivées d\'un suivi de workflow (compteurs, taux de succès, lignes)', { type: 'object', properties: { id: { type: 'integer', description: 'id du suivi' } }, required: ['id'] }],
  ['list_emails', 'Lister les derniers emails reçus dans la boîte Email du CRM (expéditeur, sujet, aperçu) — l\'arrivée d\'un email déclenche une alerte', { type: 'object', properties: { q: { type: 'string', description: 'recherche libre (expéditeur, sujet, contenu…)' }, unread: { type: 'boolean', description: 'true = seulement les emails non lus' }, limit: { type: 'integer' } } }],
  ['get_email', 'Lire le texte complet d\'un email reçu (le marque comme lu)', { type: 'object', properties: { id: { type: 'integer', description: 'id de l\'email' } }, required: ['id'] }],
  ['delete_email', 'Supprimer un email de la boîte Email du CRM — il n\'est plus jamais réimporté ni réalerté (v4.9)', { type: 'object', properties: { id: { type: 'integer', description: 'id de l\'email' } }, required: ['id'] }],
  ['send_email', 'Envoyer un email depuis le CRM via la boîte connectée (SMTP) — la signature de l\'entreprise est ajoutée automatiquement et l\'email apparaît dans l\'onglet « Envoyés » (v5.0)', { type: 'object', properties: { to: { type: 'string', description: 'adresse du destinataire (plusieurs adresses séparées par des virgules possibles)' }, subject: { type: 'string' }, body: { type: 'string', description: 'texte du message' }, sig: { type: 'boolean', description: 'ajouter la signature (défaut true)' } }, required: ['to', 'subject', 'body'] }],
  ['list_sent_emails', 'Lister les emails envoyés depuis le CRM (destinataire, sujet, aperçu, date) — onglet « Envoyés » (v5.0)', { type: 'object', properties: { q: { type: 'string', description: 'recherche libre (destinataire, sujet, contenu…)' }, limit: { type: 'integer' } } }],
  ['list_invoices', 'Lister les devis et factures (filtres : contact_id, type devis|facture, status brouillon|envoyé|payé|annulé)', { type: 'object', properties: { contact_id: { type: 'integer' }, type: { type: 'string', description: 'devis ou facture' }, status: { type: 'string' }, limit: { type: 'integer' } } }],
  ['get_invoice', 'Lire un devis ou une facture : lignes, TVA, total, statut, signature du client', { type: 'object', properties: { id: { type: 'integer', description: 'id du devis/facture' } }, required: ['id'] }],
  ['create_invoice', 'Créer un devis ou une facture pour un contact : items (lignes desc/qty/price), TVA en %, numéro généré automatiquement, total calculé', { type: 'object', properties: { contact_id: { type: 'integer' }, type: { type: 'string', description: 'devis (défaut) ou facture' }, items: { type: 'array', items: { type: 'object', properties: { desc: { type: 'string' }, qty: { type: 'number' }, price: { type: 'number' } } }, description: 'lignes du devis/facture' }, tva: { type: 'number', description: 'TVA en % (défaut 19)' }, status: { type: 'string' } }, required: ['contact_id', 'items'] }],
  ['update_invoice', 'Modifier un devis ou une facture : lignes, TVA, statut (brouillon, envoyé, payé, annulé) — le total est recalculé', { type: 'object', properties: { id: { type: 'integer' }, items: { type: 'array', items: { type: 'object' } }, tva: { type: 'number' }, status: { type: 'string' }, note: { type: 'string' } }, required: ['id'] }],
  ['send_invoice_email', 'Envoyer un devis ou une facture en PDF par email au client (utilise son adresse, ou paramètre to) — le statut passe à « envoyé »', { type: 'object', properties: { id: { type: 'integer' }, to: { type: 'string', description: 'email destinataire (sinon celui du client)' } }, required: ['id'] }],
  ['get_invoice_pdf_url', 'Renvoie l\'URL de téléchargement du PDF d\'un devis ou d\'une facture', { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] }],
  ['create_contract', 'Créer un contrat pour un contact : name, premium (prime), expiry (AAAA-MM-JJ), status (défaut actif)', { type: 'object', properties: { contact_id: { type: 'integer' }, name: { type: 'string' }, premium: { type: 'number' }, expiry: { type: 'string' }, start: { type: 'string' }, status: { type: 'string' } }, required: ['contact_id', 'name'] }],
  ['update_contract', 'Modifier un contrat : name, premium, expiry, start, status (actif, expiré, résilié…)', { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, premium: { type: 'number' }, expiry: { type: 'string' }, status: { type: 'string' } }, required: ['id'] }],
  ['create_payment', 'Créer un paiement (prime) pour un contact : label, amount, due (AAAA-MM-JJ)', { type: 'object', properties: { contact_id: { type: 'integer' }, label: { type: 'string' }, amount: { type: 'number' }, due: { type: 'string' } }, required: ['contact_id', 'label', 'amount'] }],
  ['update_payment', 'Modifier un paiement : label, amount, due, status — status « payé » enregistre la date de paiement du jour', { type: 'object', properties: { id: { type: 'integer' }, label: { type: 'string' }, amount: { type: 'number' }, due: { type: 'string' }, status: { type: 'string', description: 'à payer, payé, annulé' } }, required: ['id'] }],
  ['send_whatsapp', 'Envoyer un message WhatsApp à un contact (par son id) — le texte est enregistré dans l\'historique et la fiche', { type: 'object', properties: { contact_id: { type: 'integer' }, message: { type: 'string' } }, required: ['contact_id', 'message'] }],
  ['send_whatsapp_bulk', 'Envoyer un message WhatsApp en groupé à un dossier entier (folder_id) ou à une liste de contacts (ids) — PLAFOND QUOTIDIEN respecté, pause entre chaque envoi — exige confirm: true', { type: 'object', properties: { folder_id: { type: 'integer', description: 'tous les contacts du dossier' }, ids: { type: 'array', items: { type: 'integer' }, description: 'liste d\'ids de contacts (max 500)' }, message: { type: 'string' }, confirm: { type: 'boolean', description: 'obligatoire : true pour confirmer l\'envoi groupé' } }, required: ['message', 'confirm'] }],
  ['list_templates', 'Lister les modèles de messages (nom, type, canal, sujet)', { type: 'object', properties: {} }],
  ['create_template', 'Créer un modèle de message : name, body avec variables {prenom} {nom} {echeance} {montant} {contrat} {entreprise}, kind (relance, bienvenue, renouvellement, autre), canal (email, whatsapp, both)', { type: 'object', properties: { name: { type: 'string' }, body: { type: 'string' }, kind: { type: 'string' }, channel: { type: 'string' }, subject: { type: 'string' } }, required: ['name', 'body'] }],
  ['send_template', 'Envoyer un modèle de message à un contact : les variables sont remplacées, envoi par email et/ou WhatsApp selon le canal du modèle', { type: 'object', properties: { template_id: { type: 'integer' }, contact_id: { type: 'integer' }, channel: { type: 'string', description: 'email ou whatsapp (sinon celui du modèle)' } }, required: ['template_id', 'contact_id'] }],
  ['list_segments', 'Lister les segments de contacts sauvegardés (filtres enregistrés)', { type: 'object', properties: {} }],
  ['list_reminders', 'État des rappels automatiques d\'échéances : activation, jours (30/15/7…), canaux (email/WhatsApp), derniers envois', { type: 'object', properties: {} }],
  ['create_reminder_rule', 'Créer ou modifier la règle de rappels automatiques d\'échéances (contrats et paiements) : on, days (ex. 30,15,7), channels (email, whatsapp), msg_contract, msg_payment — réservé à l\'administrateur, exige confirm: true', { type: 'object', properties: { on: { type: 'boolean' }, days: { type: 'array', items: { type: 'integer' } }, channels: { type: 'array', items: { type: 'string' } }, msg_contract: { type: 'string' }, msg_payment: { type: 'string' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['confirm'] }],
  ['get_dashboard', 'Chiffres clés du tableau de bord : CA encaissé ce mois, primes à encaisser, contrats qui expirent (≤ 30 j), paiements en retard, contacts, tâches du jour, taux de renouvellement', { type: 'object', properties: {} }],
  // ----- v5.30 : contrôle total — suppressions (confirm obligatoire) -----
  ['delete_contact', 'Supprimer DÉFINITIVEMENT un contact et le retirer de toutes les listes — action irréversible, exige confirm: true', { type: 'object', properties: { id: { type: 'integer', description: 'id du contact' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_task', 'Supprimer une tâche — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_contract', 'Supprimer un contrat — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_payment', 'Supprimer un paiement — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_invoice', 'Supprimer un devis ou une facture — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_folder', 'Supprimer un dossier de classement — les contacts repassent « sans dossier » — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_template', 'Supprimer un modèle de message — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_segment', 'Supprimer un segment de contacts — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_appointment', 'Supprimer un rendez-vous de l\'agenda — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_doc', 'Supprimer un document ou une note vocale du client (fichier et fiche) — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  // ----- v5.30 : rendez-vous, alertes, documents -----
  ['list_appointments', 'Lister les rendez-vous de l\'agenda (filtre optionnel from/to en AAAA-MM-JJ)', { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'integer' } } }],
  ['update_appointment', 'Modifier un rendez-vous : status (prévu, fait, annulé, absent), start (AAAA-MM-JJ HH:MM), title, note, duration (minutes)', { type: 'object', properties: { id: { type: 'integer' }, status: { type: 'string' }, start: { type: 'string' }, title: { type: 'string' }, note: { type: 'string' }, duration: { type: 'integer' } }, required: ['id'] }],
  ['update_alert', 'Marquer une alerte comme lue (read) ou résolue (resolved)', { type: 'object', properties: { id: { type: 'integer' }, status: { type: 'string', description: 'read ou resolved' } }, required: ['id', 'status'] }],
  ['list_docs', 'Lister les documents et notes vocales des clients (filtre optionnel par contact)', { type: 'object', properties: { contact_id: { type: 'integer' }, limit: { type: 'integer' } } }],
  // ----- v5.30 : WhatsApp automatique — règles, file, pause -----
  ['list_wa_rules', 'Lister les règles de messages WhatsApp automatiques (relances contrats, paiements, nouveaux contacts) avec l\'état du plafond et de la pause', { type: 'object', properties: {} }],
  ['create_wa_rule', 'Créer une règle WhatsApp automatique : name, kind (contract, payment ou contact_new), days (déclenchement à J-days), hour (0-23), wdays (jours autorisés 1-7), template avec {prenom} {nom} {echeance} {montant} {contrat}', { type: 'object', properties: { name: { type: 'string' }, kind: { type: 'string', description: 'contract, payment ou contact_new' }, days: { type: 'integer' }, hour: { type: 'integer' }, wdays: { type: 'string' }, template: { type: 'string' }, active: { type: 'boolean' } }, required: ['name', 'kind', 'template'] }],
  ['update_wa_rule', 'Modifier une règle WhatsApp automatique : champs, ou active true/false pour l\'activer ou la suspendre', { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, kind: { type: 'string' }, days: { type: 'integer' }, hour: { type: 'integer' }, wdays: { type: 'string' }, template: { type: 'string' }, active: { type: 'boolean' } }, required: ['id'] }],
  ['delete_wa_rule', 'Supprimer une règle WhatsApp automatique et les envois en attente qu\'elle a planifiés — exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['list_wa_queue', 'Voir la file d\'attente des messages WhatsApp automatiques (statut, envoyés aujourd\'hui, plafond du jour, pause)', { type: 'object', properties: { limit: { type: 'integer' } } }],
  ['run_wa_queue', 'Traiter immédiatement la file WhatsApp : planifie les règles dues puis envoie dans la limite du plafond quotidien', { type: 'object', properties: {} }],
  ['set_wa_paused', 'Mettre les envois WhatsApp automatiques en pause (paused: true) ou les reprendre (paused: false)', { type: 'object', properties: { paused: { type: 'boolean' } }, required: ['paused'] }],
  // ----- v5.30 : utilisateurs (admin) -----
  ['list_users', 'Lister les utilisateurs du CRM (identifiant, nom affiché, rôle, accès, actif)', { type: 'object', properties: {} }],
  ['create_user', 'Créer un utilisateur : username, pass (4 caractères min), dname (nom affiché), role (admin ou user), perms — réservé administrateur, exige confirm: true', { type: 'object', properties: { username: { type: 'string' }, pass: { type: 'string' }, dname: { type: 'string' }, role: { type: 'string' }, perms: { type: 'array', items: { type: 'string' } }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['username', 'pass', 'confirm'] }],
  ['update_user', 'Modifier un utilisateur : nom affiché, mot de passe, rôle, activation, accès par rubriques — réservé administrateur, exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, dname: { type: 'string' }, pass: { type: 'string' }, role: { type: 'string' }, active: { type: 'boolean' }, perms: { type: 'array', items: { type: 'string' } }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  ['delete_user', 'Supprimer un compte utilisateur — impossible pour le dernier administrateur actif — réservé administrateur, exige confirm: true', { type: 'object', properties: { id: { type: 'integer' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['id', 'confirm'] }],
  // ----- v5.30 : réglages, historique, recherche -----
  ['get_settings', 'Lire les réglages du CRM (entreprise, consignes du chatbot, assistant IA, factures, WhatsApp) — les mots de passe et clés ne sont jamais renvoyés', { type: 'object', properties: {} }],
  ['update_settings', 'Modifier les réglages : settings { bot_consignes, bot_webhook_url, company_email, company_phone, company_address, invoice_terms, lang, ai_or_key, ai_or_model, ai_or_url } — réservé administrateur, exige confirm: true', { type: 'object', properties: { settings: { type: 'object', description: 'clés/valeurs à modifier' }, confirm: { type: 'boolean', description: 'obligatoire : true' } }, required: ['settings', 'confirm'] }],
  ['get_contact_history', 'Historique complet d\'un contact : activités, tâches, contrats, paiements, alertes', { type: 'object', properties: { id: { type: 'integer', description: 'id du contact' } }, required: ['id'] }],
  ['search_all', 'Recherche globale dans tout le CRM : contacts, contrats, devis/factures, paiements (un mot-clé q)', { type: 'object', properties: { q: { type: 'string', description: 'texte à chercher' } }, required: ['q'] }],
];

const mcpCall = async (name, a = {}) => {
  const lim = Math.min(200, Math.max(1, parseInt(a.limit, 10) || 20));
  const trim = c => c && { id: c.id, name: c.name, prenom: c.prenom, email: c.email, phone: c.phone, whatsapp: c.whatsapp, profile: c.profile, vous_etes: c.vous_etes, company: c.company, formation: c.formation, statut: c.statut, commentaire: c.commentaire, date_inscription: c.date_inscription, envois: c.envois, folder_id: c.folder_id, source: c.source, created: c.created };
  // dossier : accepte un id (folder_id) ou un nom (folder — créé au besoin)
  const folderOf = async a2 => {
    if (a2.folder_id) return parseInt(a2.folder_id) || null;
    const fn = String(a2.folder || a2.dossier || '').trim();
    if (!fn) return null;
    const exf = await one('SELECT id FROM folders WHERE lower(name)=lower(?)', fn.slice(0, 80));
    return exf ? exf.id : (await insert('folders', { name: fn.slice(0, 80) })).id;
  };
  // v5.29 : contrôles partagés par les nouveaux outils (plafond WhatsApp, config, format factures)
  const waTodayCount = async () => (await one("SELECT COUNT(*) n FROM wa_msgs WHERE dir='out' AND status='ok' AND created >= ?", todayStr())).n;
  const waReady = () => !!WAHA_URL || (WA_CHANNEL === 'cloud' && !!WA_CLOUD_TOKEN && !!WA_CLOUD_PHONE_ID);
  const invTrim = x => x && { id: x.id, contact_id: x.contact_id, type: x.type, number: x.number, status: x.status, tva: x.tva, total: x.total, created: x.created, items: (() => { try { return JSON.parse(x.items || '[]'); } catch { return []; } })() };
  switch (name) {
    case 'cal_slots': {
      const d0 = String(a.date || '').slice(0, 10);
      return { date: d0, slots: await slotsFor(d0) };
    }
    case 'cal_book': {
      const d0 = String(a.date || '').slice(0, 10), t0 = String(a.time || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d0) || !/^\d{2}:\d{2}$/.test(t0)) return { error: 'date (AAAA-MM-JJ) et time (HH:MM) requis' };
      const slots = await slotsFor(d0);
      if (!slots.includes(t0)) return { ok: 0, error: 'Créneau indisponible', slots };
      const r2 = await calBook(d0, t0, { name: a.name || a.contact, phone: a.phone, email: a.email }, a.duration, a.title || 'Rendez-vous', a.note, 'chatbot');
      return { ok: 1, appointment: r2.appointment, contact: r2.contact };
    }
    case 'list_contacts': {
      const s2 = String(a.q || '').trim();
      const w2 = [], p2 = [];
      if (s2) { w2.push('(name LIKE ? OR prenom LIKE ? OR email LIKE ? OR phone LIKE ? OR whatsapp LIKE ? OR profile LIKE ? OR company LIKE ? OR formation LIKE ? OR commentaire LIKE ?)'); for (let i = 0; i < 9; i++) p2.push('%' + s2 + '%'); }
      const fid = a.folder_id ? (parseInt(a.folder_id) || 0) : 0;
      if (fid) { w2.push('folder_id=?'); p2.push(fid); }
      const rows = await all('SELECT * FROM contacts' + (w2.length ? ' WHERE ' + w2.join(' AND ') : '') + ' ORDER BY id DESC LIMIT ?', ...p2, lim);
      return { count: rows.length, contacts: rows.map(trim) };
    }
    case 'get_contact': {
      const c = await one('SELECT * FROM contacts WHERE id=?', a.id);
      if (!c) return { error: 'Contact introuvable' };
      const [t, al, ct] = await Promise.all([
        all('SELECT id,title,due,done,created FROM tasks WHERE contact_id=? ORDER BY id DESC LIMIT 20', c.id),
        all('SELECT id,title,severity,status,created FROM alerts WHERE contact_id=? ORDER BY id DESC LIMIT 20', c.id),
        all('SELECT id,name,status,premium,expiry FROM contracts WHERE contact_id=? ORDER BY id DESC LIMIT 20', c.id)
      ]);
      return { contact: trim(c), tasks: t, alerts: al, contracts: ct };
    }
    case 'create_contact': {
      if (!a.name && !a.email && !a.phone) return { error: 'Au moins un nom, un email ou un téléphone est requis' };
      const c = await insert('contacts', { name: a.name || a.email || a.phone, prenom: a.prenom, email: a.email, phone: a.phone, whatsapp: a.whatsapp, profile: a.profile, vous_etes: a.vous_etes, company: a.company, formation: a.formation, statut: a.statut || 'Nouveau', commentaire: a.commentaire, date_inscription: a.date_inscription, envois: parseInt(a.envois) || 0, folder_id: await folderOf(a), source: a.source || 'Agent IA', tags: a.tags });
      await act(c.id, 'Système', 'Contact créé par un agent IA (MCP)');
      await audit(c.id, 'contacts', c.id, 'création', 'Agent IA (MCP)');
      await notify({ contact_id: c.id, source: 'system', type: 'lead', severity: 'info', title: 'Nouveau contact (agent IA) : ' + (c.name || ''), message: [c.formation ? 'Formation : ' + c.formation : '', c.company ? 'Entreprise : ' + c.company : ''].filter(Boolean).join(' · '), meta: { contact_id: c.id }, dedupe: 'mcp-lead:' + c.id + ':' + Date.now() });
      return { ok: 1, contact: trim(c) };
    }
    case 'update_contact': {
      const b = {}; for (const k of ['name', 'prenom', 'email', 'phone', 'whatsapp', 'profile', 'vous_etes', 'company', 'formation', 'statut', 'commentaire', 'date_inscription', 'source', 'tags', 'notes']) if (a[k] !== undefined) b[k] = a[k];
      if (a.envois !== undefined) b.envois = parseInt(a.envois) || 0;
      if (a.folder_id !== undefined || a.folder !== undefined || a.dossier !== undefined) b.folder_id = await folderOf(a);
      if (!Object.keys(b).length) return { error: 'Aucun champ à modifier' };
      const c = await update('contacts', a.id, b);
      if (c) await audit(c.id, 'contacts', c.id, 'modification', 'Agent IA (MCP)');
      return c ? { ok: 1, contact: trim(c) } : { error: 'Contact introuvable' };
    }
    case 'add_note': {
      if (!a.text) return { error: 'text requis' };
      await act(a.contact_id, a.type || 'Note', String(a.text).slice(0, 2000));
      await audit(a.contact_id, 'activities', null, 'note', 'Agent IA (MCP) : ' + String(a.text).slice(0, 80));
      return { ok: 1 };
    }
    case 'list_tasks': {
      const rows = a.contact_id ? await all('SELECT t.*, c.name contact_name FROM tasks t LEFT JOIN contacts c ON c.id=t.contact_id WHERE t.contact_id=? ORDER BY t.id DESC LIMIT ?', a.contact_id, lim) : await all('SELECT t.*, c.name contact_name FROM tasks t LEFT JOIN contacts c ON c.id=t.contact_id ORDER BY t.id DESC LIMIT ?', lim);
      return { count: rows.length, tasks: rows.map(x => ({ id: x.id, contact_id: x.contact_id, contact: x.contact_name, title: x.title, due: x.due, done: !!x.done })) };
    }
    case 'create_task': {
      if (!a.title) return { error: 'title requis' };
      const t = await insert('tasks', { contact_id: a.contact_id || null, title: String(a.title).slice(0, 300), due: a.due || null, done: 0 });
      await audit(a.contact_id || null, 'tasks', t.id, 'création', 'Agent IA (MCP) : ' + t.title);
      return { ok: 1, task: t };
    }
    case 'update_task': {
      const b = {}; if (a.title !== undefined) b.title = a.title; if (a.due !== undefined) b.due = a.due; if (a.done !== undefined) b.done = a.done ? 1 : 0;
      if (!Object.keys(b).length) return { error: 'Aucun champ à modifier' };
      const t = await update('tasks', a.id, b);
      return t ? { ok: 1, task: t } : { error: 'Tâche introuvable' };
    }
    case 'list_contracts': {
      const rows = a.contact_id ? await all('SELECT c.*, x.name contact_name FROM contracts c LEFT JOIN contacts x ON x.id=c.contact_id WHERE c.contact_id=? ORDER BY c.id DESC LIMIT ?', a.contact_id, lim) : await all('SELECT c.*, x.name contact_name FROM contracts c LEFT JOIN contacts x ON x.id=c.contact_id ORDER BY c.id DESC LIMIT ?', lim);
      return { count: rows.length, contracts: rows };
    }
    case 'list_payments': {
      const rows = a.contact_id ? await all('SELECT p.*, x.name contact_name FROM payments p LEFT JOIN contacts x ON x.id=p.contact_id WHERE p.contact_id=? ORDER BY p.id DESC LIMIT ?', a.contact_id, lim) : await all('SELECT p.*, x.name contact_name FROM payments p LEFT JOIN contacts x ON x.id=p.contact_id ORDER BY p.id DESC LIMIT ?', lim);
      return { count: rows.length, payments: rows };
    }
    case 'create_alert': {
      if (!a.title) return { error: 'title requis' };
      let cid = parseInt(a.contact_id) || null;
      if (!cid && a.contact_email) { const c = await one('SELECT id FROM contacts WHERE email=?', a.contact_email); cid = c?.id || null; }
      if (!cid && a.contact_phone) { const c = await one('SELECT id FROM contacts WHERE phone=?', a.contact_phone); cid = c?.id || null; }
      const d = await notify({ title: String(a.title).slice(0, 200), message: String(a.message || '').slice(0, 2000), severity: ['info', 'warning', 'critical'].includes(a.severity) ? a.severity : 'info', type: a.type || 'workflow', source: 'mcp', contact_id: cid, dedupe: a.dedupe || null, meta: a.meta && typeof a.meta === 'object' ? a.meta : {} });
      return { ok: 1, alert: d };
    }
    case 'list_alerts': {
      const rows = await all('SELECT a.*, c.name contact_name FROM alerts a LEFT JOIN contacts c ON c.id=a.contact_id WHERE (?1 IS NULL OR a.status=?1) AND (?2 IS NULL OR a.severity=?2) ORDER BY a.id DESC LIMIT ?', a.status || null, a.severity || null, lim);
      return { count: rows.length, alerts: rows.map(x => ({ ...x, meta: JSON.parse(x.meta || '{}') })) };
    }
    case 'list_folders': {
      const rows = await all('SELECT f.*, (SELECT COUNT(*) FROM contacts c WHERE c.folder_id=f.id) n FROM folders f ORDER BY lower(f.name)');
      return { count: rows.length, folders: rows };
    }
    case 'create_folder': {
      const nm = String(a.name || '').trim();
      if (!nm) return { error: 'name requis' };
      const exf = await one('SELECT id FROM folders WHERE lower(name)=lower(?)', nm.slice(0, 80));
      if (exf) return { ok: 1, folder: exf, note: 'Dossier déjà existant' };
      const f = await insert('folders', { name: nm.slice(0, 80) });
      return { ok: 1, folder: f };
    }
    case 'get_stats': {
      await maybeScan();
      const [tc, td, au, ce, pl] = await Promise.all([
        one('SELECT COUNT(*) n FROM contacts'), one('SELECT COUNT(*) n FROM tasks WHERE done=0 AND due IS NOT NULL AND due<=?', todayStr()),
        unreadCount(), one("SELECT COUNT(*) n FROM contracts WHERE status='actif' AND expiry IS NOT NULL AND expiry<=?", addDays(ALERT_DAYS)),
        one("SELECT COUNT(*) n FROM payments WHERE status NOT IN ('payé','annulé') AND due IS NOT NULL AND due<?", todayStr())
      ]);
      return { contacts: tc.n, tasks_due: td.n, alerts_unread: au, contracts_expiring: ce.n, payments_late: pl.n };
    }
    case 'list_trackers': return { count: 0, trackers: await all('SELECT id,name,workflow_id,workflow_name,node,mode,created FROM trackers ORDER BY id DESC') };
    case 'get_tracker_data': {
      const t = await one('SELECT id,name,workflow_name FROM trackers WHERE id=?', a.id);
      if (!t) return { error: 'Suivi introuvable' };
      const s = await one('SELECT created,total,kpis,rows FROM tracker_snapshots WHERE tracker_id=? ORDER BY id DESC LIMIT 1', a.id);
      return s ? { tracker: t, snapshot: { created: s.created, total: s.total, kpis: JSON.parse(s.kpis || '{}'), rows: JSON.parse(s.rows || '[]').slice(0, 50) } } : { tracker: t, note: 'Aucun archivage pour le moment : ouvrez ce suivi dans le CRM pour créer le premier.' };
    }
    case 'list_emails': {
      const s3 = String(a.q || '').trim();
      const w3 = [], p3 = [];
      if (s3) { w3.push('(from_name LIKE ? OR from_addr LIKE ? OR subject LIKE ? OR preview LIKE ?)'); for (let i = 0; i < 4; i++) p3.push('%' + s3 + '%'); }
      if (a.unread) w3.push('seen=0');
      const rows = await all('SELECT id,from_name,from_addr,subject,preview,received,seen FROM emails' + (w3.length ? ' WHERE ' + w3.join(' AND ') : '') + ' ORDER BY id DESC LIMIT ?', ...p3, lim);
      return { count: rows.length, unread: await mailUnread(), emails: rows };
    }
    case 'get_email': {
      const row = await one('SELECT * FROM emails WHERE id=?', a.id);
      if (!row) return { error: 'Email introuvable' };
      if (!row.seen) await run('UPDATE emails SET seen=1 WHERE id=?', a.id);
      return { id: row.id, from: (row.from_name || '') + ' <' + (row.from_addr || '') + '>', subject: row.subject, received: row.received, text: String(row.body || row.preview || '').slice(0, 8000) };
    }
    case 'delete_email': {
      const row = await one('SELECT uid FROM emails WHERE id=?', a.id);
      if (!row) return { error: 'Email introuvable' };
      await mailForget(row.uid);
      await mailAlertsOff([row.uid]);
      await run('DELETE FROM emails WHERE id=?', a.id);
      return { ok: 1, deleted: a.id };
    }
    case 'send_email': {
      const r2 = await mailSend({ to: a.to, subject: a.subject, body: a.body, sig: a.sig });
      return r2.error ? r2 : { ok: 1, id: r2.id, to: r2.to, subject: r2.subject, note: "email archivé dans l'onglet « Envoyés »" };
    }
    case 'list_sent_emails': {
      const s2 = String(a.q || '').trim().toLowerCase();
      const rows = await all('SELECT id,to_addr,subject,preview,sent FROM mail_sent ORDER BY id DESC LIMIT ?', lim);
      const flt = rows.filter(x => !s2 || [x.to_addr, x.subject, x.preview].some(v => String(v || '').toLowerCase().includes(s2)));
      return { count: flt.length, sent: flt };
    }
    // ===== v5.29 : devis & factures =====
    case 'list_invoices': {
      const w2 = [], p2 = [];
      if (a.contact_id) { w2.push('contact_id=?'); p2.push(parseInt(a.contact_id) || 0); }
      if (a.type) { w2.push('type=?'); p2.push(a.type === 'facture' ? 'facture' : 'devis'); }
      if (a.status) { w2.push('status=?'); p2.push(String(a.status)); }
      const rows = await all('SELECT * FROM invoices' + (w2.length ? ' WHERE ' + w2.join(' AND ') : '') + ' ORDER BY id DESC LIMIT ?', ...p2, lim);
      return { count: rows.length, invoices: rows.map(invTrim) };
    }
    case 'get_invoice': {
      const x = await one('SELECT * FROM invoices WHERE id=?', a.id);
      if (!x) return { error: 'Devis ou facture introuvable (id ' + a.id + ').' };
      const c0 = x.contact_id ? await one('SELECT id,name,email,phone FROM contacts WHERE id=?', x.contact_id) : null;
      return { invoice: invTrim(x), client: c0, sign_status: x.sign_status || null };
    }
    case 'create_invoice': {
      const c0 = await one('SELECT id FROM contacts WHERE id=?', a.contact_id);
      if (!c0) return { error: 'Contact introuvable — donnez un contact_id valide.' };
      const its = Array.isArray(a.items) ? a.items.slice(0, 100) : [];
      if (!its.length) return { error: 'Au moins une ligne est requise (items : desc, qty, price).' };
      const type0 = a.type === 'facture' ? 'facture' : 'devis';
      const tva = Math.max(0, Math.min(100, +a.tva || 19));
      let tot = 0; for (const it0 of its) tot += (+it0.qty || 0) * (+it0.price || 0);
      const num0 = await invoiceNum(type0);
      const d = await insert('invoices', { contact_id: parseInt(a.contact_id) || null, type: type0, number: num0, items: JSON.stringify(its), tva, total: Math.round(tot * (1 + tva / 100) * 100) / 100, status: ['brouillon', 'envoyé', 'payé', 'annulé'].includes(a.status) ? a.status : 'brouillon' });
      await audit(d.contact_id, 'invoices', d.id, 'création', 'via MCP : ' + (type0 === 'facture' ? 'Facture ' : 'Devis ') + num0);
      emit('invoice.created', d);
      return { ok: 1, invoice: invTrim(d) };
    }
    case 'update_invoice': {
      const cur = await one('SELECT * FROM invoices WHERE id=?', a.id);
      if (!cur) return { error: 'Devis ou facture introuvable (id ' + a.id + ').' };
      const b = {};
      if (a.status !== undefined) { if (!['brouillon', 'envoyé', 'payé', 'annulé'].includes(a.status)) return { error: 'Statut invalide : brouillon, envoyé, payé ou annulé.' }; b.status = a.status; }
      if (a.note !== undefined) b.note = String(a.note).slice(0, 2000);
      let its = null;
      try { its = a.items !== undefined ? (Array.isArray(a.items) ? a.items : JSON.parse(a.items)) : null; } catch { return { error: 'items doit être un tableau de lignes (desc, qty, price).' }; }
      if (its) b.items = JSON.stringify(its.slice(0, 100));
      if (its || a.tva !== undefined) {
        const arr = its || (() => { try { return JSON.parse(cur.items || '[]'); } catch { return []; } })();
        const tva0 = a.tva !== undefined ? Math.max(0, Math.min(100, +a.tva || 0)) : (+cur.tva || 0);
        let tot = 0; for (const it0 of arr) tot += (+it0.qty || 0) * (+it0.price || 0);
        b.tva = tva0;
        b.total = Math.round(tot * (1 + tva0 / 100) * 100) / 100;
      }
      const d = await update('invoices', a.id, b);
      await audit(cur.contact_id, 'invoices', a.id, 'modification', 'via MCP : ' + (cur.number || ''));
      emit('invoice.updated', d);
      return { ok: 1, invoice: invTrim(d) };
    }
    case 'send_invoice_email': {
      const x = await one('SELECT * FROM invoices WHERE id=?', a.id);
      if (!x) return { error: 'Devis ou facture introuvable (id ' + a.id + ').' };
      const c0 = x.contact_id ? await one('SELECT * FROM contacts WHERE id=?', x.contact_id) : null;
      const em = String(a.to || (c0 && c0.email) || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return { error: 'Aucune adresse email valide — complétez la fiche du client ou passez le paramètre to.' };
      const buf0 = await invoicePdf(x.id);
      if (!buf0) return { error: 'Génération du PDF impossible.' };
      const doc0 = x.type === 'facture' ? 'Facture' : 'Devis';
      const r2 = await mailSend({ to: em, subject: doc0 + ' ' + (x.number || ''), body: 'Bonjour' + (c0 && c0.name ? ' ' + c0.name : '') + ',\n\nVeuillez trouver en pièce jointe notre ' + doc0.toLowerCase() + ' ' + (x.number || '') + '.\n\nCordialement,', rawAtts: [{ filename: doc0.toLowerCase() + '-' + (x.number || x.id) + '.pdf', type: 'application/pdf', data: buf0 }] });
      if (r2.error) return { error: 'Envoi impossible : ' + r2.error };
      if (x.status === 'brouillon') await run('UPDATE invoices SET status=? WHERE id=?', 'envoyé', x.id);
      if (c0) await act(c0.id, 'Email', 'via MCP : ' + doc0 + ' ' + (x.number || '') + ' envoyé à ' + em);
      await audit(x.contact_id, 'invoices', x.id, 'envoi email', 'via MCP : à ' + em);
      return { ok: 1, to: em };
    }
    case 'get_invoice_pdf_url': {
      const x = await one('SELECT id,type,number FROM invoices WHERE id=?', a.id);
      if (!x) return { error: 'Devis ou facture introuvable (id ' + a.id + ').' };
      const base = String(env.PUBLIC_URL || '').replace(/\/+$/, '');
      return { url: base + '/api/invoices/' + x.id + '/pdf', file: (x.type === 'facture' ? 'facture-' : 'devis-') + (x.number || x.id) + '.pdf', note: 'téléchargeable avec la clé API (Authorization: Bearer) ou une session CRM' };
    }
    // ===== v5.29 : contrats & paiements =====
    case 'create_contract': {
      const c0 = await one('SELECT id FROM contacts WHERE id=?', a.contact_id);
      if (!c0) return { error: 'Contact introuvable — donnez un contact_id valide.' };
      if (!String(a.name || '').trim()) return { error: 'Le nom du contrat est requis.' };
      const d = await insert('contracts', { contact_id: parseInt(a.contact_id) || null, name: String(a.name).slice(0, 120), premium: +a.premium || 0, expiry: a.expiry || null, start: a.start || null, status: String(a.status || 'actif').slice(0, 30) });
      await audit(d.contact_id, 'contracts', d.id, 'création', 'via MCP : ' + d.name);
      emit('contracts.created', d);
      return { ok: 1, contract: d };
    }
    case 'update_contract': {
      const cur = await one('SELECT * FROM contracts WHERE id=?', a.id);
      if (!cur) return { error: 'Contrat introuvable (id ' + a.id + ').' };
      const b = {};
      if (a.name !== undefined) b.name = String(a.name).slice(0, 120);
      if (a.status !== undefined) b.status = String(a.status).slice(0, 30);
      if (a.expiry !== undefined) b.expiry = a.expiry || null;
      if (a.start !== undefined) b.start = a.start || null;
      if (a.premium !== undefined) b.premium = +a.premium || 0;
      const d = await update('contracts', a.id, b);
      await audit(cur.contact_id, 'contracts', a.id, 'modification', 'via MCP : ' + (d.name || ''));
      emit('contracts.updated', d);
      return { ok: 1, contract: d };
    }
    case 'create_payment': {
      const c0 = await one('SELECT id FROM contacts WHERE id=?', a.contact_id);
      if (!c0) return { error: 'Contact introuvable — donnez un contact_id valide.' };
      if (!(+a.amount > 0)) return { error: 'Le montant (amount) doit être supérieur à 0.' };
      const d = await insert('payments', { contact_id: parseInt(a.contact_id) || null, label: String(a.label).slice(0, 160), amount: +a.amount, due: a.due || todayStr(), status: 'à payer' });
      await audit(d.contact_id, 'payments', d.id, 'création', 'via MCP : ' + d.label);
      emit('payments.created', d);
      return { ok: 1, payment: d };
    }
    case 'update_payment': {
      const cur = await one('SELECT * FROM payments WHERE id=?', a.id);
      if (!cur) return { error: 'Paiement introuvable (id ' + a.id + ').' };
      const b = {};
      if (a.label !== undefined) b.label = String(a.label).slice(0, 160);
      if (a.amount !== undefined) b.amount = +a.amount || cur.amount;
      if (a.due !== undefined) b.due = a.due || cur.due;
      if (a.status !== undefined) {
        if (!['à payer', 'payé', 'annulé'].includes(a.status)) return { error: 'Statut invalide : à payer, payé ou annulé.' };
        b.status = a.status;
        if (a.status === 'payé' && !cur.paid_at) b.paid_at = todayStr(); // marquer comme payé → date du jour
      }
      const d = await update('payments', a.id, b);
      await audit(cur.contact_id, 'payments', a.id, 'modification', 'via MCP : ' + (d.label || '') + (b.status ? ' → ' + b.status : ''));
      return { ok: 1, payment: d };
    }
    // ===== v5.29 : WhatsApp (unitaire + groupé, plafond quotidien) =====
    case 'send_whatsapp': {
      const c = await one('SELECT * FROM contacts WHERE id=?', a.contact_id);
      if (!c) return { error: 'Contact introuvable — donnez un contact_id valide.' };
      const msg = String(a.message || '').trim().slice(0, 4000);
      if (!msg) return { error: 'Le message est requis.' };
      if (!waReady()) return { error: "WhatsApp non configuré — ajoutez WAHA_URL (ou le canal cloud avec WA_CLOUD_TOKEN et WA_CLOUD_PHONE_ID) dans les variables du serveur." };
      const chat = wahaChatId(c.whatsapp || c.phone || '');
      if (!chat) return { error: "Ce contact n'a pas de numéro WhatsApp valide." };
      if ((await waTodayCount()) >= WA_DAILY_MAX) return { error: "Plafond quotidien d'envois WhatsApp atteint (" + WA_DAILY_MAX + "/jour) — le message attendra demain, ou augmentez WA_DAILY_MAX." };
      const r2 = await waSendText(chat, msg, 'Agent IA (MCP)');
      if (!r2 || !r2.ok) return { error: 'Envoi impossible : ' + ((r2 && (r2.error || r2.detail)) || 'WAHA injoignable') };
      await act(c.id, 'whatsapp', 'Message WhatsApp envoyé via MCP : ' + msg.slice(0, 100));
      await audit(c.id, 'contacts', c.id, 'whatsapp', 'via MCP : envoi à ' + chat);
      return { ok: 1, chat, to: c.name || '' };
    }
    case 'send_whatsapp_bulk': {
      if (a.confirm !== true) return { error: 'Envoi groupé non confirmé — renvoyez l\'appel avec confirm: true.' };
      const msg = String(a.message || '').trim().slice(0, 4000);
      if (!msg) return { error: 'Le message est requis.' };
      if (!waReady()) return { error: "WhatsApp non configuré — ajoutez WAHA_URL (ou le canal cloud) dans les variables du serveur." };
      let ids = (Array.isArray(a.ids) ? a.ids : []).map(x => parseInt(x, 10)).filter(x => x > 0).slice(0, 500);
      if (a.folder_id && !ids.length) {
        const f0 = parseInt(a.folder_id) || 0;
        if (!f0) return { error: 'folder_id invalide.' };
        ids = (await all('SELECT id FROM contacts WHERE folder_id=? ORDER BY id', f0)).map(x => x.id);
      }
      if (!ids.length) return { error: 'Aucun destinataire — passez ids (liste de contacts) ou folder_id (dossier).' };
      let sent = 0, failed = 0, skipped = 0, capped = 0;
      const res = [];
      for (const cid of ids) {
        const c = await one('SELECT id,name,phone,whatsapp,optout_wa FROM contacts WHERE id=?', cid);
        if (!c) { skipped++; res.push({ id: cid, error: 'introuvable' }); continue; }
        const chat = wahaChatId(c.whatsapp || c.phone || '');
        if (!chat) { skipped++; res.push({ id: cid, name: c.name, error: 'pas de numéro WhatsApp valide' }); continue; }
        if (c.optout_wa) { skipped++; res.push({ id: cid, name: c.name, error: 'désinscrit WhatsApp' }); continue; }
        if ((await waTodayCount()) >= WA_DAILY_MAX) { capped++; continue; }
        const r2 = await waSendText(chat, persTxt(msg, c), 'Agent IA (MCP)');
        if (r2 && r2.ok) { sent++; res.push({ id: cid, name: c.name, ok: 1 }); await act(c.id, 'whatsapp', 'Message WhatsApp groupé envoyé via MCP : ' + msg.slice(0, 100)); }
        else { failed++; res.push({ id: cid, name: c.name, error: (r2 && (r2.error || r2.detail)) || 'WAHA injoignable' }); }
        await new Promise(z0 => setTimeout(z0, WA_BULK_MS)); // pause anti-blocage, comme l'envoi groupé manuel
      }
      await audit(null, 'contacts', null, 'whatsapp', 'via MCP : envoi groupé — ' + sent + ' envoyé(s), ' + failed + ' échec(s), ' + skipped + ' ignoré(s), ' + capped + ' reportés (plafond)');
      return { ok: 1, sent, failed, skipped, capped, quota_max: WA_DAILY_MAX, results: res.slice(0, 200) };
    }
    // ===== v5.29 : modèles & segments =====
    case 'list_templates': {
      const rows = await all('SELECT id,name,kind,channel,subject FROM templates ORDER BY kind,id');
      return { count: rows.length, templates: rows };
    }
    case 'create_template': {
      const nm = String(a.name || '').trim().slice(0, 80);
      if (!nm || !String(a.body || '').trim()) return { error: 'Le nom et le texte du modèle sont requis.' };
      const ins = await insert('templates', { name: nm, kind: ['relance', 'bienvenue', 'renouvellement', 'autre'].includes(a.kind) ? a.kind : 'autre', channel: ['email', 'whatsapp', 'both'].includes(a.channel) ? a.channel : 'both', subject: String(a.subject || '').slice(0, 200), body: String(a.body).slice(0, 4000), created: tsStr(new Date()) });
      await audit(null, 'templates', ins.id, 'création', 'via MCP : ' + nm);
      return { ok: 1, template: { id: ins.id, name: nm } };
    }
    case 'send_template': {
      const t0 = await one('SELECT * FROM templates WHERE id=?', a.template_id);
      if (!t0) return { error: 'Modèle introuvable (id ' + a.template_id + ').' };
      const c = await one('SELECT * FROM contacts WHERE id=?', a.contact_id);
      if (!c) return { error: 'Contact introuvable — donnez un contact_id valide.' };
      const v = { prenom: String(c.prenom || String(c.name || '').split(' ')[0] || 'client').trim(), nom: c.name || '', echeance: a.echeance || '', montant: a.montant || '', contrat: a.contrat || '', entreprise: c.company || '' };
      const txt = tplRender(t0.body, v);
      const chan = a.channel === 'email' || a.channel === 'whatsapp' ? a.channel : (t0.channel || 'both');
      const out = {};
      if ((chan === 'email' || chan === 'both') && String(c.email || '').trim()) {
        const r2 = await mailSend({ to: c.email, subject: tplRender(t0.subject || 'Message de votre conseiller', v), body: txt });
        out.email = r2.error ? 'erreur : ' + r2.error : 'envoyé';
      }
      const chat = wahaChatId(c.whatsapp || c.phone || '');
      if ((chan === 'whatsapp' || chan === 'both') && chat) {
        if (!waReady()) out.whatsapp = 'erreur : WhatsApp non configuré';
        else if ((await waTodayCount()) >= WA_DAILY_MAX) out.whatsapp = 'erreur : plafond quotidien atteint';
        else { const r2 = await waSendText(chat, txt, 'Agent IA (MCP)'); out.whatsapp = r2 && r2.ok ? 'envoyé' : 'erreur : ' + ((r2 && (r2.error || r2.detail)) || 'injoignable'); }
      }
      if (!Object.keys(out).length) return { error: 'Aucun canal disponible : vérifiez l\'email ou le numéro WhatsApp du contact (canal du modèle : ' + chan + ').' };
      await act(c.id, 'système', 'Modèle « ' + t0.name + ' » envoyé via MCP : ' + JSON.stringify(out));
      await audit(c.id, 'contacts', c.id, 'message', 'via MCP : modèle « ' + t0.name + ' » — ' + JSON.stringify(out));
      return { ok: 1, contact: c.name || '', channel: chan, text: txt, results: out };
    }
    case 'list_segments': {
      const rows = await all('SELECT id,name,creator,created FROM segments ORDER BY id');
      return { count: rows.length, segments: rows };
    }
    // ===== v5.29 : rappels automatiques & tableau de bord =====
    case 'list_reminders': {
      const S0 = Object.fromEntries((await all("SELECT key,value FROM settings WHERE key IN ('remind_on','remind_days','remind_channels','remind_msg_contract','remind_msg_payment')")).map(x => [x.key, x.value]));
      const hist = await all("SELECT sent,kind,days,channel,status,who FROM reminders WHERE channel != 'push' ORDER BY id DESC LIMIT 10");
      return { on: S0.remind_on !== '0', days: String(S0.remind_days || '30,15,7').split(',').map(x => parseInt(x, 10) || 0).filter(n0 => n0 > 0 && n0 <= 90), channels: String(S0.remind_channels || 'email,whatsapp').split(',').map(x => x.trim()).filter(x0 => ['email', 'whatsapp'].includes(x0)), msg_contract: S0.remind_msg_contract || '', msg_payment: S0.remind_msg_payment || '', derniers_envois: hist };
    }
    case 'create_reminder_rule': {
      if (a.confirm !== true) return { error: 'Modification des rappels réservée à l\'administrateur — renvoyez l\'appel avec confirm: true.' };
      const setK = async (k, v) => { await run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v)); };
      if (a.on !== undefined) await setK('remind_on', a.on ? '1' : '0');
      if (a.days !== undefined) await setK('remind_days', (Array.isArray(a.days) ? a.days.join(',') : String(a.days)).split(',').map(x => parseInt(x, 10) || 0).filter(n0 => n0 > 0 && n0 <= 90).join(','));
      if (a.channels !== undefined) await setK('remind_channels', (Array.isArray(a.channels) ? a.channels : String(a.channels).split(',')).map(x => String(x).trim()).filter(x0 => ['email', 'whatsapp'].includes(x0)).join(','));
      if (a.msg_contract !== undefined) await setK('remind_msg_contract', String(a.msg_contract).slice(0, 2000));
      if (a.msg_payment !== undefined) await setK('remind_msg_payment', String(a.msg_payment).slice(0, 2000));
      await audit(null, 'settings', null, 'modification', 'via MCP : règle de rappels automatiques mise à jour');
      return { ok: 1 };
    }
    case 'get_dashboard': {
      const T9 = todayStr(), ym = T9.slice(0, 7), until30 = addDays(30);
      const [tc, td, ex30, pl, ca, enc, renT, renR] = await Promise.all([
        one('SELECT COUNT(*) n FROM contacts'),
        one('SELECT COUNT(*) n FROM tasks WHERE done=0 AND due IS NOT NULL AND due<=?', T9),
        one("SELECT COUNT(*) n FROM contracts WHERE status='actif' AND expiry IS NOT NULL AND expiry<=?", until30),
        one("SELECT COUNT(*) n FROM payments WHERE status NOT IN ('payé','annulé') AND due IS NOT NULL AND due<?", T9),
        one("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status='payé' AND paid_at LIKE ?", ym + '%'),
        one("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status NOT IN ('payé','annulé')"),
        one('SELECT COUNT(*) n FROM contracts WHERE expiry IS NOT NULL AND expiry<=? AND expiry>=?', T9, addDays(-180)),
        one('SELECT COUNT(*) n FROM contracts c1 WHERE c1.expiry IS NOT NULL AND c1.expiry<=? AND c1.expiry>=? AND EXISTS(SELECT 1 FROM contracts c2 WHERE c2.contact_id=c1.contact_id AND c2.id!=c1.id AND c2.expiry IS NOT NULL AND c2.expiry>=?)', T9, addDays(-180), T9),
      ]);
      return { contacts: tc.n, taches_du_jour: td.n, alertes_non_lues: await unreadCount(), ca_mois: ca.s || 0, primes_a_encaisser: enc.s || 0, contrats_expirant_30j: ex30.n, paiements_en_retard: pl.n, taux_renouvellement_6mois: renT.n ? Math.round((renR.n / renT.n) * 100) + ' %' : null };
    }
    // ===== v5.30 : contrôle total — suppressions (confirm obligatoire, tracées) =====
    case 'delete_contact': case 'delete_task': case 'delete_contract': case 'delete_payment': case 'delete_invoice': case 'delete_folder': case 'delete_template': case 'delete_segment': {
      if (a.confirm !== true) return { error: 'Suppression non confirmée — renvoyez l\'appel avec confirm: true.' };
      const tbl = { delete_contact: 'contacts', delete_task: 'tasks', delete_contract: 'contracts', delete_payment: 'payments', delete_invoice: 'invoices', delete_folder: 'folders', delete_template: 'templates', delete_segment: 'segments' }[name];
      const old = await one('SELECT * FROM ' + tbl + ' WHERE id=?', a.id);
      if (!old) return { error: 'Élément introuvable (id ' + a.id + ').' };
      if (name === 'delete_folder') await run('UPDATE contacts SET folder_id=NULL WHERE folder_id=?', a.id);
      await run('DELETE FROM ' + tbl + ' WHERE id=?', a.id);
      await audit(old.contact_id || (name === 'delete_contact' ? old.id : null), tbl, a.id, 'suppression', 'via MCP : ' + (old.name || old.title || old.label || old.number || ''));
      emit(tbl + '.deleted', { id: a.id });
      return { ok: 1, deleted: a.id };
    }
    case 'delete_appointment': {
      if (a.confirm !== true) return { error: 'Suppression non confirmée — renvoyez l\'appel avec confirm: true.' };
      const old = await one('SELECT * FROM appointments WHERE id=?', a.id);
      if (!old) return { error: 'Rendez-vous introuvable (id ' + a.id + ').' };
      await run('DELETE FROM appointments WHERE id=?', a.id);
      await audit(old.contact_id, 'appointments', a.id, 'suppression', 'via MCP : ' + (old.title || ''));
      return { ok: 1 };
    }
    case 'delete_doc': {
      if (a.confirm !== true) return { error: 'Suppression non confirmée — renvoyez l\'appel avec confirm: true.' };
      const drow = await one('SELECT * FROM docs WHERE id=?', a.id);
      if (!drow) return { error: 'Document introuvable (id ' + a.id + ').' };
      try { fs.unlinkSync(DOCS_DIR + '/' + drow.id); } catch {}
      await run('DELETE FROM docs WHERE id=?', a.id);
      await audit(drow.contact_id || null, 'docs', a.id, 'suppression', 'via MCP : ' + (drow.name || ''));
      return { ok: 1 };
    }
    // ===== v5.30 : rendez-vous, alertes, documents =====
    case 'list_appointments': {
      const from = String(a.from || '').slice(0, 10), to = String(a.to || '').slice(0, 10);
      const rows = from && to
        ? await all('SELECT t.*, c.name contact_name FROM appointments t LEFT JOIN contacts c ON c.id=t.contact_id WHERE t.start >= ? AND t.start < ? ORDER BY t.start', from, to)
        : await all('SELECT t.*, c.name contact_name FROM appointments t LEFT JOIN contacts c ON c.id=t.contact_id ORDER BY t.start DESC LIMIT ?', lim);
      return { count: rows.length, appointments: rows };
    }
    case 'update_appointment': {
      const row = await one('SELECT * FROM appointments WHERE id=?', a.id);
      if (!row) return { error: 'Rendez-vous introuvable (id ' + a.id + ').' };
      if (a.status !== undefined && !['prévu', 'fait', 'annulé', 'absent'].includes(a.status)) return { error: 'Statut invalide : prévu, fait, annulé ou absent.' };
      const st = a.status !== undefined ? a.status : row.status;
      const st0 = a.start ? String(a.start).slice(0, 16).replace('T', ' ') : row.start;
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(st0)) return { error: 'Date invalide — format attendu AAAA-MM-JJ HH:MM.' };
      await run('UPDATE appointments SET status=?, start=?, title=?, note=?, duration=? WHERE id=?', st, st0, a.title !== undefined ? String(a.title).slice(0, 200) : row.title, a.note !== undefined ? String(a.note).slice(0, 2000) : row.note, a.duration !== undefined ? Math.min(480, Math.max(5, parseInt(a.duration, 10) || row.duration)) : row.duration, a.id);
      await audit(row.contact_id, 'appointments', a.id, 'modification', 'via MCP : ' + (st !== row.status ? 'statut ' + st : '') + ' · ' + st0);
      return { ok: 1, appointment: await one('SELECT * FROM appointments WHERE id=?', a.id) };
    }
    case 'update_alert': {
      const row = await one('SELECT * FROM alerts WHERE id=?', a.id);
      if (!row) return { error: 'Alerte introuvable (id ' + a.id + ').' };
      if (!['read', 'resolved'].includes(a.status)) return { error: 'Statut invalide : read (lue) ou resolved (résolue).' };
      await run('UPDATE alerts SET status=? WHERE id=?', a.status, a.id);
      await audit(row.contact_id || null, 'alerts', a.id, 'modification', 'via MCP : statut ' + a.status);
      return { ok: 1 };
    }
    case 'list_docs': {
      const rows = a.contact_id
        ? await all('SELECT id,name,mime,size,uploaded_by,created,contact_id,folder_id FROM docs WHERE contact_id=? ORDER BY id DESC LIMIT ?', parseInt(a.contact_id) || 0, lim)
        : await all('SELECT id,name,mime,size,uploaded_by,created,contact_id,folder_id FROM docs ORDER BY id DESC LIMIT ?', lim);
      return { count: rows.length, docs: rows };
    }
    // ===== v5.30 : WhatsApp automatique — règles, file, pause =====
    case 'list_wa_rules': {
      const rows = await all("SELECT r.*, (SELECT COUNT(*) FROM wa_queue q WHERE q.rule_id=r.id AND q.status='envoyé') sent, (SELECT COUNT(*) FROM wa_queue q WHERE q.rule_id=r.id AND q.status='en attente') pending FROM wa_rules r ORDER BY r.id");
      return { rules: rows, daily_max: WA_DAILY_MAX, bulk_ms: WA_BULK_MS, paused: (await getSetting('wa_paused')) === '1' };
    }
    case 'create_wa_rule': {
      const nm = String(a.name || '').trim().slice(0, 80);
      const kind = ['contract', 'payment', 'contact_new'].includes(a.kind) ? a.kind : null;
      if (!nm || !kind || !String(a.template || '').trim()) return { error: 'Nom, type de règle (contract, payment ou contact_new) et modèle de message requis.' };
      const h0r = parseInt(a.hour, 10);
      const ins = await insert('wa_rules', { name: nm, kind, days: Math.min(365, Math.max(0, parseInt(a.days, 10) || 0)), hour: isNaN(h0r) ? 9 : Math.min(23, Math.max(0, h0r)), wdays: String(a.wdays || '1,2,3,4,5').slice(0, 20), template: String(a.template).slice(0, 2000), active: a.active === false ? 0 : 1, created: tsStr(new Date()) });
      await audit(null, 'wa_rules', ins.id, 'création', 'via MCP : ' + nm);
      return { ok: 1, rule: ins };
    }
    case 'update_wa_rule': {
      const row = await one('SELECT * FROM wa_rules WHERE id=?', a.id);
      if (!row) return { error: 'Règle introuvable (id ' + a.id + ').' };
      if (a.active !== undefined) {
        await run('UPDATE wa_rules SET active=? WHERE id=?', a.active ? 1 : 0, a.id);
        await audit(null, 'wa_rules', a.id, 'modification', 'via MCP : règle ' + (a.active ? 'activée' : 'suspendue'));
        return { ok: 1, active: !!a.active };
      }
      const h0u = a.hour !== undefined ? parseInt(a.hour, 10) : NaN;
      await run('UPDATE wa_rules SET name=?, kind=?, days=?, hour=?, wdays=?, template=? WHERE id=?', String(a.name || row.name).slice(0, 80) || row.name, ['contract', 'payment', 'contact_new'].includes(a.kind) ? a.kind : row.kind, a.days !== undefined ? Math.min(365, Math.max(0, parseInt(a.days, 10) || 0)) : row.days, isNaN(h0u) ? row.hour : Math.min(23, Math.max(0, h0u)), a.wdays !== undefined ? String(a.wdays).slice(0, 20) : row.wdays, a.template !== undefined ? String(a.template).slice(0, 2000) : row.template, a.id);
      await audit(null, 'wa_rules', a.id, 'modification', 'via MCP : ' + row.name);
      return { ok: 1 };
    }
    case 'delete_wa_rule': {
      if (a.confirm !== true) return { error: 'Suppression non confirmée — renvoyez l\'appel avec confirm: true.' };
      const row = await one('SELECT * FROM wa_rules WHERE id=?', a.id);
      if (!row) return { error: 'Règle introuvable (id ' + a.id + ').' };
      await run('DELETE FROM wa_rules WHERE id=?', a.id);
      await run("DELETE FROM wa_queue WHERE rule_id=? AND status IN ('en attente', 'ignoré')", a.id);
      await audit(null, 'wa_rules', a.id, 'suppression', 'via MCP : ' + row.name);
      return { ok: 1 };
    }
    case 'list_wa_queue': {
      const rows = await all('SELECT q.*, r.name rule_name, c.name contact_name FROM wa_queue q LEFT JOIN wa_rules r ON r.id=q.rule_id LEFT JOIN contacts c ON c.id=q.contact_id ORDER BY q.id DESC LIMIT ?', lim);
      const sent0 = (await one("SELECT COUNT(*) n FROM wa_queue WHERE status='envoyé' AND sent_at LIKE ?", todayStr() + '%')).n;
      return { queue: rows, sent_today: sent0, daily_max: WA_DAILY_MAX, paused: (await getSetting('wa_paused')) === '1' };
    }
    case 'run_wa_queue': {
      const sc = await waScanRules();
      const wk = await waWorker();
      await audit(null, 'wa_queue', null, 'exécution', 'via MCP : file traitée — ' + (sc || 0) + ' message(s) planifié(s)');
      return { ok: 1, queued: sc, ...wk, daily_max: WA_DAILY_MAX };
    }
    case 'set_wa_paused': {
      const on = a.paused !== false; // défaut : mettre en pause
      await setSetting('wa_paused', on ? '1' : '0');
      await audit(null, 'settings', null, 'modification', 'via MCP : envois automatiques ' + (on ? 'en pause' : 'repris'));
      return { ok: 1, paused: on };
    }
    // ===== v5.30 : utilisateurs (admin, confirm obligatoire) =====
    case 'list_users': {
      const rows = await all('SELECT id,username,dname,role,perms,active,created,last_login FROM users ORDER BY id');
      return { count: rows.length, users: rows.map(u => ({ ...u, perms: permsOf(u) })) };
    }
    case 'create_user': {
      if (a.confirm !== true) return { error: 'Création d\'utilisateur réservée à l\'administrateur — renvoyez l\'appel avec confirm: true.' };
      const un = String(a.username || '').trim();
      if (!un || /\s/.test(un)) return { error: 'Identifiant invalide (non vide, sans espaces).' };
      if (String(a.pass || '').length < 4) return { error: 'Mot de passe : 4 caractères minimum.' };
      if (await one('SELECT id FROM users WHERE lower(username)=lower(?)', un)) return { error: 'Cet identifiant existe déjà.' };
      const role = a.role === 'admin' ? 'admin' : 'user';
      const perms = role === 'admin' ? '["all"]' : JSON.stringify(a.perms === undefined ? DEF_PERMS : normPerms(a.perms));
      const ins = await run('INSERT INTO users(username,dname,pass,role,perms,active,created) VALUES(?,?,?,?,?,1,?)', un, String(a.dname || '').trim().slice(0, 80) || null, hashPass(a.pass), role, perms, tsStr(new Date()));
      await audit(null, 'users', ins.lastInsertRowid, 'création', 'via MCP : ' + un);
      return { ok: 1, id: ins.lastInsertRowid };
    }
    case 'update_user': {
      if (a.confirm !== true) return { error: 'Modification d\'utilisateur réservée à l\'administrateur — renvoyez l\'appel avec confirm: true.' };
      const tgt = await one('SELECT * FROM users WHERE id=?', a.id);
      if (!tgt) return { error: 'Utilisateur introuvable (id ' + a.id + ').' };
      const lastAdmin = (await one("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1")).n <= 1 && tgt.role === 'admin' && tgt.active == 1;
      if (a.dname !== undefined) await run('UPDATE users SET dname=? WHERE id=?', String(a.dname).trim().slice(0, 80) || null, a.id);
      if (a.pass) { if (String(a.pass).length < 4) return { error: 'Mot de passe : 4 caractères minimum.' }; await run('UPDATE users SET pass=? WHERE id=?', hashPass(a.pass), a.id); }
      if (a.role !== undefined && ['admin', 'user'].includes(a.role) && a.role !== tgt.role) {
        if (lastAdmin && a.role !== 'admin') return { error: "Impossible : c'est le dernier administrateur actif." };
        await run('UPDATE users SET role=?,perms=? WHERE id=?', a.role, a.role === 'admin' ? '["all"]' : JSON.stringify(DEF_PERMS), a.id);
      }
      if (a.active !== undefined) {
        if (!a.active && lastAdmin) return { error: "Impossible : c'est le dernier administrateur actif." };
        await run('UPDATE users SET active=? WHERE id=?', a.active ? 1 : 0, a.id);
      }
      if (a.perms !== undefined && tgt.role !== 'admin') await run('UPDATE users SET perms=? WHERE id=?', JSON.stringify(normPerms(a.perms)), a.id);
      await audit(null, 'users', a.id, 'modification', 'via MCP : ' + tgt.username);
      return { ok: 1 };
    }
    case 'delete_user': {
      if (a.confirm !== true) return { error: 'Suppression d\'utilisateur réservée à l\'administrateur — renvoyez l\'appel avec confirm: true.' };
      const tgt = await one('SELECT * FROM users WHERE id=?', a.id);
      if (!tgt) return { error: 'Utilisateur introuvable (id ' + a.id + ').' };
      if ((await one("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1")).n <= 1 && tgt.role === 'admin' && tgt.active == 1) return { error: "Impossible : c'est le dernier administrateur actif." };
      await run('DELETE FROM users WHERE id=?', a.id);
      await audit(null, 'users', a.id, 'suppression', 'via MCP : ' + tgt.username);
      return { ok: 1 };
    }
    // ===== v5.30 : réglages, historique, recherche globale =====
    case 'get_settings': {
      const o = Object.fromEntries((await all('SELECT key,value FROM settings')).map(x => [x.key, x.value]));
      for (const k of ['mail_pass', 'smtp_pass', 'ai_or_key', 'api_key_generated', 'admin_pass_generated', 'auth_secret', 'contact_hook_token', 'alert_hook_token']) delete o[k]; // secrets jamais renvoyés
      const smtp = await smtpCfg();
      return { settings: o, whatsapp: { daily_max: WA_DAILY_MAX, bulk_ms: WA_BULK_MS, configure: waReady(), paused: (await getSetting('wa_paused')) === '1' }, smtp_configure: !!(smtp && smtp.host) };
    }
    case 'update_settings': {
      if (a.confirm !== true) return { error: 'Modification des réglages réservée à l\'administrateur — renvoyez l\'appel avec confirm: true.' };
      const ALLOWED = ['bot_consignes', 'bot_webhook_url', 'company_email', 'company_phone', 'company_address', 'invoice_terms', 'lang', 'ai_or_key', 'ai_or_model', 'ai_or_url'];
      let n0 = 0;
      for (const [k, v] of Object.entries(a.settings && typeof a.settings === 'object' ? a.settings : {})) if (ALLOWED.includes(k)) { await setSetting(k, String(v ?? '').slice(0, 30000)); n0++; }
      if (!n0) return { error: 'Aucun réglage modifiable fourni — clés autorisées : ' + ALLOWED.join(', ') + '.' };
      await audit(null, 'settings', null, 'modification', 'via MCP : ' + n0 + ' réglage(s) modifié(s)');
      return { ok: 1, updated: n0 };
    }
    case 'get_contact_history': {
      const H0 = await one('SELECT * FROM contacts WHERE id=?', a.id);
      if (!H0) return { error: 'Contact introuvable (id ' + a.id + ').' };
      const [ac0, tk0, ct0, pp0, al0] = await Promise.all([
        all('SELECT id,type,text,created FROM activities WHERE contact_id=? ORDER BY id DESC LIMIT 100', a.id),
        all('SELECT id,title,due,done,created FROM tasks WHERE contact_id=? ORDER BY id DESC LIMIT 50', a.id),
        all('SELECT id,name,status,premium,expiry FROM contracts WHERE contact_id=? ORDER BY id DESC LIMIT 50', a.id),
        all('SELECT id,label,amount,due,status,paid_at FROM payments WHERE contact_id=? ORDER BY id DESC LIMIT 50', a.id),
        all('SELECT id,title,severity,status,created FROM alerts WHERE contact_id=? ORDER BY id DESC LIMIT 50', a.id),
      ]);
      return { contact: { id: H0.id, name: H0.name, prenom: H0.prenom, statut: H0.statut }, activities: ac0, tasks: tk0, contracts: ct0, payments: pp0, alerts: al0 };
    }
    case 'search_all': {
      const s2 = String(a.q || '').trim();
      if (!s2) return { error: 'Donnez un texte à chercher (q).' };
      const like = '%' + s2 + '%';
      const [cs0, ck0, iv0, pp0] = await Promise.all([
        all('SELECT id,name,prenom,email,phone,statut FROM contacts WHERE name LIKE ? OR prenom LIKE ? OR email LIKE ? OR phone LIKE ? OR company LIKE ? OR commentaire LIKE ? ORDER BY id DESC LIMIT 10', ...Array(6).fill(like)),
        all('SELECT id,name,status,premium,expiry,contact_id FROM contracts WHERE name LIKE ? OR status LIKE ? ORDER BY id DESC LIMIT 10', like, like),
        all('SELECT id,type,number,status,total,contact_id FROM invoices WHERE number LIKE ? OR status LIKE ? ORDER BY id DESC LIMIT 10', like, like),
        all('SELECT id,label,amount,due,status,contact_id FROM payments WHERE label LIKE ? OR status LIKE ? ORDER BY id DESC LIMIT 10', like, like),
      ]);
      return { q: s2, contacts: cs0, contracts: ck0, invoices: iv0, payments: pp0 };
    }
    default: return { error: 'Outil inconnu : ' + name };
  }
};
const mcpResp = async m => {
  if (!m || typeof m !== 'object') return null;
  const { id, method, params } = m;
  if (id === undefined || id === null || /^notifications\//.test(method || '')) return null; // notification : pas de réponse
  try {
    let out;
    if (method === 'initialize') out = { protocolVersion: params && params.protocolVersion ? params.protocolVersion : '2025-03-26', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'CRM MCP', version: VERSION } };
    else if (method === 'ping') out = {};
    else if (method === 'tools/list') out = { tools: MCP_TOOLS.map(([n2, d2, s2]) => ({ name: n2, description: d2, inputSchema: s2 })) };
    else if (method === 'tools/call') {
      const n2 = params && params.name, a2 = (params && params.arguments) || {};
      if (!MCP_TOOLS.some(t => t[0] === n2)) throw Object.assign(new Error('Outil inconnu : ' + n2), { code: -32602 });
      const data = await mcpCall(n2, a2);
      out = { content: [{ type: 'text', text: JSON.stringify(data) }] };
    } else throw Object.assign(new Error('Méthode inconnue : ' + method), { code: -32601 });
    return { jsonrpc: '2.0', id, result: out };
  } catch (e2) { return { jsonrpc: '2.0', id: id ?? null, error: { code: e2.code || -32603, message: String(e2.message || e2) } }; }
};

http.createServer(async (req, res) => {
  const U = new URL(req.url, 'http://x'), p = U.pathname, q = U.searchParams;
  let _auth = null; // v5.17 : identité de l'appelant, mémorisée pour journaliser les erreurs inattendues
  // v5.24 : en-têtes de sécurité sur toutes les réponses (CSP sans rupture : inline conservé, polices Google autorisées)
  const _xfp = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (_xfp === 'https' || req.socket.encrypted) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  const gz = () => (req.headers['accept-encoding'] || '').includes('gzip');
  const send = (c, d) => {
    const t = typeof d === 'string' ? d : JSON.stringify(d);
    const buf = Buffer.from(t);
    if (gz() && buf.length > 1024) { res.writeHead(c, { 'content-type': 'application/json', 'content-encoding': 'gzip', vary: 'Accept-Encoding' }); return res.end(zlib.gzipSync(buf)); }
    res.writeHead(c, { 'content-type': 'application/json' }); res.end(buf);
  };
  try {
    if (p === '/' || p === '/index.html') {
      // v5.10 : même contrôle que l'API (authOf vérifie AUSSI que le compte existe encore et est actif).
      // Avant : un cookie signé pointant vers un compte supprimé/désactivé (ou une base réinitialisée
      // lors d'un redéploiement) passait ce contrôle → l'application était servie → « auth/me »
      // renvoyait 401 → l'app se redirigeait vers « / » qui resservait l'application → boucle infinie
      // « l'application ne s'ouvre pas ». Désormais le cookie mort est effacé et la page de connexion
      // est servie directement. Si la base est momentanément injoignable, on garde l'ancien contrôle.
      let _ra = null;
      try { _ra = await authOf(req, q); } catch { _ra = isAuthed(req, q) ? {} : null; }
      if (!_ra) {
        if (cookies(req).crm_auth) res.setHeader('Set-Cookie', 'crm_auth=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(LOGIN_PAGE());
      }
      const buf = fs.readFileSync(INDEX_FILE);
      if (gz()) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip', vary: 'Accept-Encoding', 'cache-control': 'no-cache' }); return res.end(zlib.gzipSync(buf)); }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(buf);
    }
    if (p === '/health') return send(200, { ok: 1, db: DIALECT, redis: !!RC });
    if (p === '/openapi.json') return send(200, spec(env.PUBLIC_URL || `http://${req.headers.host}`));
    // ----- v5.24 : fichiers PWA (manifeste, service worker, page hors-ligne, icônes) -----
    const appFile = f => new URL('./' + f, import.meta.url).pathname;
    if (p === '/manifest.webmanifest') { try { const f0 = fs.readFileSync(appFile('manifest.webmanifest')); res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'public,max-age=3600' }); return res.end(f0); } catch { return send(404, {}); } }
    if (p === '/sw.js') { try { const f0 = fs.readFileSync(appFile('sw.js')); res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/' }); return res.end(f0); } catch { return send(404, {}); } }
    if (p === '/offline.html') { try { const f0 = fs.readFileSync(appFile('offline.html')); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' }); return res.end(f0); } catch { return send(404, {}); } }
    // ----- v5.25 : signature électronique publique d'un devis — /sign/<token> -----
    const sg0 = p.match(/^\/sign\/([a-f0-9]{32})$/);
    if (sg0) {
      const row = await one('SELECT i.*, c.name contact_name FROM invoices i LEFT JOIN contacts c ON c.id=i.contact_id WHERE i.sign_token=?', sg0[1]).catch(() => null);
      if (!row) { res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Lien invalide</title><body style="font-family:system-ui;padding:40px;color:#334155">Ce lien de signature est invalide ou a été retiré. Demandez un nouveau lien à votre contact.</body></html>'); }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(SIGN_PAGE(row, (await getSetting('company')) || env.COMPANY || ''));
    }
    const ic0 = p.match(/^\/icons\/([a-z0-9-]+\.png)$/);
    if (ic0) { try { const f0 = fs.readFileSync(appFile('icons/' + ic0[1])); res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public,max-age=604800,immutable' }); return res.end(f0); } catch { return send(404, {}); } }
    const fm = p.match(/^\/fonts\/(poppins-latin-(?:400|500|600|700)-normal\.woff2)$/);
    if (fm) { try { const f = fs.readFileSync('/app/fonts/node_modules/@fontsource/poppins/files/' + fm[1]); res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'public,max-age=31536000,immutable' }); return res.end(f); } catch { return send(404, {}); } }
    // ----- MCP CRM : connecteur pour agents IA (Claude, ChatGPT, agents n8n, LibreChat…) — POST JSON-RPC 2.0 -----
    // Authentification : ?token=API_KEY dans l'URL (copiée depuis Paramètres), ou en-tête Authorization: Bearer / x-api-key.
    if (p === '/mcp') {
      const tk = q.get('token') || q.get('key') || String(req.headers['x-api-key'] || '').trim() || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      if (tk !== KEY) return send(401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'unauthorized — ajoutez ?token=VOTRE_CLE_API à l\'URL (affichée dans Paramètres → MCP CRM) ou l\'en-tête Authorization: Bearer' } });
      if (req.method !== 'POST') return send(405, { error: 'Utilisez POST avec du JSON-RPC 2.0 (protocole MCP)' });
      const body = await readJson(req);
      const msgs = Array.isArray(body) ? body : [body];
      const out = (await Promise.all(msgs.map(mcpResp))).filter(Boolean);
      if (!out.length) { res.writeHead(202); return res.end(); } // notifications seulement
      return send(200, Array.isArray(body) ? out : out[0]);
    }
    if (!p.startsWith('/api/')) return send(404, {});
    // ----- connexion / déconnexion (accessibles avant la protection API) -----
    // ----- v5.4 connexion : chaque utilisateur se connecte avec son identifiant (comptes gérés dans la page Utilisateurs) -----
    if (p === '/api/auth/login' && req.method === 'POST') {
      // v5.24 : limitation des tentatives — 5 échecs par IP + identifiant sur 15 minutes, puis 429
      const ip = CLIENT_IP(req);
      const lb = await readJson(req);
      const lun = String(lb.user || '').trim(), lpw = String(lb.pass || '');
      const gr = loginGuard.hit(ip, lun);
      if (!gr.ok) {
        const min = Math.max(1, Math.ceil(gr.wait / 60000));
        logSys('warn', 'connexion', 'Blocage temporaire : trop de tentatives de connexion', 'identifiant tenté : ' + lun.slice(0, 80) + '\nIP : ' + ip + '\nblocage restant : ' + min + ' min (5 échecs en 15 minutes)', 'POST /api/auth/login', '');
        res.setHeader('retry-after', String(min * 60));
        return send(429, { error: 'Trop de tentatives de connexion. Réessayez dans ' + min + ' minute' + (min > 1 ? 's' : '') + '.' });
      }
      let lu = null;
      try { lu = await one('SELECT * FROM users WHERE lower(username)=lower(?)', lun); } catch {}
      if (lu && lu.active && checkPass(lpw, lu.pass)) {
        loginGuard.reset(ip, lun); // connexion réussie : compteur d'échecs remis à zéro
        await run('UPDATE users SET last_login=? WHERE id=?', tsStr(new Date()), lu.id).catch(() => {});
        res.setHeader('Set-Cookie', 'crm_auth=' + makeToken(lu) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + 30 * 86400);
        return send(200, { ok: 1, role: lu.role });
      }
      // secours administrateur : les identifiants résolus au démarrage (variable ADMIN_PASS valable,
      // ou mot de passe généré au premier démarrage) restent valables — MAIS seulement tant que le
      // mot de passe réel du compte admin correspond : un changement dans la page Utilisateurs
      // désactive ce secours (v5.24).
      if (lun === ADMIN_USER && lpw === ADMIN_PASS) {
        let ad = null;
        try { ad = await one("SELECT * FROM users WHERE lower(username)=lower(?) AND role='admin'", ADMIN_USER); } catch {}
        if (ad && ad.pass && !checkPass(ADMIN_PASS, ad.pass)) ad = null; // mot de passe changé dans l'UI : le secours ne passe plus
        if (!ad) { try { const ins = await run('INSERT INTO users(username,pass,role,perms,active,created) VALUES(?,?,?,?,1,?)', ADMIN_USER, hashPass(ADMIN_PASS), 'admin', '["all"]', tsStr(new Date())); ad = await one('SELECT * FROM users WHERE id=?', ins.lastInsertRowid); } catch {} }
        if (ad) {
          loginGuard.reset(ip, lun);
          res.setHeader('Set-Cookie', 'crm_auth=' + makeToken(ad || { username: ADMIN_USER, id: null, role: 'admin' }) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + 30 * 86400);
          return send(200, { ok: 1, role: 'admin' });
        }
      }
      loginGuard.fail(ip, lun);
      await new Promise(r2 => setTimeout(r2, 500));
      // v5.17 : chaque refus de connexion est journalisé (utile pour repérer des tentatives)
      logSys('warn', 'connexion', 'Échec de connexion — identifiant ou mot de passe incorrect', 'identifiant saisi : ' + lun.slice(0, 80) + '\nIP : ' + ip, 'POST /api/auth/login', '');
      return send(401, { error: 'Identifiant ou mot de passe incorrect' });
    }
    if (p === '/api/auth/logout' && req.method === 'POST') { res.setHeader('Set-Cookie', 'crm_auth=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'); return send(200, { ok: 1 }); }
    // ----- webhook public : réception des contacts depuis un formulaire externe (site web, Google Forms, n8n…) -----
    // Le lien complet est affiché dans l'onglet Contacts ; le token dans l'URL tient lieu d'authentification.
    if (p.startsWith('/api/hooks/contact/')) {
      if (!['POST', 'GET'].includes(req.method)) return send(405, { error: 'POST attendu' });
      const tok = await hookToken();
      if (p !== '/api/hooks/contact/' + tok) return send(401, { error: 'Lien invalide (token incorrect) — recopiez le lien affiché dans Contacts.' });
      let d2 = {};
      if (req.method === 'GET') { for (const [k, v] of q) d2[k] = v; }
      else {
        let raw = ''; for await (const c of req) raw += c;
        try { d2 = JSON.parse(raw || '{}'); } catch { try { d2 = Object.fromEntries(new URLSearchParams(raw)); } catch { d2 = {}; } }
      }
      const nz = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      const D2 = {}; for (const [k, v] of Object.entries(d2 || {})) D2[nz(k)] = typeof v === 'string' ? v.trim() : v;
      const pick = (...names) => { for (const n of names) if (D2[n] !== undefined && D2[n] !== '') return D2[n]; return ''; };
      let name = pick('name', 'full_name', 'fullname', 'nom_complet', 'client', 'prenom_nom');
      if (!name) { const pr = pick('prenom', 'first_name', 'firstname'), no = pick('last_name', 'lastname', 'nom_de_famille', 'nom'); if ((pr || no) && pr) name = (pr + ' ' + no).trim(); }
      if (!name) name = pick('nom');
      if (!name && !pick('email', 'mail', 'phone', 'telephone')) return send(400, { error: 'Champs requis manquants : envoyez au moins un nom, un email ou un telephone.' });
      // Dossier de classement : si le formulaire envoie « folder » / « dossier » / « liste », le contact est rangé dedans (dossier créé au besoin)
      const fol = pick('folder', 'dossier', 'dossier_contact', 'contact_folder', 'groupe', 'group', 'liste', 'list', 'categorie', 'category');
      let fid2 = null;
      if (fol) {
        const fn = String(fol).slice(0, 80);
        const exf = await one('SELECT id FROM folders WHERE lower(name)=lower(?)', fn);
        fid2 = exf ? exf.id : (await insert('folders', { name: fn })).id;
      }
      const nc = await insert('contacts', {
        name: name || 'Contact formulaire',
        prenom: pick('prenom', 'first_name', 'firstname'),
        email: pick('email', 'mail', 'courriel', 'adresse_email'),
        phone: pick('phone', 'telephone', 'tel', 'mobile', 'portable', 'gsm', 'numero'),
        whatsapp: pick('whatsapp', 'numero_whatsapp', 'wa', 'wa_number'),
        profile: pick('profile', 'profil', 'profil_linkedin', 'linkedin', 'portfolio', 'site_web'),
        vous_etes: pick('vous_etes', 'type_profil', 'type_client', 'statut_profil', 'profil_type'),
        company: pick('company', 'entreprise', 'societe', 'nom_entreprise', 'organisation', 'raison_sociale'),
        formation: pick('formation', 'formation_souhaitee', 'formation_souhaite', 'formation_desiree', 'formation_voulue', 'formation_choisie', 'cursus', 'programme', 'training'),
        statut: pick('statut', 'status') || 'Nouveau',
        commentaire: pick('commentaire', 'comment', 'comments', 'message', 'description', 'precision', 'remarque', 'info_complementaire', 'informations'),
        date_inscription: pick('date_inscription', 'date_d_inscription', 'inscription_date', 'date_inscription_contact', 'date') || tsStr(new Date()).slice(0, 10),
        envois: parseInt(pick('envois', 'nb_envois', 'nombre_envois', 'nombre_d_envois', 'sends')) || 0,
        folder_id: fid2,
        source: pick('source', 'origine', 'canal', 'campagne', 'campaign', 'utm_source', 'formulaire') || 'Formulaire web',
        tags: pick('tags', 'tag'),
      });
      await act(nc.id, 'Système', 'Contact reçu via le formulaire web' + (nc.source ? ' (' + nc.source + ')' : ''));
      await audit(nc.id, 'contacts', nc.id, 'lead', 'Contact reçu depuis le webhook formulaire');
      await notify({ contact_id: nc.id, source: 'webhook', type: 'lead', severity: 'info', title: 'Nouveau contact : ' + (nc.name || nc.email || nc.phone), message: [nc.formation ? 'Formation : ' + nc.formation : '', nc.company ? 'Entreprise : ' + nc.company : '', fid2 ? 'Dossier : ' + fol : ''].filter(Boolean).join(' · '), meta: { contact_id: nc.id }, dedupe: 'lead:' + nc.id + ':' + Date.now() });
      return send(200, { ok: 1, id: nc.id });
    }
    // ----- webhook public : réception des ALERTES depuis les workflows n8n (le token dans l'URL tient lieu d'authentification) -----
    // L'adresse complète est affichée dans Paramètres → « Webhook Alertes ». Accepte un objet ou un tableau d'alertes.
    if (p.startsWith('/api/hooks/alerts/')) {
      if (!['POST', 'GET'].includes(req.method)) return send(405, { error: 'POST attendu' });
      const atok = await alertToken();
      if (p !== '/api/hooks/alerts/' + atok) return send(401, { error: 'Lien invalide (token incorrect) — recopiez l\'adresse affichée dans Paramètres → Webhook Alertes.' });
      let d2 = {};
      if (req.method === 'GET') { for (const [k, v] of q) d2[k] = v; }
      else { let raw = ''; for await (const c of req) raw += c; try { d2 = JSON.parse(raw || '{}'); } catch { try { d2 = Object.fromEntries(new URLSearchParams(raw)); } catch { d2 = {}; } } }
      const list = Array.isArray(d2) ? d2 : [d2];
      const nzA = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      const sevOf = s => { s = String(s || '').toLowerCase(); return /crit|urgent|bloqu|erreur|error|high|echec|\béchec/.test(s) ? 'critical' : /warn|avert|moyen|medium|attent/.test(s) ? 'warning' : 'info'; };
      const out = [];
      for (const a of list) {
        if (!a || typeof a !== 'object' || Array.isArray(a)) continue;
        const D2 = {}; for (const [k, v] of Object.entries(a)) D2[nzA(k)] = typeof v === 'string' ? v.trim() : v;
        const pk = (...n) => { for (const x of n) if (D2[x] !== undefined && D2[x] !== '') return D2[x]; return ''; };
        const msg = String(pk('message', 'msg', 'text', 'description', 'detail', 'details', 'body', 'contenu', 'contenu_alerte'));
        const title = String(pk('title', 'titre', 'alert', 'subject', 'sujet', 'summary', 'name', 'nom') || msg.slice(0, 90));
        if (!title) continue;
        let cid = parseInt(D2.contact_id) || null;
        if (!cid) { const em = pk('contact_email', 'email', 'mail', 'client_email'); if (em) { const c = await one('SELECT id FROM contacts WHERE email=?', em); cid = c?.id || null; } }
        if (!cid) { const ph = pk('contact_phone', 'phone', 'telephone', 'tel', 'client_phone'); if (ph) { const c = await one('SELECT id FROM contacts WHERE phone=?', ph); cid = c?.id || null; } }
        const wf = pk('workflow', 'workflow_name', 'nom_workflow', 'workflow_id', 'node', 'workflow_node');
        const mta = (a.meta && typeof a.meta === 'object' && !Array.isArray(a.meta)) ? a.meta : ((a.data && typeof a.data === 'object' && !Array.isArray(a.data)) ? a.data : {});
        if (wf) mta.workflow = wf;
        const d = await notify({ title: title.slice(0, 200), message: msg.slice(0, 2000), severity: sevOf(pk('severity', 'level', 'niveau', 'gravite', 'priorite', 'priority')), type: pk('type', 'categorie', 'category', 'event_type') || 'workflow', source: 'n8n', contact_id: cid, dedupe: pk('dedupe', 'dedupe_key', 'idempotency_key') || null, meta: mta });
        if (d) out.push(d.id);
      }
      if (!out.length && !list.some(a => a && typeof a === 'object' && !Array.isArray(a))) return send(400, { error: 'Alerte vide — envoyez au moins {"title":"…","message":"…","severity":"critical"}.' });
      return send(200, { ok: 1, created: out.length });
    }
    // ----- v5.3 webhook public : DÉCLENCHEMENT de la sauvegarde depuis n8n (le token dans l'URL tient lieu d'authentification) -----
    // GET/POST /api/hooks/backup/<token>            → crée la sauvegarde (rotation 10 jours) et renvoie le JSON résultat
    // GET/POST /api/hooks/backup/<token>?download=1 → crée la sauvegarde ET renvoie directement le fichier (n8n → Drive)
    if (p.startsWith('/api/hooks/backup/')) {
      if (!['POST', 'GET'].includes(req.method)) return send(405, { error: 'GET ou POST attendu' });
      const btok = await backupToken();
      if (p !== '/api/hooks/backup/' + btok) return send(401, { error: "Lien invalide (token incorrect) — recopiez l'adresse affichée dans Paramètres → 7 · Sauvegarde automatique." });
      const r2 = await createBackup(q.get('kind') === 'manual' ? 'manual' : 'auto');
      if (r2.error) return send(500, r2);
      if (q.get('download') === '1') {
        try {
          const buf = fs.readFileSync(BACKUP_DIR + '/' + r2.file);
          res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': buf.length, 'content-disposition': 'attachment; filename="' + r2.file + '"', 'cache-control': 'no-store' });
          return res.end(buf);
        } catch (e2) { return send(500, { error: 'Sauvegarde créée mais fichier illisible : ' + e2.message }); }
      }
      const borigin = (env.PUBLIC_URL || '').replace(/\/+$/, '') || 'http://' + (req.headers.host || 'localhost:' + PORT);
      return send(200, { ok: 1, file: r2.file, size: r2.size, sizeH: r2.sizeH, kept: r2.kept, downloadUrl: borigin + '/api/backup/download/' + r2.file + '?key=' + encodeURIComponent(KEY) });
    }
    // ----- v5.16 webhook public : réception des messages WhatsApp depuis WAHA (le token dans l'URL tient lieu d'authentification) -----
    // Dans WAHA (Coolify) : WHATSAPP_HOOK_URL = cette adresse · WHATSAPP_HOOK_EVENTS = message
    // ----- v5.26 : webhook AGENDA public — le chatbot consulte les créneaux et prend des RDV -----
    if (p.startsWith('/api/hooks/cal/')) {
      if (req.method !== 'POST') return send(405, { error: 'POST attendu' });
      const ctok = await calToken();
      if (p !== '/api/hooks/cal/' + ctok) return send(401, { error: 'Lien invalide (token incorrect) — recopiez l\'adresse affichée dans la rubrique Agenda ou Consignes du chatbot.' });
      const b0 = await readJson(req);
      const act0 = String((b0 && b0.action) || 'slots');
      if (act0 === 'slots') {
        const d0 = String((b0 && b0.date) || todayStr()).slice(0, 10);
        return send(200, { date: d0, slots: await slotsFor(d0) });
      }
      if (act0 === 'book') {
        const d0 = String((b0 && b0.date) || '').slice(0, 10), t0 = String((b0 && b0.time) || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d0) || !/^\d{2}:\d{2}$/.test(t0)) return send(400, { error: 'date (AAAA-MM-JJ) et time (HH:MM) requis.' });
        const slots = await slotsFor(d0);
        if (!slots.includes(t0)) return send(200, { ok: 0, error: 'Créneau indisponible — proposez un de ces créneaux.', date: d0, slots });
        const r2 = await calBook(d0, t0, { name: (b0 && (b0.name || b0.contact)) || '', phone: (b0 && b0.phone) || '', email: (b0 && b0.email) || '' }, (b0 && b0.duration) || 30, (b0 && b0.title) || 'Rendez-vous', (b0 && b0.note) || '', 'chatbot');
        return send(200, { ok: 1, date: d0, time: t0, appointment: r2.appointment, contact: r2.contact });
      }
      return send(400, { error: 'action inconnue — slots ou book.' });
    }
    if (p.startsWith('/api/hooks/waha/')) {
      if (req.method !== 'POST') return send(405, { error: 'POST attendu' });
      const wtok = await wahaToken();
      if (p !== '/api/hooks/waha/' + wtok) { await logSys('warn', 'whatsapp', "Webhook WAHA appelé avec un lien invalide — WAHA n'envoie pas vers la bonne adresse", "Une requête est arrivée sur " + p + " — recopiez exactement l'adresse affichée par le bouton « Webhook réception » de l'onglet WhatsApp dans la variable WHATSAPP_HOOK_URL du conteneur WAHA.", 'POST /api/hooks/waha', ''); return send(401, { error: "Lien invalide (token incorrect) — recopiez l'adresse affichée dans l'onglet WhatsApp." }); }
      if (WA_SEND_ONLY) return send(200, { ok: 1, stored: 0, send_only: 1 }); // v5.26 : mode envoi seul — aucun traitement des messages reçus
      let wraw = ''; for await (const c of req) wraw += c;
      let evs = [];
      try { const jw = JSON.parse(wraw || '{}'); evs = Array.isArray(jw) ? jw : [jw]; } catch { evs = []; }
      let st = 0;
      for (const ev of evs) {
        const pp = (ev && (ev.payload || ev.data)) || ev || {};
        const evName = String((ev && ev.event) || '').toLowerCase();
        if (evName && !evName.startsWith('message')) continue;
        const body = String(pp.body ?? pp.text ?? '').trim();
        if (!body) continue;
        const fromMe = pp.fromMe === true || pp.from_me === true;
        const chat = wahaChatId(fromMe ? pp.to : pp.from) || wahaChatId(pp.chatId);
        if (!chat) continue;
        const who = String(pp.pushname || pp.notifyName || pp.who || '').slice(0, 120) || (fromMe ? 'Moi' : '');
        const midW = String((typeof pp.id === 'string' && pp.id) || (pp.id && (pp.id._serialized || pp.id.id)) || (pp.message && pp.message.id && (pp.message.id._serialized || pp.message.id.id)) || '').slice(0, 190);
        // v5.19 : message déjà connu (récupéré via l'API WAHA) → on ne l'insère pas deux fois
        if (midW && (await one('SELECT id FROM wa_msgs WHERE chat=? AND mid=? LIMIT 1', chat, midW))) continue;
        // v5.21 : nom du fichier joint éventuel (média WhatsApp du webhook)
        const fnW = String((pp.media && typeof pp.media === 'object' && (pp.media.filename || pp.media.name)) || pp.filename || '').trim().slice(0, 190);
        await run('INSERT INTO wa_msgs(chat,dir,body,who,status,mid,fname,created) VALUES(?,?,?,?,?,?,?,?)', chat, fromMe ? 'out' : 'in', body.slice(0, 4000), who, 'ok', midW || null, fnW || null, tsStr(new Date()));
        st++;
        if (!fromMe) {
          const c = await contactByPhone(chat);
          await notify({ contact_id: c ? c.id : null, source: 'waha', type: 'whatsapp', severity: 'info', title: 'WhatsApp — ' + (who || (c && c.name) || chat.split('@')[0]), message: body.slice(0, 300), meta: { chat }, dedupe: 'waha:' + String(pp.id || chat + ':' + body.slice(0, 40)) + ':' + st });
          if (c) await act(c.id, 'whatsapp', 'Message WhatsApp reçu : ' + body.slice(0, 120));
        }
      }
      return send(200, { ok: 1, stored: st });
    }
    // Session navigateur (cookie) OU clé API (n8n, LibreChat, scripts)
    // ----- v5.25 : signature publique (POST /api/sign/<token>) + clé push publique (parsing local : avant les déclarations r/id/b) -----
    const sgP = p.match(/^\/api\/sign\/([a-f0-9]{32})$/);
    if (sgP && req.method === 'POST') {
      const b0 = await readJson(req);
      const row = await one('SELECT i.*, c.name contact_name FROM invoices i LEFT JOIN contacts c ON c.id=i.contact_id WHERE i.sign_token=?', sgP[1]).catch(() => null);
      if (!row) return send(404, { error: 'Lien de signature invalide.' });
      if (row.sign_status) return send(200, { ok: 1, status: row.sign_status, already: 1 });
      const dec = b0 && b0.decision === 'accept' ? 'accept' : 'refuse';
      const nm = String((b0 && b0.name) || '').trim().slice(0, 80);
      if (dec === 'accept') {
        await run("UPDATE invoices SET status='accepté', sign_status='accepté', sign_name=?, sign_at=? WHERE id=?", nm || row.contact_name || 'Client', tsStr(new Date()), row.id);
        await audit(row.contact_id, 'invoices', row.id, 'signature', 'Devis ' + (row.number || '#' + row.id) + ' accepté' + (nm ? ' par ' + nm : '') + ' (signature en ligne)');
        await notify({ contact_id: row.contact_id, source: 'system', type: 'devis', severity: 'info', title: 'Devis signé : ' + (row.number || '#' + row.id), message: (row.contact_name || 'Le client') + (nm ? ' (' + nm + ')' : '') + ' a accepté le devis — total ' + moneyFmt(row.total) + '.', meta: { invoice_id: row.id }, dedupe: 'sign:' + row.id });
        return send(200, { ok: 1, status: 'accepté' });
      }
      await run("UPDATE invoices SET sign_status='refusé', sign_name=?, sign_at=? WHERE id=?", nm || row.contact_name || '', tsStr(new Date()), row.id);
      await notify({ contact_id: row.contact_id, source: 'system', type: 'devis', severity: 'warning', title: 'Devis refusé : ' + (row.number || '#' + row.id), message: (row.contact_name || 'Le client') + ' a refusé le devis — recontactez-le pour ajuster la proposition.', meta: { invoice_id: row.id }, dedupe: 'signref:' + row.id });
      return send(200, { ok: 1, status: 'refusé' });
    }
    if (p === '/api/push/key' && req.method === 'GET') { try { return send(200, { key: (await vapidOf()).pub }); } catch (e0) { return send(500, { error: String((e0 && e0.message) || e0).slice(0, 200) }); } } // v5.30.2 : raison explicite si les clés d'env sont mal formées
    if (p === '/api/push/latest' && req.method === 'GET') {
      // appelé par le service worker (cookie de session) : dernier titre/texte à afficher
      const au0 = await authOf(req, q);
      if (!au0) return send(200, {});
      const row = (await all('SELECT title,body,url FROM push_queue WHERE uname=? ORDER BY id DESC LIMIT 1', au0.user || ''))[0] || (await all('SELECT title,body,url FROM push_queue ORDER BY id DESC LIMIT 1'))[0] || {};
      return send(200, { title: row.title || '', body: row.body || '', url: row.url || '' });
    }

    if (!isAuthed(req, q)) return send(401, { error: 'unauthorized' });
    // v5.24 : CSRF — pour les requêtes non sûres authentifiées par COOKIE uniquement (pas de Bearer/
    // ?key=), l'origine (Origin, sinon Referer) doit correspondre à l'hôte servi ou à PUBLIC_URL.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.headers.authorization && q.get('key') !== KEY && q.get('token') !== KEY && !csrfOk(req, res, env)) return;

    // ----- v5.16 : upload de documents (multipart/form-data) — corps binaire lu AVANT readJson -----
    if (p === '/api/docs' && req.method === 'POST') {
      const au = await authOf(req, q);
      if (!au) return send(401, { error: 'unauthorized' });
      if (!can(au, 'docs')) return send(403, { error: "Accès refusé — votre compte n'a pas accès aux documents." });
      const chunks = [];
      let tot = 0;
      for await (const c of req) { tot += c.length; if (tot > DOCS_MAX) return send(413, { error: 'Fichiers trop lourds — maximum ' + Math.round(DOCS_MAX / 1048576) + ' Mo au total.' }); chunks.push(c); }
      const mp = multipartParts(Buffer.concat(chunks), req.headers['content-type'] || '');
      const files = mp.filter(x => x.filename && x.data.length);
      if (!files.length) return send(400, { error: 'Aucun fichier reçu — choisissez un ou plusieurs fichiers.' });
      const fld0 = mp.find(y => y.name === 'contact_id' && !y.filename); // v5.25 : attache le document à une fiche client
      const cid0 = fld0 ? parseInt(String(fld0.data).trim(), 10) || null : null;
      const fld1 = mp.find(y => y.name === 'folder_id' && !y.filename); // v5.26 : classe le document dans un dossier
      const fid0 = fld1 ? parseInt(String(fld1.data).trim(), 10) || null : null;
      const out = [];
      for (const f of files.slice(0, 20)) {
        const nm = String(f.filename).replace(/[\/\r\n\0"]/g, '_').slice(0, 200) || 'document';
        const mime = String(f.type || 'application/octet-stream').slice(0, 120);
        const ins = await run('INSERT INTO docs(name,mime,size,uploaded_by,created,contact_id,folder_id) VALUES(?,?,?,?,?,?,?)', nm, mime, f.data.length, (au.dname || au.user || '').slice(0, 120), tsStr(new Date()), cid0, fid0);
        const nid = Number(ins.lastInsertRowid);
        try { fs.writeFileSync(DOCS_DIR + '/' + nid, f.data); } catch (e2) { try { await run('DELETE FROM docs WHERE id=?', nid); } catch {} return send(500, { error: 'Stockage impossible : ' + e2.message }); }
        out.push({ id: nid, name: nm, mime, size: f.data.length });
      }
      return send(200, { ok: 1, created: out.length, docs: out });
    }

    // ----- v5.21 : envoi d'une pièce jointe WhatsApp (multipart/form-data) — fichier direct ou document du CRM -----
    if (p === '/api/waha/file' && req.method === 'POST') {
      const au = await authOf(req, q);
      if (!au) return send(401, { error: 'unauthorized' });
      if (!can(au, 'wa')) return send(403, { error: "Accès refusé — votre compte n'a pas accès à WhatsApp." });
      if (WA_CHANNEL === 'cloud') return send(400, { error: "Les pièces jointes WhatsApp ne sont pas encore disponibles sur le canal « cloud » (API officielle) — elles restent disponibles sur le canal WAHA." });
      if (!WAHA_URL) return send(400, { error: 'WAHA_URL manquant — ajoutez la variable dans Coolify (ex. http://waha:3000), puis redéployez.' });
      const chunks = [];
      let tot = 0;
      for await (const c of req) { tot += c.length; if (tot > DOCS_MAX) return send(413, { error: 'Fichier trop lourd — maximum ' + Math.round(DOCS_MAX / 1048576) + ' Mo.' }); chunks.push(c); }
      const mp = multipartParts(Buffer.concat(chunks), req.headers['content-type'] || '');
      const fld = n0 => { const x = mp.find(y => y.name === n0 && !y.filename); return x ? x.data.toString('utf8').trim() : ''; };
      const chat = wahaChatId(fld('chat'));
      const caption = fld('caption').slice(0, 1000);
      const docId = parseInt(fld('doc_id'), 10) || 0;
      const up = mp.find(y => y.filename && y.data.length);
      let fdata, fname, ftype;
      if (docId) {
        const dr = await one('SELECT * FROM docs WHERE id=?', docId);
        if (!dr) return send(404, { error: 'Document introuvable — actualisez la liste des documents.' });
        try { fdata = fs.readFileSync(DOCS_DIR + '/' + dr.id); } catch { return send(500, { error: 'Fichier du document illisible.' }); }
        fname = dr.name || 'document'; ftype = dr.mime || 'application/octet-stream';
      } else if (up) {
        fdata = up.data; fname = String(up.filename).replace(/[\/\r\n\0"]/g, '_').slice(0, 190) || 'fichier'; ftype = String(up.type || 'application/octet-stream').slice(0, 120);
      } else return send(400, { error: 'Aucun fichier reçu — choisissez un fichier ou un document.' });
      if (!chat) return send(400, { error: 'Destinataire invalide — utilisez un numéro (ex. 213555123456) ou un identifiant WhatsApp (@c.us).' });
      try {
        const mkFd = () => { const f2 = new FormData(); f2.append('chatId', chat); if (caption) f2.append('caption', caption); f2.append('file', new Blob([fdata], { type: ftype }), fname); return f2; };
        let x = await fetch(WAHA_URL + '/api/' + encodeURIComponent(WAHA_SESSION) + '/files', { method: 'POST', headers: WAHA_KEY ? { 'x-api-key': WAHA_KEY } : {}, body: mkFd(), signal: AbortSignal.timeout(60000), ...DISPATCH });
        if (x.status === 404) { // ancienne version de WAHA : /api/files avec la session dans le formulaire
          const f2 = mkFd(); f2.append('session', WAHA_SESSION);
          x = await fetch(WAHA_URL + '/api/files', { method: 'POST', headers: WAHA_KEY ? { 'x-api-key': WAHA_KEY } : {}, body: f2, signal: AbortSignal.timeout(60000), ...DISPATCH });
        }
        const t2 = await x.text();
        let j2; try { j2 = JSON.parse(t2); } catch { j2 = {}; }
        if (!x.ok) {
          const er = String(j2.message || j2.error || ('WAHA ' + x.status)).slice(0, 220);
          await run('INSERT INTO wa_msgs(chat,dir,body,who,status,err,fname,created) VALUES(?,?,?,?,?,?,?,?)', chat, 'out', caption, au.dname || au.user || '', 'error', er, fname, tsStr(new Date()));
          logSys('error', 'whatsapp', 'WAHA a refusé l\'envoi du fichier (' + er + ')', 'destinataire : ' + chat + '\nfichier : ' + fname + '\nstatut WAHA : ' + x.status + '\nvérifiez la session WhatsApp (QR scanné) dans le dashboard WAHA', 'POST /api/waha/file', au.dname || au.user || '');
          return send(502, { error: 'WAHA a refusé (' + er + ') — vérifiez la session WhatsApp (QR scanné) dans le dashboard WAHA.' });
        }
        const midF = String((j2 && j2.id && (j2.id._serialized || j2.id.id || (typeof j2.id === 'string' && j2.id))) || '').slice(0, 190) || null;
        const ins = await run('INSERT INTO wa_msgs(chat,dir,body,who,status,mid,fname,created) VALUES(?,?,?,?,?,?,?,?)', chat, 'out', caption, au.dname || au.user || '', 'ok', midF, fname, tsStr(new Date()));
        const c = await contactByPhone(chat);
        if (c) { await act(c.id, 'whatsapp', 'Pièce jointe WhatsApp envoyée : ' + fname); await audit(c.id, 'wa_msgs', Number(ins.lastInsertRowid) || null, 'send', 'Fichier WhatsApp envoyé : ' + fname); }
        return send(200, { ok: 1, id: Number(ins.lastInsertRowid) || null, chat, fname, contact: c });
      } catch (e2) {
        const cz = String((e2.cause && e2.cause.code) || e2.message).slice(0, 120);
        logSys('error', 'whatsapp', 'WAHA injoignable (' + cz + ')', 'destinataire : ' + chat + '\nfichier : ' + fname + '\n' + (e2.stack || '').slice(0, 1200), 'POST /api/waha/file', au.dname || au.user || '');
        return send(502, { error: 'WAHA injoignable (' + cz + ') — vérifiez WAHA_URL.' });
      }
    }

    const b = req.method === 'GET' || req.method === 'DELETE' ? {} : await readJson(req);
    const [, , r, id, sub, sub2] = p.split('/');

    // ----- v5.4 : identité de l'appelant (rôle + rubriques autorisées) -----
    const a = await authOf(req, q);
    _auth = a;
    // v5.10 : cookie signé mais compte supprimé/désactivé ou base réinitialisée → on efface la
    // session morte dans la réponse : la redirection du navigateur affichera la page de connexion
    // au lieu de recharger l'application et retomber sur le même 401 (boucle « ne s'ouvre pas »).
    if (!a) { res.setHeader('Set-Cookie', 'crm_auth=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'); return send(401, { error: 'unauthorized' }); }
    // Contrôle d'accès par rubrique : 'ADMIN' = admin uniquement · null = tout utilisateur connecté ·
    // sinon la ou les rubriques cochées pour ce compte (page Utilisateurs). La clé API (n8n, agents) a tous les droits.
    const RULES = { contacts: 'contacts', folders: 'contacts', activities: 'contacts', leads: 'contacts', tasks: 'tasks', contracts: 'contracts', payments: 'payments', invoices: 'contacts', setup: 'ADMIN', alerts: 'alerts', audit: 'dash', stats: 'dash', notifications: null, links: 'sites', n8n: 'n8n', trackers: 'n8n', emails: 'mail', chat: 'ai', chatbot: 'hooks', settings: ['set', 'hooks'], webhook_log: ['set', 'hooks'], branding: 'set', backup: 'set', hooks: 'ADMIN', export: 'ADMIN', users: 'ADMIN', docs: 'docs', wa: 'wa', waha: 'wa', auth: null, config: null, logs: 'ADMIN', 'log-client': null, templates: 'contacts', segments: 'contacts', reminders: null, search: null, push: null, prefs: null, cal: 'cal', appointments: 'cal', students: 'students', formations: 'students', enrollments: 'students', installments: 'students' }; // v5.28 : prefs (auth seul, sans permission de rubrique) — v5.33 : module Élèves
    let need = RULES[r];
    if (r === 'chat' && req.method !== 'POST') need = ['ai', 'memoire']; // la Mémoire IA lit les conversations ; seul l'Assistant IA en envoie
    if (need !== undefined) {
      const ok = need === 'ADMIN' ? isAdmin(a) : need === null ? true : can(a, ...(Array.isArray(need) ? need : [need]));
      if (!ok) return send(403, { error: "Accès refusé — votre compte n'a pas accès à cette rubrique." });
    }
    // Qui est connecté (l'interface adapte le menu et les pages à partir de ces informations)
    if (r === 'auth' && id === 'me' && req.method === 'GET') return send(200, { user: a.user, dname: a.dname || null, uid: a.uid, role: a.role, perms: a.perms, admin: isAdmin(a) });

    // ===== v5.25 : modèles de messages =====
    if (r === 'templates') {
      if (req.method === 'GET' && !id) return send(200, await all('SELECT * FROM templates ORDER BY kind,id'));
      if (req.method === 'POST' && !id) {
        const nm = String(b.name || '').trim().slice(0, 80);
        if (!nm || !String(b.body || '').trim()) return send(400, { error: 'Le nom et le texte du modèle sont requis.' });
        const ins = await insert('templates', { name: nm, kind: ['relance', 'bienvenue', 'renouvellement', 'autre'].includes(b.kind) ? b.kind : 'autre', channel: ['email', 'whatsapp', 'both'].includes(b.channel) ? b.channel : 'both', subject: String(b.subject || '').slice(0, 200), body: String(b.body || '').slice(0, 4000) });
        await audit(null, 'templates', ins.id, 'création', nm);
        return send(200, ins);
      }
      if (req.method === 'PUT' && id) {
        const row = await one('SELECT * FROM templates WHERE id=?', id);
        if (!row) return send(404, { error: 'Modèle introuvable.' });
        await run('UPDATE templates SET name=?, kind=?, channel=?, subject=?, body=? WHERE id=?', String(b.name || row.name).trim().slice(0, 80) || row.name, b.kind !== undefined ? (['relance', 'bienvenue', 'renouvellement', 'autre'].includes(b.kind) ? b.kind : row.kind) : row.kind, b.channel !== undefined ? (['email', 'whatsapp', 'both'].includes(b.channel) ? b.channel : row.channel) : row.channel, b.subject !== undefined ? String(b.subject).slice(0, 200) : row.subject, b.body !== undefined ? String(b.body).slice(0, 4000) : row.body, id);
        return send(200, { ok: 1 });
      }
      if (req.method === 'DELETE' && id) { await run('DELETE FROM templates WHERE id=?', id); return send(200, { ok: 1 }); }
      return send(405, {});
    }
    // ===== v5.25 : segments sauvegardés =====
    if (r === 'segments') {
      if (req.method === 'GET' && !id) return send(200, await all('SELECT * FROM segments ORDER BY id'));
      if (req.method === 'POST' && !id) {
        const nm = String(b.name || '').trim().slice(0, 80);
        if (!nm) return send(400, { error: 'Nom du segment requis.' });
        if (await one('SELECT id FROM segments WHERE lower(name)=lower(?)', nm)) return send(400, { error: 'Un segment porte déjà ce nom.' });
        const ins = await insert('segments', { name: nm, filt: JSON.stringify(b.filt && typeof b.filt === 'object' ? b.filt : {}), creator: a.user || '', created: tsStr(new Date()) });
        await audit(null, 'segments', ins.id, 'création', nm);
        return send(200, ins);
      }
      if (req.method === 'DELETE' && id) { await run('DELETE FROM segments WHERE id=?', id); return send(200, { ok: 1 }); }
      return send(405, {});
    }
    // ===== v5.26 : agenda de rendez-vous =====
    if (r === 'cal') {
      if (id === 'config' && req.method === 'GET') return send(200, { ...(await calCfgOf()), hook: origin0() + '/api/hooks/cal/' + (await calToken()) });
      if (id === 'config' && req.method === 'POST') {
        if (!(isAdmin(a) || can(a, 'set'))) return send(403, { error: "Réservé à l'administrateur (ou accès Paramètres)." });
        const setK = async (k, v) => { if (v === undefined) return; await run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v)); };
        if (b.hours !== undefined) await setK('cal_hours', JSON.stringify(b.hours && typeof b.hours === 'object' ? b.hours : {}));
        if (b.slot !== undefined) await setK('cal_slot', Math.min(120, Math.max(10, parseInt(b.slot, 10) || 30)));
        if (b.days !== undefined) await setK('cal_days', Math.min(365, Math.max(7, parseInt(b.days, 10) || 60)));
        return send(200, { ok: 1 });
      }
      if (id === 'slots' && req.method === 'GET') {
        const d0 = (q.get('date') || todayStr()).slice(0, 10);
        return send(200, { date: d0, slots: await slotsFor(d0) });
      }
      return send(405, {});
    }
    if (r === 'appointments') {
      if (req.method === 'GET') {
        const from = (q.get('from') || '').slice(0, 10), to = (q.get('to') || '').slice(0, 10);
        const rows = from && to
          ? await all('SELECT t.*, c.name contact_name FROM appointments t LEFT JOIN contacts c ON c.id=t.contact_id WHERE t.start >= ? AND t.start < ? ORDER BY t.start', from, to)
          : await all('SELECT t.*, c.name contact_name FROM appointments t LEFT JOIN contacts c ON c.id=t.contact_id ORDER BY t.start DESC LIMIT 500');
        return send(200, rows);
      }
      if (req.method === 'POST') {
        const d0 = String(b.start || '').slice(0, 16).replace('T', ' ');
        if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(d0)) return send(400, { error: 'Date et heure requises (AAAA-MM-JJ HH:MM).' });
        const ins = await calBook(d0.slice(0, 10), d0.slice(11), { id: parseInt(b.contact_id, 10) || null, name: b.contact_name, phone: b.phone, email: b.email }, b.duration, b.title, b.note, a.user || 'manuel');
        return send(200, ins.appointment);
      }
      if (req.method === 'PUT' && id) {
        const row = await one('SELECT * FROM appointments WHERE id=?', id);
        if (!row) return send(404, { error: 'RDV introuvable.' });
        const st = ['prévu', 'fait', 'annulé', 'absent'].includes(b.status) ? b.status : row.status;
        const st0 = b.start ? String(b.start).slice(0, 16).replace('T', ' ') : row.start;
        if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(st0)) return send(400, { error: 'Date invalide.' });
        await run('UPDATE appointments SET status=?, start=?, title=?, note=?, duration=? WHERE id=?', st, st0, b.title !== undefined ? String(b.title).slice(0, 200) : row.title, b.note !== undefined ? String(b.note).slice(0, 1000) : row.note, b.duration !== undefined ? Math.min(480, Math.max(10, parseInt(b.duration, 10) || 30)) : row.duration, id);
        await audit(row.contact_id, 'appointments', id, 'modification', (st !== row.status ? 'statut ' + st : '') + ' · ' + st0);
        return send(200, { ok: 1 });
      }
      if (req.method === 'DELETE' && id) { const row = await one('SELECT * FROM appointments WHERE id=?', id); await run('DELETE FROM appointments WHERE id=?', id); if (row) await audit(row.contact_id, 'appointments', id, 'suppression', row.title); return send(200, { ok: 1 }); }
      return send(405, {});
    }
    // ===== v5.26 : WhatsApp automatique — règles, file d'attente, journal, reprise =====
    if (r === 'wa') {
      if (id === 'rules' && req.method === 'GET') {
        const rows = await all('SELECT r.*, (SELECT COUNT(*) FROM wa_queue q WHERE q.rule_id=r.id AND q.status=\'envoyé\') sent, (SELECT COUNT(*) FROM wa_queue q WHERE q.rule_id=r.id AND q.status IN (\'en attente\',\'échec\')) pending FROM wa_rules r ORDER BY r.id DESC');
        return send(200, { rules: rows, daily_max: WA_DAILY_MAX, bulk_ms: WA_BULK_MS, send_only: WA_SEND_ONLY, paused: (await getSetting('wa_paused')) === '1' });
      }
      if (id === 'rules' && req.method === 'POST') {
        const nm = String(b.name || '').trim().slice(0, 80);
        const kind = ['contract', 'payment', 'contact_new'].includes(b.kind) ? b.kind : null;
        const tpl = String(b.template || '').trim();
        if (!nm || !kind || !tpl) return send(400, { error: 'Nom, type de règle et modèle de message requis.' });
        const h0r = parseInt(b.hour, 10);
        const ins = await insert('wa_rules', { name: nm, kind, days: Math.min(365, Math.max(0, parseInt(b.days, 10) || 0)), hour: isNaN(h0r) ? 9 : Math.min(23, Math.max(0, h0r)), wdays: String(b.wdays || '1,2,3,4,5').split(',').map(x => parseInt(x, 10) || 0).filter(x => x >= 1 && x <= 7).join(',') || '1,2,3,4,5', template: tpl.slice(0, 1000), active: b.active === 0 ? 0 : 1 });
        await audit(null, 'wa_rules', ins.id, 'création', nm);
        return send(200, ins);
      }
      if (id === 'rules' && req.method === 'PUT' && sub) {
        const row = await one('SELECT * FROM wa_rules WHERE id=?', sub);
        if (!row) return send(404, { error: 'Règle introuvable.' });
        if (b.active !== undefined) { await run('UPDATE wa_rules SET active=? WHERE id=?', b.active ? 1 : 0, sub); return send(200, { ok: 1 }); }
        const h0u = b.hour !== undefined ? parseInt(b.hour, 10) : NaN;
        await run('UPDATE wa_rules SET name=?, kind=?, days=?, hour=?, wdays=?, template=? WHERE id=?', String(b.name || row.name).slice(0, 80) || row.name, ['contract', 'payment', 'contact_new'].includes(b.kind) ? b.kind : row.kind, b.days !== undefined ? Math.min(365, Math.max(0, parseInt(b.days, 10) || 0)) : row.days, b.hour !== undefined ? (isNaN(h0u) ? 9 : Math.min(23, Math.max(0, h0u))) : row.hour, b.wdays !== undefined ? (String(b.wdays).split(',').map(x => parseInt(x, 10) || 0).filter(x => x >= 1 && x <= 7).join(',') || row.wdays) : row.wdays, b.template !== undefined ? String(b.template).slice(0, 1000) : row.template, sub);
        return send(200, { ok: 1 });
      }
      if (id === 'rules' && req.method === 'DELETE' && sub) { await run('DELETE FROM wa_rules WHERE id=?', sub); await run('DELETE FROM wa_queue WHERE rule_id=? AND status IN (\'en attente\',\'ignoré\')', sub); return send(200, { ok: 1 }); }
      if (id === 'queue' && req.method === 'GET') {
        const rows = await all('SELECT q.*, r.name rule_name, c.name contact_name FROM wa_queue q LEFT JOIN wa_rules r ON r.id=q.rule_id LEFT JOIN contacts c ON c.id=q.contact_id ORDER BY q.id DESC LIMIT 300');
        const sent0 = (await one("SELECT COUNT(*) n FROM wa_queue WHERE status='envoyé' AND sent_at LIKE ?", todayStr() + '%')).n;
        return send(200, { queue: rows, sent_today: sent0, daily_max: WA_DAILY_MAX, paused: (await getSetting('wa_paused')) === '1', send_only: WA_SEND_ONLY });
      }
      if (id === 'queue' && sub === 'run' && req.method === 'POST') {
        const sc = await waScanRules();
        const wk = await waWorker();
        return send(200, { ok: 1, queued: sc, ...wk, daily_max: WA_DAILY_MAX });
      }
      if (id === 'resume' && req.method === 'POST') {
        await run("INSERT INTO settings(key,value) VALUES('wa_paused','0') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
        waBreak = 0;
        await logSys('info', 'whatsapp', 'File WhatsApp reprise', 'Le disjoncteur a été réarmé — le worker automatique reprend la file.', 'POST /api/wa/resume', a.dname || a.user || '');
        return send(200, { ok: 1 });
      }
      if (id === 'log' && req.method === 'GET') {
        // v5.26 : journal des envois — rapprochement contact par suffixe de numéro (9 derniers chiffres), en JS
        const rows = await all("SELECT id, chat, body, status, err, created FROM wa_msgs WHERE dir='out' ORDER BY id DESC LIMIT 200");
        const cts = await all("SELECT id, name, phone, whatsapp FROM contacts");
        const nameOf = chat => {
          const suf = String(chat || '').replace(/\D/g, '').slice(-9);
          const c = cts.find(x => String(x.whatsapp || '').replace(/\D/g, '').slice(-9) === suf || String(x.phone || '').replace(/\D/g, '').slice(-9) === suf);
          return c ? c.name : '';
        };
        return send(200, rows.map(x => ({ ...x, contact_name: nameOf(x.chat), state: x.status === 'ok' ? 'envoyé' : 'échec' })));
      }
      return send(405, {});
    }
    // ===== v5.25 : détection de doublons à la création (même email ou téléphone) =====
    if (r === 'contacts' && id === 'dup' && req.method === 'GET') {
      const em = (q.get('email') || '').trim().toLowerCase();
      const ph = (q.get('phone') || '').trim().replace(/\D/g, '');
      const suf = ph.slice(-9);
      const out = [];
      if (em) out.push(...(await all('SELECT id,name,company,email,phone FROM contacts WHERE lower(email)=? ORDER BY id DESC LIMIT 3', em)));
      if (suf.length >= 9) out.push(...(await all('SELECT id,name,company,email,phone FROM contacts WHERE phone LIKE ? ORDER BY id DESC LIMIT 3', '%' + suf)));
      const seen = new Set();
      return send(200, { dupes: out.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))) });
    }
    // ===== v5.25 : recherche globale (contacts, contrats, devis/factures, paiements) =====
    if (r === 'search' && req.method === 'GET') {
      const s9 = (q.get('q') || '').trim().slice(0, 80);
      if (s9.length < 2) return send(200, {});
      const lk = '%' + s9.toLowerCase() + '%', lk0 = '%' + s9 + '%';
      const out = {};
      if (can(a, 'contacts')) {
        out.contacts = await all("SELECT id,name,company,email,phone FROM contacts WHERE lower(name) LIKE ? OR lower(COALESCE(email,'')) LIKE ? OR COALESCE(phone,'') LIKE ? OR COALESCE(whatsapp,'') LIKE ? ORDER BY id DESC LIMIT 6", lk, lk, lk0, lk0);
        out.invoices = await all("SELECT t.id, t.type, t.number, t.status, t.total, t.contact_id, c.name contact_name FROM invoices t LEFT JOIN contacts c ON c.id=t.contact_id WHERE lower(COALESCE(t.number,'')) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ? ORDER BY t.id DESC LIMIT 6", lk, lk);
      }
      if (can(a, 'contracts')) out.contracts = await all("SELECT t.id, t.name, t.reference, t.expiry, t.contact_id, c.name contact_name FROM contracts t LEFT JOIN contacts c ON c.id=t.contact_id WHERE lower(t.name) LIKE ? OR lower(COALESCE(t.reference,'')) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ? ORDER BY t.id DESC LIMIT 6", lk, lk, lk);
      if (can(a, 'payments')) out.payments = await all("SELECT t.id, t.label, t.amount, t.due, t.status, t.contact_id, c.name contact_name FROM payments t LEFT JOIN contacts c ON c.id=t.contact_id WHERE lower(t.label) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ? ORDER BY t.id DESC LIMIT 6", lk, lk);
      return send(200, out);
    }
    // ===== v5.25 : rappels automatiques (configuration + déclenchement manuel + historique) =====
    if (r === 'reminders') {
      const setAdmin = isAdmin(a) || can(a, 'set');
      if (req.method === 'GET') {
        const S = Object.fromEntries((await all("SELECT key,value FROM settings WHERE key IN ('remind_on','remind_days','remind_channels','remind_msg_contract','remind_msg_payment')")).map(x => [x.key, x.value]));
        const [mc, sc] = await Promise.all([mailCfg(), smtpCfg()]);
        return send(200, { on: S.remind_on !== '0', days: String(S.remind_days || '30,15,7').split(',').map(x => parseInt(x, 10) || 0).filter(n0 => n0 > 0 && n0 <= 90), channels: String(S.remind_channels || 'email,whatsapp').split(',').map(x => x.trim()).filter(x0 => ['email', 'whatsapp'].includes(x0)), mail_ok: !!(mc.host && mc.user && sc.host && sc.user), wa_ok: !!(WAHA_URL || (WA_CHANNEL === 'cloud' && WA_CLOUD_TOKEN && WA_CLOUD_PHONE_ID)), msg_contract: S.remind_msg_contract || '', msg_payment: S.remind_msg_payment || '', history: await all('SELECT r.*, c.name contact_name FROM reminders r LEFT JOIN contacts c ON c.id=r.contact_id ORDER BY r.id DESC LIMIT 100') });
      }
      if (req.method === 'POST' && (id === 'config' || id === 'run')) {
        if (!setAdmin) return send(403, { error: "Accès refusé — la configuration des rappels est réservée à l'administrateur (ou à l'accès Paramètres)." });
        if (id === 'run') return send(200, await runReminders(true));
        const setK = async (k, v) => { if (v === undefined) return; await run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v)); };
        if (b.on !== undefined) await setK('remind_on', b.on ? '1' : '0');
        if (b.days !== undefined) await setK('remind_days', (Array.isArray(b.days) ? b.days.join(',') : String(b.days)).split(',').map(x => parseInt(x, 10) || 0).filter(n0 => n0 > 0 && n0 <= 90).join(','));
        if (b.channels !== undefined) await setK('remind_channels', (Array.isArray(b.channels) ? b.channels : String(b.channels).split(',')).map(x => String(x).trim()).filter(x0 => ['email', 'whatsapp'].includes(x0)).join(','));
        if (b.msg_contract !== undefined) await setK('remind_msg_contract', String(b.msg_contract).slice(0, 2000));
        if (b.msg_payment !== undefined) await setK('remind_msg_payment', String(b.msg_payment).slice(0, 2000));
        return send(200, { ok: 1 });
      }
      return send(405, {});
    }
    // ===== v5.25 : abonnement notifications push + test =====
    if (r === 'push') {
      if (req.method === 'POST' && id === 'subscribe') {
        const ep = String((b && b.endpoint) || '').trim().slice(0, 500);
        const k = (b && b.keys) || {};
        if (!/^https?:\/\//.test(ep)) return send(400, { error: 'Abonnement push invalide.' });
        await run('DELETE FROM push_subs WHERE endpoint=?', ep);
        await run('INSERT INTO push_subs(endpoint,p256dh,auth,uname,created) VALUES(?,?,?,?,?)', ep, String(k.p256dh || '').slice(0, 200), String(k.auth || '').slice(0, 200), a.user || '', tsStr(new Date()));
        return send(200, { ok: 1 });
      }
      // v5.28 : désabonner cet appareil
      if (req.method === 'POST' && id === 'unsubscribe') {
        const ep = String((b && b.endpoint) || '').trim().slice(0, 500);
        if (!ep) return send(400, { error: 'Endpoint requis.' });
        await run('DELETE FROM push_subs WHERE endpoint=?', ep);
        return send(200, { ok: 1 });
      }
      // v5.28 : préférences de notifications de l'utilisateur connecté (échéances, tâches, alertes, envois groupés)
      if (id === 'prefs' && req.method === 'GET') {
        let p0 = {}; try { p0 = JSON.parse((await getSetting(pushPrefKey(a.user))) || '{}'); } catch {}
        return send(200, { echeances: p0.echeances !== 0 ? 1 : 0, taches: p0.taches !== 0 ? 1 : 0, alertes: p0.alertes !== 0 ? 1 : 0, envois: p0.envois !== 0 ? 1 : 0 });
      }
      if (id === 'prefs' && req.method === 'POST') {
        const cur = { echeances: 1, taches: 1, alertes: 1, envois: 1 };
        try { Object.assign(cur, JSON.parse((await getSetting(pushPrefKey(a.user))) || '{}')); } catch {}
        for (const k of ['echeances', 'taches', 'alertes', 'envois']) if (b && b[k] !== undefined) cur[k] = b[k] ? 1 : 0;
        await setSetting(pushPrefKey(a.user), JSON.stringify(cur));
        return send(200, { ok: 1, prefs: cur });
      }
      if (req.method === 'POST' && id === 'test') {
      // v5.30.1 : « total » = appareils réellement abonnés, « sent » = envois acceptés par le service push,
      // « errors » = refus détaillés (statut + message) — le client n'affiche « aucun appareil » que si total = 0.
      const rs0 = await sendPush('Notification de test', 'Les notifications du CRM sont actives sur cet appareil.', a.user || null, '/#alerts', 'test');
      return send(200, { ok: 1, subs: rs0.sent, sent: rs0.sent, total: rs0.total, errors: rs0.errors });
    }
      return send(405, {});
    }
    // ===== v5.25 : lien public de signature d'un devis =====
    if (r === 'invoices' && id && sub === 'sign-link' && req.method === 'POST') {
      const row = await one('SELECT * FROM invoices WHERE id=?', id);
      if (!row) return send(404, { error: 'Devis introuvable.' });
      let tok = row.sign_token;
      if (!tok) { tok = crypto.randomBytes(16).toString('hex'); await run('UPDATE invoices SET sign_token=? WHERE id=?', tok, id); }
      const origin = (env.PUBLIC_URL || '').replace(/\/+$/, '') || 'http://' + (req.headers.host || 'localhost:' + PORT);
      return send(200, { ok: 1, url: origin + '/sign/' + tok, token: tok, status: row.sign_status || '' });
    }

    // ----- v5.4 : gestion des utilisateurs (admin uniquement) — créer, modifier, activer/désactiver, supprimer -----
    if (r === 'users') {
      const lastAdmin = async tgt => (await one("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1")).n <= 1 && !!tgt && tgt.role === 'admin' && tgt.active == 1;
      if (req.method === 'GET' && !id) return send(200, (await all('SELECT id,username,dname,role,perms,active,created,last_login FROM users ORDER BY id')).map(u => ({ ...u, perms: permsOf(u) })));
      if (req.method === 'POST' && !id) {
        const un = String(b.username || '').trim();
        if (!un || /\s/.test(un)) return send(400, { error: 'Identifiant invalide (non vide, sans espaces)' });
        if (String(b.pass || '').length < 4) return send(400, { error: 'Mot de passe : 4 caractères minimum' });
        if (await one('SELECT id FROM users WHERE lower(username)=lower(?)', un)) return send(400, { error: 'Cet identifiant existe déjà' });
        const role = b.role === 'admin' ? 'admin' : 'user';
        // v5.5 : « nom affiché » optionnel — c'est lui qui apparaît dans « Bonjour … » sur l'accueil
        const dn = String(b.dname || '').trim().slice(0, 80);
        // v5.4 : un utilisateur créé sans préciser les rubriques reçoit le partage par défaut (contacts, contrats, paiements, accueil, tâches, alertes)
        const perms = role === 'admin' ? '["all"]' : JSON.stringify(b.perms === undefined ? DEF_PERMS : normPerms(b.perms));
        const ins = await run('INSERT INTO users(username,dname,pass,role,perms,active,created) VALUES(?,?,?,?,?,1,?)', un, dn || null, hashPass(b.pass), role, perms, tsStr(new Date()));
        return send(200, { ok: 1, id: ins.lastInsertRowid });
      }
      if (!id) return send(404, {});
      const tgt = await one('SELECT * FROM users WHERE id=?', id);
      if (!tgt) return send(404, { error: 'Utilisateur introuvable' });
      if (req.method === 'PUT') {
        if (b.dname !== undefined) await run('UPDATE users SET dname=? WHERE id=?', String(b.dname).trim().slice(0, 80) || null, id); // v5.5 : nom affiché (chaîne vide = effacé)
        if (b.username !== undefined) {
          const un = String(b.username).trim();
          if (!un || /\s/.test(un)) return send(400, { error: 'Identifiant invalide' });
          if (await one('SELECT id FROM users WHERE lower(username)=lower(?) AND id<>?', un, tgt.id)) return send(400, { error: 'Cet identifiant existe déjà' });
          await run('UPDATE users SET username=? WHERE id=?', un, id);
        }
        if (b.pass) {
          if (String(b.pass).length < 4) return send(400, { error: 'Mot de passe : 4 caractères minimum' });
          await run('UPDATE users SET pass=? WHERE id=?', hashPass(b.pass), id);
        }
        if (b.role !== undefined && ['admin', 'user'].includes(b.role) && b.role !== tgt.role) {
          if (Number(id) === a.uid && b.role !== 'admin') return send(400, { error: 'Vous ne pouvez pas retirer votre propre rôle administrateur.' });
          if (await lastAdmin(tgt)) return send(400, { error: "Impossible : c'est le dernier administrateur actif." });
          await run('UPDATE users SET role=?,perms=? WHERE id=?', b.role, b.role === 'admin' ? '["all"]' : JSON.stringify(DEF_PERMS), id);
        }
        if (b.active !== undefined) {
          if (Number(id) === a.uid && !b.active) return send(400, { error: 'Vous ne pouvez pas désactiver votre propre compte.' });
          if (!b.active && (await lastAdmin(tgt))) return send(400, { error: "Impossible : c'est le dernier administrateur actif." });
          await run('UPDATE users SET active=? WHERE id=?', b.active ? 1 : 0, id);
        }
        if (b.perms !== undefined) {
          // v5.4 : un administrateur a toujours tous les accès — les rubriques cochées sont sans effet pour lui (pas d'erreur)
          if (tgt.role === 'admin') return send(200, { ok: 1 });
          await run('UPDATE users SET perms=? WHERE id=?', JSON.stringify(normPerms(b.perms)), id);
        }
        return send(200, { ok: 1 });
      }
      if (req.method === 'DELETE') {
        if (Number(id) === a.uid) return send(400, { error: 'Vous ne pouvez pas supprimer votre propre compte.' });
        if (await lastAdmin(tgt)) return send(400, { error: "Impossible : c'est le dernier administrateur actif." });
        await run('DELETE FROM users WHERE id=?', id);
        return send(200, { ok: 1 });
      }
    }

    // ----- v5.16 : Documents — métadonnées, téléchargement, renommage, suppression -----
    if (r === 'docs') {
      // v5.26 : dossiers de documents — créer, renommer, supprimer (les fichiers repassent « sans dossier »)
      if (id === 'folders' && req.method === 'GET') return send(200, await all('SELECT f.*, (SELECT COUNT(*) FROM docs d WHERE d.folder_id=f.id) n FROM doc_folders f ORDER BY f.name'));
      if (id === 'folders' && req.method === 'POST') {
        const nm = String(b.name || '').trim().slice(0, 80);
        if (!nm) return send(400, { error: 'Nom du dossier requis.' });
        if (await one('SELECT id FROM doc_folders WHERE lower(name)=lower(?)', nm)) return send(400, { error: 'Un dossier porte déjà ce nom.' });
        const ins = await insert('doc_folders', { name: nm, created: tsStr(new Date()) });
        return send(200, ins);
      }
      if (id === 'folders' && req.method === 'DELETE' && sub) { await run('UPDATE docs SET folder_id=NULL WHERE folder_id=?', sub); await run('DELETE FROM doc_folders WHERE id=?', sub); return send(200, { ok: 1 }); }
      if (req.method === 'GET' && !id) {
        const s3 = (q.get('q') || '').trim().toLowerCase();
        const cf0 = parseInt(q.get('contact_id'), 10) || null; // v5.25 : documents d'une fiche client
        const rows = await all('SELECT id,name,mime,size,uploaded_by,created,contact_id,folder_id FROM docs ORDER BY id DESC LIMIT 2000');
        const flt = rows.filter(x => (!cf0 || x.contact_id === cf0) && (!s3 || String(x.name || '').toLowerCase().includes(s3)));
        return send(200, { docs: flt, counts: { all: rows.length, shown: flt.length, total: rows.reduce((t, x) => t + (x.size || 0), 0) } });
      }
      if (!id) return send(404, {});
      const drow = await one('SELECT * FROM docs WHERE id=?', id);
      if (!drow) return send(404, { error: 'Document introuvable' });
      if (req.method === 'GET' && sub === 'file') {
        // v5.28 : notes vocales lisibles partout — plages Range (obligatoires sur Safari/iOS),
        // affichage inline pour l'écoute, téléchargement forcé avec ?dl=1
        let f2; try { f2 = fs.readFileSync(DOCS_DIR + '/' + drow.id); } catch { return send(404, { error: 'Fichier manquant sur le disque du serveur.' }); }
        const fn = String(drow.name || 'document').replace(/["\r\n]/g, '_');
        const dl = q.get('dl') === '1';
        const isAu = String(drow.mime || '').startsWith('audio/');
        const inl = isAu || /^(application\/pdf|image\/|video\/|text\/plain)/i.test(String(drow.mime || '')) || /\.(pdf|png|jpe?g|gif|webp|svg|mp4|webm|txt)$/i.test(fn); // v5.31 : prévisualisable directement dans le CRM
        const cd = ((dl || !inl) ? 'attachment' : 'inline') + '; filename="' + fn + '"; filename*=UTF-8\'\'' + encodeURIComponent(fn);
        const m0 = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
        if (isAu && m0 && (m0[1] !== '' || m0[2] !== '')) {
          let a0 = m0[1] === '' ? 0 : parseInt(m0[1], 10), b0 = m0[2] === '' ? f2.length - 1 : parseInt(m0[2], 10);
          if (isNaN(a0)) a0 = 0; if (isNaN(b0) || b0 >= f2.length) b0 = f2.length - 1;
          if (a0 > b0 || a0 >= f2.length) { res.writeHead(416, { 'content-range': 'bytes */' + f2.length }); return res.end(); }
          res.writeHead(206, { 'content-type': drow.mime || 'audio/webm', 'content-length': b0 - a0 + 1, 'content-range': 'bytes ' + a0 + '-' + b0 + '/' + f2.length, 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'content-disposition': cd });
          return res.end(f2.subarray(a0, b0 + 1));
        }
        res.writeHead(200, { 'content-type': drow.mime || 'application/octet-stream', 'content-length': f2.length, 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'content-disposition': cd });
        return res.end(f2);
      }
      if (req.method === 'PUT') {
        const nn = String(b.name || '').trim().replace(/[\/\r\n\0"]/g, '_').slice(0, 200);
        if (!nn) return send(400, { error: 'Nom invalide' });
        await run('UPDATE docs SET name=? WHERE id=?', nn, id);
        if (b.contact_id !== undefined) await run('UPDATE docs SET contact_id=? WHERE id=?', b.contact_id === null ? null : parseInt(b.contact_id, 10) || null, id); // v5.25
        if (b.folder_id !== undefined) await run('UPDATE docs SET folder_id=? WHERE id=?', b.folder_id === null ? null : parseInt(b.folder_id, 10) || null, id); // v5.26 : déplacer vers un dossier
        return send(200, { ok: 1, name: nn });
      }
      if (req.method === 'DELETE') {
        try { fs.unlinkSync(DOCS_DIR + '/' + drow.id); } catch {}
        await run('DELETE FROM docs WHERE id=?', id);
        return send(200, { ok: 1 });
      }
      return send(405, {});
    }

    // ===== v5.28 : tableau de bord personnalisable — les KPI choisis par l'utilisateur =====
    if (r === 'prefs' && id === 'dash') {
      const dk = 'dash_kpis_' + String(a.user || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
      if (req.method === 'GET') { let v0 = []; try { v0 = JSON.parse((await getSetting(dk)) || '[]'); } catch {} return send(200, { kpis: Array.isArray(v0) ? v0 : [] }); }
      if (req.method === 'POST') {
        const lst = (Array.isArray(b && b.kpis) ? b.kpis : []).map(x => String(x || '').trim()).filter(x => /^[a-z0-9_]{1,20}$/.test(x)).slice(0, 20); // v5.28 : uniquement des ids du catalogue (rejet des autres)
        await setSetting(dk, JSON.stringify(lst));
        return send(200, { ok: 1, kpis: lst });
      }
      return send(405, {});
    }

    // ----- v5.16 : WhatsApp — envoi via un conteneur WAHA + historique local + statut session -----
    if (r === 'waha') {
      if (id === 'status' && req.method === 'GET') {
        // v5.24 : canal officiel WhatsApp Business Cloud — statut propre (activé par WA_CHANNEL=cloud)
        if (WA_CHANNEL === 'cloud') {
          const okC = !!(WA_CLOUD_TOKEN && WA_CLOUD_PHONE_ID);
          const hk0 = { received: (await one('SELECT COUNT(*) n FROM wa_msgs WHERE dir=?', 'in'))?.n || 0, lastIn: (await one('SELECT created FROM wa_msgs WHERE dir=? ORDER BY id DESC LIMIT 1', 'in'))?.created || null };
          return send(200, { configured: okC, channel: 'cloud', ok: okC, session: 'cloud', url: 'WhatsApp Business Cloud (API officielle Meta)', hook: hk0, send_only: WA_SEND_ONLY });
        }
        if (!WAHA_URL) return send(200, { configured: false, url: '', session: WAHA_SESSION, channel: WA_CHANNEL });
        // v5.18 : statut mis en cache 15 s — l'ouverture de l'onglet et le sondage ne bloquent plus sur WAHA
        const st = await cached('waha:st:' + WAHA_SESSION, 15, async () => {
          let ok = false, sess = null, err2 = '';
          try {
            const x = await fetch(WAHA_URL + '/api/sessions', { headers: wahaHeaders(), signal: AbortSignal.timeout(5000), ...DISPATCH });
            if (x.ok) { const j = await x.json().catch(() => ({})); const arr = Array.isArray(j) ? j : j.sessions || []; sess = arr.find(s9 => (s9.name || '') === WAHA_SESSION) || arr[0] || null; ok = true; }
            else err2 = 'WAHA ' + x.status;
          } catch (e2) { err2 = String((e2.cause && e2.cause.code) || e2.message).slice(0, 140); }
          return { ok, sessionStatus: sess ? String(sess.status || '') : '', err: err2 };
        });
        const hk = { received: (await one('SELECT COUNT(*) n FROM wa_msgs WHERE dir=?', 'in'))?.n || 0, lastIn: (await one('SELECT created FROM wa_msgs WHERE dir=? ORDER BY id DESC LIMIT 1', 'in'))?.created || null };
        return send(200, { configured: true, url: WAHA_URL, session: WAHA_SESSION, channel: WA_CHANNEL, ...st, hook: hk, store: wahaStoreOk, send_only: WA_SEND_ONLY });
      }
      if (id === 'chats' && req.method === 'GET') {
        if (q.get('fast') !== '1' && !WA_SEND_ONLY) waSyncAll().catch(() => {}); // v5.20 : badges/aperçus frais — v5.26 : jamais en mode envoi seul
        const s3 = (q.get('q') || '').trim().toLowerCase();
        const fast = q.get('fast') === '1'; // v5.18 : fast=1 → historique local uniquement, réponse instantanée
        const lasts = await all('SELECT m.chat, m.body, m.dir, m.status, m.who, m.created FROM wa_msgs m JOIN (SELECT chat, MAX(id) mx FROM wa_msgs GROUP BY chat) g ON g.chat = m.chat AND g.mx = m.id ORDER BY m.id DESC LIMIT 300');
        const cnts = await all('SELECT chat, COUNT(*) n FROM wa_msgs GROUP BY chat');
        const nBy = {}; for (const x of cnts) nBy[x.chat] = x.n;
        const chats = [];
        const seen = new Set();
        const cts = await all("SELECT id,name,phone,whatsapp FROM contacts WHERE coalesce(phone,'')<>'' OR coalesce(whatsapp,'')<>'' ORDER BY id DESC LIMIT 800");
        const nameByNum = {};
        for (const c of cts) for (const v of [c.phone, c.whatsapp]) { const d = digitsOf(v); if (d.length >= 6) { const k = d.slice(-9); if (!nameByNum[k]) nameByNum[k] = c.name; } }
        const nmOf = chat => nameByNum[digitsOf(chat).slice(-9)] || '';
        if (WAHA_URL && !fast && !WA_SEND_ONLY) { // v5.26 : aucun appel WAHA en mode envoi seul
          // v5.18 : enrichissement WAHA servi du cache 30 s — premier appel au plus 6 s, ensuite instantané
          for (const c of await cached('waha:ch:' + WAHA_SESSION, 30, wahaChatsRaw)) {
            const cid = c.chat;
            const prevL = lasts.find(L => L.chat === cid);
            const nm = nmOf(cid) || c.name || cid.split('@')[0];
            // v5.20 : l'aperçu affiche le message le plus récent — local si plus frais que WAHA
            const ltC = prevL ? Date.parse(String(prevL.created).includes('T') ? String(prevL.created) : String(prevL.created).replace(' ', 'T') + 'Z') : 0;
            const pv = (prevL && prevL.body && (!(c.pvTs || 0) || ltC >= (c.pvTs || 0) - 2000)) ? String(prevL.body) : (c.pv || (prevL && prevL.body ? String(prevL.body) : ''));
            chats.push({ chat: cid, name: nm, n: nBy[cid] || 0, preview: pv, last: prevL ? prevL.created : null });
            seen.add(cid);
          }
        }
        for (const L of lasts) {
          if (seen.has(L.chat)) continue;
          chats.push({ chat: L.chat, name: nmOf(L.chat) || (L.dir === 'in' ? L.who : '') || L.chat.split('@')[0], n: nBy[L.chat] || 0, preview: String(L.body || '').slice(0, 120), last: L.created });
        }
        const flt = chats.filter(c => !s3 || (c.chat + ' ' + c.name + ' ' + c.preview).toLowerCase().includes(s3));
        const contacts = (await all('SELECT id,name,phone,whatsapp FROM contacts ORDER BY lower(name) LIMIT 600'))
          .filter(c => (c.whatsapp || c.phone) && (!s3 || (c.name + ' ' + (c.phone || '') + ' ' + (c.whatsapp || '')).toLowerCase().includes(s3)))
          .slice(0, 60)
          .map(c => ({ id: c.id, name: c.name, num: c.whatsapp || c.phone }));
        return send(200, { chats: flt.slice(0, 120), contacts });
      }
      if (id === 'history' && req.method === 'GET') {
        const chat = wahaChatId(q.get('chat'));
        if (!chat) return send(400, { error: 'Destinataire invalide — utilisez un numéro (ex. 213555123456) ou un identifiant WhatsApp (@c.us).' });
        // v5.19 : récupération directe des messages depuis WAHA — la lecture fonctionne même sans webhook
        let added = 0;
        if (!WA_SEND_ONLY) try { added = await waSyncChat(chat); } catch {} // v5.26 : aucune lecture en mode envoi seul
        const rows = await all('SELECT id,dir,body,who,status,err,mid,fname,created FROM wa_msgs WHERE chat=? ORDER BY id DESC LIMIT 300', chat);
        rows.reverse();
        const c = await contactByPhone(chat);
        return send(200, { chat, contact: c, msgs: rows, synced: added });
      }
      if (id === 'send' && req.method === 'POST') {
        if (WA_CHANNEL !== 'cloud' && !WAHA_URL) { logSys('warn', 'whatsapp', 'Envoi WhatsApp impossible : WAHA_URL manquant', 'Ajoutez la variable WAHA_URL dans Coolify (ex. http://waha:3000) puis redéployez.', 'POST /api/waha/send', a.dname || a.user || ''); return send(400, { error: 'WAHA_URL manquant — ajoutez la variable dans Coolify (ex. http://waha:3000), puis redéployez.' }); }
        const chat = wahaChatId(b.chat);
        const text = String(b.text || '').trim().slice(0, 4000);
        if (!chat || !text) return send(400, { error: 'Destinataire et message requis.' });
        try {
          const sufw = String(chat).replace(/\D/g, '').slice(-8); // v5.26 : désinscription WhatsApp — la fiche fait foi
          const c0w = sufw.length >= 8 ? await one('SELECT id, optout_wa FROM contacts WHERE phone LIKE ? OR whatsapp LIKE ? LIMIT 1', '%' + sufw, '%' + sufw) : null;
          if (c0w && c0w.optout_wa) { logSys('warn', 'whatsapp', 'Envoi WhatsApp ignoré : contact désinscrit', 'destinataire : ' + chat, 'POST /api/waha/send', a.dname || a.user || ''); return send(400, { error: 'ignoré : désinscrit — ce client a coché « Ne plus contacter par WhatsApp » sur sa fiche.' }); }
          const rs = await waSendText(chat, text, a.dname || a.user || '');
          if (!rs.ok) {
            logSys('error', 'whatsapp', 'WAHA a refusé l\'envoi (' + rs.detail + ')', 'destinataire : ' + chat + '\nmessage : ' + text.slice(0, 200) + '\nstatut WAHA : ' + rs.status + '\nvérifiez la session WhatsApp (QR scanné) dans le dashboard WAHA', 'POST /api/waha/send', a.dname || a.user || '');
            return send(502, { error: rs.error });
          }
          const c = await contactByPhone(chat);
          if (c) { await act(c.id, 'whatsapp', 'Message WhatsApp envoyé : ' + text.slice(0, 120)); await audit(c.id, 'wa_msgs', rs.id, 'send', 'Message WhatsApp envoyé'); }
          return send(200, { ok: 1, id: rs.id, chat, contact: c });
        } catch (e2) { const cz = String((e2.cause && e2.cause.code) || e2.message).slice(0, 120); logSys('error', 'whatsapp', 'WAHA injoignable (' + cz + ')', 'destinataire : ' + (chat || b.chat || '?') + '\nurl : ' + WAHA_URL + '\n' + (e2.stack || '').slice(0, 1200) + '\nvérifiez WAHA_URL et que le conteneur WAHA est démarré', 'POST /api/waha/send', a.dname || a.user || ''); return send(502, { error: 'WAHA injoignable (' + cz + ') — vérifiez WAHA_URL.' }); }
      }
      // ----- v5.21 : envoi WhatsApp GROUPÉ — un message personnalisé à plusieurs contacts (un envoi par contact) -----
      // v5.28 : derniers messages reçus (un par contact) — pour l'écran WhatsApp « envoi seul »
      if (id === 'lastin' && req.method === 'GET') {
        const rows = await all("SELECT chat, body, who, created FROM wa_msgs WHERE dir='in' ORDER BY id DESC LIMIT 500");
        const seen = new Set(), out = [];
        for (const x of rows) { if (!x.chat || seen.has(x.chat)) continue; seen.add(x.chat); out.push(x); if (out.length >= 20) break; }
        const cts = await all('SELECT id,name,whatsapp,phone FROM contacts');
        const norm = v0 => String(v0 || '').replace(/[^0-9]/g, '');
        return send(200, out.map(x => { const c0 = cts.find(c0 => (norm(c0.whatsapp) && norm(c0.whatsapp) === norm(x.chat)) || (norm(c0.phone) && norm(c0.phone) === norm(x.chat))); return { chat: x.chat, body: x.body, created: x.created, contact_id: c0 ? c0.id : null, contact_name: c0 ? c0.name : (x.who || x.chat) }; }));
      }
      if (id === 'bulk' && req.method === 'POST') {
        if (WA_CHANNEL !== 'cloud' && !WAHA_URL) return send(400, { error: 'WAHA_URL manquant — ajoutez la variable dans Coolify (ex. http://waha:3000), puis redéployez.' });
        const ids = (Array.isArray(b.ids) ? b.ids : []).map(x => parseInt(x, 10)).filter(x => x > 0).slice(0, 500);
        const text0 = String(b.text || '').trim().slice(0, 4000);
        if (!ids.length || !text0) return send(400, { error: 'Destinataires et message requis.' });
        const results = [];
        for (const cid of ids) {
          const c = await one('SELECT id,name,prenom,email,phone,whatsapp,optout_wa FROM contacts WHERE id=?', cid);
          if (!c) { results.push({ id: cid, name: '', ok: 0, skip: 1, error: 'Contact introuvable' }); continue; }
          if (c.optout_wa) { results.push({ id: cid, name: c.name, ok: 0, skip: 1, error: 'ignoré : désinscrit' }); continue; } // v5.26
          const chat = wahaChatId(c.whatsapp || c.phone);
          if (!chat) { results.push({ id: cid, name: c.name, ok: 0, skip: 1, error: 'Pas de numéro WhatsApp valide' }); continue; }
          try {
            const rs = await waSendText(chat, persTxt(text0, c), a.dname || a.user || '');
            if (!rs.ok) {
              results.push({ id: cid, name: c.name, ok: 0, error: rs.error });
              logSys('error', 'whatsapp', 'Envoi groupé impossible pour ' + (c.name || chat) + ' (' + rs.detail + ')', 'destinataire : ' + chat + '\nstatut WAHA : ' + rs.status, 'POST /api/waha/bulk', a.dname || a.user || '');
            } else {
              results.push({ id: cid, name: c.name, ok: 1 });
              const c2 = await contactByPhone(chat);
              if (c2) await act(c2.id, 'whatsapp', 'Message WhatsApp groupé envoyé : ' + text0.slice(0, 100));
            }
          } catch { results.push({ id: cid, name: c.name, ok: 0, error: 'WAHA injoignable' }); }
          await new Promise(z => setTimeout(z, WA_BULK_MS)); // v5.23 : délai anti-blocage réglable entre chaque envoi (variable WA_BULK_MS)
        }
        const sent = results.filter(x => x.ok).length, failed = results.filter(x => !x.ok && !x.skip).length, skipped = results.filter(x => x.skip).length;
        sendPush('Envois WhatsApp terminés', sent + ' envoyé(s), ' + failed + ' échec(s), ' + skipped + ' ignoré(s)', a.user || '', '/#wa', 'envois').catch(() => {}); // v5.28
        if (failed) logSys('warn', 'whatsapp', 'Envoi WhatsApp groupé : ' + sent + ' envoyé(s), ' + failed + ' échec(s)', 'destinataires : ' + ids.length + '\nmessage : ' + text0.slice(0, 200), 'POST /api/waha/bulk', a.dname || a.user || '');
        return send(200, { ok: 1, sent, failed, skipped, results });
      }
      return send(404, {});
    }

    // ----- n8n -----
    if (r === 'n8n') {
      try {
        if (id === 'status') {
          if (!N8N_BASE || !N8N_KEY) return send(200, { configured: false, base: N8N_BASE, hasKey: !!N8N_KEY });
          try { await n8n('/workflows', { limit: 1 }); return send(200, { configured: true, ok: true, base: N8N_BASE }); } catch (e) { return send(200, { configured: true, ok: false, base: N8N_BASE, error: e.message }); }
        }
        if (id === 'overview') return send(200, await cached('n8n:ov:' + N8N_BASE, TTL, overview));
        if (id === 'workflows') return send(200, await cached('n8n:wf:' + N8N_BASE, 120, workflowsList));
        if (id === 'schema') return send(200, await cached('n8n:sc:' + N8N_BASE + ':' + q.get('workflowId'), 60, () => schema(q.get('workflowId'))));
        if (id === 'nodes') return send(200, await cached('n8n:nd:' + N8N_BASE + ':' + q.get('workflowId'), 60, () => nodeStats(q.get('workflowId'))));
        if (id === 'summary') return send(200, await cached('n8n:sum:' + N8N_BASE + ':' + q.get('workflowId'), 120, () => wfSummary(q.get('workflowId'))));
        if (id === 'output') {
          const wfId = q.get('workflowId');
          if (!wfId) return send(400, { error: 'workflowId manquant' });
          return send(200, await cached('n8n:out:' + N8N_BASE + ':' + wfId + ':' + (q.get('node') || ''), 60, () => wfOutput(wfId, q.get('node') || '')));
        }
        if (id === 'executions' && !sub) {
          const lim = Math.min(250, +q.get('limit') || 50);
          const ex = await cached('n8n:ex:' + N8N_BASE + ':' + q.get('workflowId') + ':' + q.get('status') + ':' + lim, 15, () => pages('/executions', { workflowId: q.get('workflowId'), status: q.get('status'), limit: lim }, lim));
          return send(200, ex.map(meta));
        }
        if (id === 'executions' && sub) {
          const ex = await n8n('/executions/' + encodeURIComponent(sub), { includeData: 'true' });
          const rd = runData(ex) || {}; const nodes = {};
          for (const name of Object.keys(rd)) { const items = nodeItems(rd, name); nodes[name] = { count: items.length, items: items.slice(0, 100), error: (rd[name].find(x => x.error) || {}).error?.message || null }; }
          return send(200, { ...meta(ex), error: execError(ex), nodes, hasData: !!runData(ex) });
        }
        return send(404, {});
      } catch (e) { return send(e.code || 500, { error: e.message }); }
    }

    // ----- trackers (onglets de suivi n8n) + archivages -----
    if (r === 'trackers' && id && sub === 'data' && req.method === 'GET') {
      const t = await one('SELECT * FROM trackers WHERE id=?', id); if (!t) return send(404, { error: 'introuvable' });
      try {
        const force = q.get('force') === '1';
        const last = await one('SELECT id,created FROM tracker_snapshots WHERE tracker_id=? ORDER BY id DESC LIMIT 1', t.id);
        const age = last ? snapAge(last.created) : Infinity;
        // Snapshot du jour : servi instantanément ; s'il date de plus de 45 s, n8n est re-interrogé en arrière-plan
        if (!force && last && age < 864e5) {
          if (age > 45e3 && !TB.has(t.id)) {
            TB.add(t.id);
            trackerData(t).then(d => saveSnapshot(t, d)).catch(() => {}).finally(() => TB.delete(t.id));
          }
          const s = await one('SELECT * FROM tracker_snapshots WHERE tracker_id=? AND id=?', t.id, last.id);
          return send(200, { kpis: JSON.parse(s.kpis || '{}'), cols: JSON.parse(s.cols || '[]'), rows: JSON.parse(s.rows || '[]'), total: s.total, aggs: JSON.parse(s.aggs || '[]'), days: JSON.parse(s.days || '[]'), archived: false });
        }
        const d = await trackerData(t);
        await saveSnapshot(t, d);
        d.archived = true;
        return send(200, d);
      } catch (e) { return send(e.code || 500, { error: e.message }); }
    }
    if (r === 'trackers' && id && sub === 'snapshots' && req.method === 'GET' && !sub2) {
      const l = await all('SELECT id,created,kpis,total FROM tracker_snapshots WHERE tracker_id=? ORDER BY id DESC LIMIT 40', id);
      return send(200, l.map(x => ({ id: x.id, created: x.created, total: x.total, kpis: JSON.parse(x.kpis || '{}') })));
    }
    if (r === 'trackers' && id && sub === 'snapshots' && req.method === 'GET' && sub2) {
      const s = await one('SELECT * FROM tracker_snapshots WHERE tracker_id=? AND id=?', id, sub2);
      if (!s) return send(404, { error: 'introuvable' });
      return send(200, { id: s.id, created: s.created, total: s.total, kpis: JSON.parse(s.kpis || '{}'), days: JSON.parse(s.days || '[]'), aggs: JSON.parse(s.aggs || '[]'), cols: JSON.parse(s.cols || '[]'), rows: JSON.parse(s.rows || '[]') });
    }
    if (r === 'trackers' && id && sub === 'snapshots' && req.method === 'DELETE' && sub2) {
      await run('DELETE FROM tracker_snapshots WHERE tracker_id=? AND id=?', id, sub2);
      return send(200, { ok: 1 });
    }

    // ----- alertes & notifications (remplacent les opportunités) -----
    if (r === 'alerts') {
      if (req.method === 'GET') {
        await maybeScan();
        const st = q.get('status'), sv = q.get('severity');
        // v5.4 : les alertes « Email reçu » ne sont visibles que des comptes ayant accès à l'Email
        const nm = can(a, 'mail') ? '' : " AND a.type != 'email'";
        const rows = await all('SELECT a.*, c.name contact_name FROM alerts a LEFT JOIN contacts c ON c.id=a.contact_id WHERE (?1 IS NULL OR a.status=?1) AND (?2 IS NULL OR a.severity=?2)' + nm + ' ORDER BY a.id DESC LIMIT 300', st, sv);
        return send(200, rows.map(x => ({ ...x, meta: JSON.parse(x.meta || '{}') })));
      }
      if (req.method === 'POST' && id === 'read-all') { await run("UPDATE alerts SET status='read' WHERE status='unread'"); return send(200, { ok: 1 }); }
      if (req.method === 'POST') { const d = await notify(b); return send(200, d); }
      if (req.method === 'PUT' && id) { const d = await update('alerts', id, { status: b.status }); return send(200, d); }
      if (req.method === 'DELETE' && id) { await run('DELETE FROM alerts WHERE id=?', id); return send(200, { ok: 1 }); }
    }
    if (r === 'notifications' && req.method === 'GET') {
      await maybeScan();
      // v5.4 : compteurs et cloche adaptés aux droits — les alertes « Email reçu » et le compteur de mails sont masqués sans accès Email
      const nm = can(a, 'mail') ? '' : " AND type != 'email'";
      const count = (await one('SELECT COUNT(*) n FROM alerts WHERE status=\'unread\'' + nm)).n;
      const items = await all('SELECT a.*, c.name contact_name FROM alerts a LEFT JOIN contacts c ON c.id=a.contact_id WHERE a.status=\'unread\'' + nm + ' ORDER BY a.id DESC LIMIT 12');
      return send(200, { count, mail: can(a, 'mail') ? await mailUnread() : 0, items: items.map(x => ({ ...x, meta: JSON.parse(x.meta || '{}') })) });
    }
    // Webhook entrant : les workflows n8n poussent leurs alertes ici
    if (r === 'hooks' && req.method === 'POST') {
      const list = Array.isArray(b) ? b : [b];
      const out = [];
      for (const a of list) {
        if (!a || !a.title) { out.push({ error: 'title requis' }); continue; }
        let cid = a.contact_id || null;
        if (!cid && a.contact_email) { const c = await one('SELECT id FROM contacts WHERE email=?', a.contact_email); cid = c?.id || null; }
        if (!cid && a.contact_phone) { const c = await one('SELECT id FROM contacts WHERE phone=?', a.contact_phone); cid = c?.id || null; }
        const d = await notify({ title: a.title, message: a.message, severity: a.severity, type: a.type || 'workflow', source: 'n8n', contact_id: cid, dedupe: a.dedupe, meta: a.meta });
        if (d) out.push(d);
      }
      return send(200, { ok: 1, created: out.length, alerts: out });
    }
    if (r === 'audit' && req.method === 'GET') return send(200, await all('SELECT a.*, c.name contact_name FROM audit_log a LEFT JOIN contacts c ON c.id=a.contact_id ORDER BY a.id DESC LIMIT ?', Math.min(200, +q.get('limit') || 30)));

    // ----- contacts : historique complet -----
    if (r === 'contacts' && id && sub === 'history' && req.method === 'GET') {
      const c = await one('SELECT * FROM contacts WHERE id=?', id); if (!c) return send(404, { error: 'introuvable' });
      const [acts, tks, als, ctr, pms, aud] = await Promise.all([
        all('SELECT id,type,text,created FROM activities WHERE contact_id=? ORDER BY id DESC LIMIT 300', id),
        all('SELECT id,title,due,done,created FROM tasks WHERE contact_id=? ORDER BY id DESC LIMIT 200', id),
        all("SELECT id,type,severity,title,message,status,created FROM alerts WHERE contact_id=? ORDER BY id DESC LIMIT 200", id),
        all('SELECT id,name,type,insurer,premium,expiry,status FROM contracts WHERE contact_id=? ORDER BY id DESC LIMIT 100', id),
        all('SELECT id,label,amount,due,paid_at,status,method FROM payments WHERE contact_id=? ORDER BY id DESC LIMIT 200', id),
        all('SELECT id,entity,entity_id,action,detail,created FROM audit_log WHERE contact_id=? ORDER BY id DESC LIMIT 400', id)
      ]);
      return send(200, { contact: c, activities: acts, tasks: tks, alerts: als, contracts: ctr, payments: pms, audit: aud });
    }

    // ----- dossiers de contacts : classement des clients par dossier (créer / renommer / supprimer) -----
    // Supprimer un dossier ne supprime JAMAIS les contacts : ils repassent simplement « sans dossier ».
    if (r === 'folders') {
      // GROUP BY standard : identique sur SQLite et PostgreSQL (la sous-requête corrélée posait
      // problème sur certains moteurs) ; compte les contacts de chaque dossier.
      if (req.method === 'GET' && !id) return send(200, await all('SELECT f.id, f.name, f.created, COUNT(c.id) n FROM folders f LEFT JOIN contacts c ON c.folder_id=f.id GROUP BY f.id, f.name, f.created ORDER BY lower(f.name)'));
      if (req.method === 'POST' && !id) {
        const nm = String(b.name || '').trim();
        if (!nm) return send(400, { error: 'Nom du dossier requis' });
        const exf = await one('SELECT id FROM folders WHERE lower(name)=lower(?)', nm);
        if (exf) return send(200, exf);
        const f = await insert('folders', { name: nm.slice(0, 80) });
        emit('folder.created', f);
        return send(200, f);
      }
      if (req.method === 'PUT' && id) {
        const nm = String(b.name || '').trim();
        if (!nm) return send(400, { error: 'Nom du dossier requis' });
        const f = await update('folders', id, { name: nm.slice(0, 80) });
        emit('folder.updated', f);
        return send(200, f);
      }
      if (req.method === 'DELETE' && id) {
        await run('UPDATE contacts SET folder_id=NULL WHERE folder_id=?', id);
        await run('DELETE FROM folders WHERE id=?', id);
        emit('folder.deleted', { id });
        return send(200, { ok: 1 });
      }
    }

    // ----- déplacement groupé de contacts : cocher 1, 10 ou tous, puis les ranger dans un dossier -----
    // POST /api/contacts/move  { ids: [1,2,3], folder_id: 5 }  — folder_id null (ou absent) = « Sans dossier »
    if (r === 'contacts' && id === 'move' && req.method === 'POST') {
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(x => parseInt(x, 10)).filter(x => x > 0);
      if (!ids.length) return send(400, { error: 'Aucun contact coché — cochez au moins un contact dans le tableau.' });
      const f = b.folder_id ? parseInt(b.folder_id, 10) || null : null;
      let detail = ids.length + ' contact(s) → sans dossier';
      if (f) {
        const fo = await one('SELECT name FROM folders WHERE id=?', f);
        if (!fo) return send(400, { error: 'Dossier introuvable — actualisez la page.' });
        detail = ids.length + ' contact(s) → dossier « ' + fo.name + ' »';
      }
      await run(`UPDATE contacts SET folder_id=? WHERE id IN (${ids.map(() => '?').join(',')})`, f, ...ids);
      await audit(null, 'contacts', f || 0, 'déplacement groupé', detail);
      emit('contacts.moved', { ids, folder_id: f });
      return send(200, { ok: 1, moved: ids.length });
    }

    // ----- suppression groupée : cochez 1, 10 ou tous les contacts puis supprimez en un clic -----
    // POST /api/contacts/delete  { ids: [1,2,3] }  — l'interface demande toujours une confirmation.
    if (r === 'contacts' && id === 'delete' && req.method === 'POST') {
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(x => parseInt(x, 10)).filter(x => x > 0);
      if (!ids.length) return send(400, { error: 'Aucun contact coché — cochez au moins un contact dans le tableau.' });
      await run(`DELETE FROM contacts WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
      await audit(null, 'contacts', 0, 'suppression groupée', ids.length + ' contact(s) supprimé(s)');
      emit('contacts.deleted', { ids });
      return send(200, { ok: 1, deleted: ids.length });
    }

    // ----- v4.6 : IMPORT FAÇON GOOGLE SHEETS — fichier CSV, copier-coller ou feuille partagée -----
    // 1) POST /api/contacts/import/fetch  { url }  → récupère une feuille Google Sheets partagée
    //    « Tout le monde avec le lien » via l'export CSV public de Google (gviz) et renvoie son contenu.
    // 2) POST /api/contacts/import  { headers, rows, mapping, folder_id|folder_name, dup }
    //    → crée le dossier au besoin, les colonnes personnalisées pour les en-têtes non standard
    //    (mappées « custom », max 25/dossier), puis les contacts ; doublons (même email ou téléphone) ignorés.
    if (r === 'contacts' && id === 'import') {
      if (sub === 'fetch' && req.method === 'POST') {
        const u = String((b && b.url) || '').trim();
        const m = u.match(/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
        if (!m) return send(400, { error: "Adresse Google Sheets invalide — collez l'adresse d'une feuille (docs.google.com/spreadsheets/d/…)." });
        const gid = (u.match(/[#&?]gid=(\d+)/) || [])[1] || '';
        const gv = 'https://docs.google.com/spreadsheets/d/' + m[1] + '/gviz/tq?tqx=out:csv' + (gid ? '&gid=' + gid : '');
        let csv = '';
        try {
          const rr = await fetch(gv, { signal: AbortSignal.timeout(25000), headers: { accept: 'text/csv,*/*' } });
          if (!rr.ok) throw new Error(rr.status === 404 ? 'feuille introuvable' : 'HTTP ' + rr.status);
          csv = await rr.text();
        } catch (e) {
          return send(400, { error: "Impossible de lire la feuille (" + (e.message || e) + "). Partagez-la « Tout le monde avec le lien » dans Google Sheets, puis réessayez — ou exportez-la en CSV." });
        }
        if (csv.length > 8e6) return send(400, { error: 'Feuille trop volumineuse (max ~8 Mo) — exportez-la en CSV et importez le fichier.' });
        let name = 'Google Sheets';
        try {
          const hr = await fetch('https://docs.google.com/spreadsheets/d/' + m[1] + '/htmlview', { signal: AbortSignal.timeout(15000) });
          if (hr.ok) {
            const tm = (await hr.text()).match(/<title>([^<]*)<\/title>/i);
            if (tm) name = tm[1].replace(/\s*-\s*Google\s+\S{1,30}\s*$/i, '').trim() || name;
          }
        } catch {}
        return send(200, { ok: 1, name: name.slice(0, 80), csv });
      }
      if (req.method === 'POST') {
        const headers = Array.isArray(b.headers) ? b.headers.map(h => String(h || '').trim()) : [];
        const rowsIn = Array.isArray(b.rows) ? b.rows.slice(0, 5000) : [];
        const mapping = b.mapping && typeof b.mapping === 'object' && !Array.isArray(b.mapping) ? b.mapping : {};
        if (!headers.length || !rowsIn.length) return send(400, { error: "Rien à importer — vérifiez le fichier ou les données collées." });
        // Dossier cible : existant (folder_id) ou créé à la volée d'après son nom
        let fid = parseInt(b.folder_id, 10) || null;
        if (!fid) {
          const nm = String(b.folder_name || '').trim().slice(0, 80);
          if (nm) {
            const exf = await one('SELECT id FROM folders WHERE lower(name)=lower(?)', nm);
            fid = exf ? exf.id : (await insert('folders', { name: nm })).id;
          }
        }
        // Colonnes personnalisées : créées pour les en-têtes mappés « custom » (max 25 par dossier,
        // même règle que l'ajout manuel). Sans dossier ciblé ou au-delà de 25 : l'en-tête est ignoré.
        const cols = fid ? await all('SELECT * FROM contact_columns WHERE folder_id=? ORDER BY position,id', fid) : [];
        const colByL = new Map(cols.map(c => [String(c.name || '').toLowerCase(), c]));
        let colMade = 0, colSkip = 0;
        for (const h of headers) {
          if (!h || mapping[h] !== 'custom') continue;
          const k = h.toLowerCase();
          if (colByL.has(k)) continue;
          if (!fid || cols.length >= 25) { mapping[h] = ''; colSkip++; continue; }
          const rr = await run('INSERT INTO contact_columns(folder_id,name,position) VALUES(?,?,?)', fid, h.slice(0, 60), cols.length);
          const c = await one('SELECT * FROM contact_columns WHERE id=?', rr.lastInsertRowid);
          if (c) { cols.push(c); colByL.set(k, c); colMade++; } else { mapping[h] = ''; colSkip++; }
        }
        // Contacts : mapping en-tête → champ standard / colonne personnalisée ; doublons ignorés
        let made = 0, dup = 0, vide = 0;
        for (const row of rowsIn) {
          const o = {}, cd = {};
          for (let i = 0; i < headers.length; i++) {
            const h = headers[i]; if (!h) continue;
            const v = String((row || [])[i] ?? '').trim().slice(0, 800);
            if (!v) continue;
            const m = mapping[h];
            if (m === 'custom') { const c = colByL.get(h.toLowerCase()); if (c) cd[String(c.id)] = v.slice(0, 500); }
            else if (m && F.contacts.includes(m) && m !== 'folder_id' && m !== 'custom_data') {
              if (m === 'envois') { const n = parseInt(v, 10); o.envois = isNaN(n) ? 0 : n; }
              else if (m === 'date_inscription') o.date_inscription = nDate(v);
              else o[m] = v.slice(0, 500);
            }
          }
          if (!o.name && !o.email && !o.phone && !Object.keys(cd).length) { vide++; continue; }
          if (String(b.dup ?? 'skip') !== 'create') {
            const ph9 = String(o.phone || '').replace(/\D/g, '').slice(-9);
            const du = (o.email && (await one('SELECT id FROM contacts WHERE lower(email)=lower(?)', o.email))) || (o.phone && (await one('SELECT id FROM contacts WHERE phone=?', o.phone))) || (ph9.length >= 9 && (await one('SELECT id FROM contacts WHERE phone LIKE ?', '%' + ph9)));
            if (du) { dup++; continue; }
          }
          if (fid) o.folder_id = fid;
          o.custom_data = JSON.stringify(cd);
          await insert('contacts', o);
          made++;
        }
        const folName = fid ? ((await one('SELECT name FROM folders WHERE id=?', fid)) || {}).name || '' : '';
        await audit(null, 'contacts', fid || 0, 'import', made + ' contact(s) importé(s)' + (folName ? ' dans « ' + folName + ' »' : '') + (dup ? ' · ' + dup + ' doublon(s) ignoré(s)' : '') + (colMade ? ' · ' + colMade + ' colonne(s) créée(s)' : ''));
        emit('contacts.imported', { created: made, duplicates: dup, folder_id: fid, columns: colMade });
        return send(200, { ok: 1, created: made, duplicates: dup, vides: vide, folder_id: fid, folder_name: folName, columns_created: colMade, columns_ignored: colSkip });
      }
    }

    // ----- colonnes personnalisées du tableau contacts (façon Google Sheets) -----
    // Chaque dossier possède ses propres colonnes : GET liste, POST crée, PUT renomme,
    // DELETE supprime (les contacts et les autres colonnes ne sont pas touchés).
    // GET    /api/contacts/columns?folder_id=5   → colonnes du dossier 5 + colonnes GLOBALES (v5.1)
    // GET    /api/contacts/columns              → toutes les colonnes (globales + tous les dossiers)
    // POST   /api/contacts/columns        { name: 'Avancement', folder_id: 5 }  → colonne du dossier
    //                                     { name: 'Avancement' }                → colonne GLOBALE (v5.1, tous les dossiers)
    // PUT    /api/contacts/columns/12     { name: 'Nouveau nom' }
    // DELETE /api/contacts/columns/12
    if (r === 'contacts' && id === 'columns') {
      if (req.method === 'GET' && !sub) {
        const fNum = parseInt(q.get('folder_id'), 10);
        if (fNum > 0) {
          // v5.1 : colonnes globales (sans dossier) d'abord, puis celles du dossier ouvert
          const g = await all('SELECT * FROM contact_columns WHERE folder_id IS NULL ORDER BY position, id');
          const fc = await all('SELECT * FROM contact_columns WHERE folder_id=? ORDER BY position, id', fNum);
          return send(200, [...g, ...fc]);
        }
        return send(200, await all('SELECT * FROM contact_columns ORDER BY folder_id, position, id'));
      }
      if (req.method === 'POST' && !sub) {
        const nm = String(b.name || '').trim().slice(0, 60);
        const f = parseInt(b.folder_id, 10) || null;
        if (!nm) return send(400, { error: 'Nom de colonne requis' });
        // v5.1 : folder_id absent → colonne GLOBALE, visible dans tous les dossiers
        const ex = f
          ? await one('SELECT id FROM contact_columns WHERE folder_id=? AND lower(name)=lower(?)', f, nm)
          : await one('SELECT id FROM contact_columns WHERE folder_id IS NULL AND lower(name)=lower(?)', nm);
        if (ex) return send(400, { error: 'Une colonne « ' + nm + ' » existe déjà' + (f ? ' dans ce dossier.' : '.') });
        const nb = await one('SELECT COUNT(*) n FROM contact_columns WHERE folder_id ' + (f ? '=?' : 'IS NULL'), ...(f ? [f] : []));
        if ((nb.n || 0) >= 25) return send(400, { error: 'Maximum 25 colonnes personnalisées' + (f ? ' par dossier.' : '.') });
        const rr = await run('INSERT INTO contact_columns(folder_id,name,position) VALUES(?,?,?)', f, nm, nb.n || 0);
        const col = await one('SELECT * FROM contact_columns WHERE id=?', rr.lastInsertRowid);
        await audit(null, 'contacts', f, 'colonne ajoutée', 'Colonne « ' + nm + ' » ajoutée' + (f ? ' au dossier' : ' (globale, tous les dossiers)'));
        emit('contact_columns.created', col);
        return send(200, col);
      }
      if (req.method === 'PUT' && sub) {
        const nm = String(b.name || '').trim().slice(0, 60);
        if (!nm) return send(400, { error: 'Nom de colonne requis' });
        const ex = await one('SELECT id FROM contact_columns WHERE folder_id=(SELECT folder_id FROM contact_columns WHERE id=?) AND lower(name)=lower(?) AND id<>?', sub, nm, sub);
        if (ex) return send(400, { error: 'Une colonne « ' + nm + ' » existe déjà dans ce dossier.' });
        await run('UPDATE contact_columns SET name=? WHERE id=?', nm, sub);
        const col = await one('SELECT * FROM contact_columns WHERE id=?', sub);
        await audit(null, 'contacts', col ? col.folder_id : null, 'colonne renommée', 'Colonne renommée « ' + nm + ' »');
        return send(200, col || { ok: 1 });
      }
      if (req.method === 'DELETE' && sub) {
        const col = await one('SELECT * FROM contact_columns WHERE id=?', sub);
        await run('DELETE FROM contact_columns WHERE id=?', sub);
        if (col) await audit(null, 'contacts', col.folder_id, 'colonne supprimée', 'Colonne « ' + col.name + ' » supprimée');
        emit('contact_columns.deleted', { id: sub });
        return send(200, { ok: 1 });
      }
    }

    // ----- v4.8/v4.9/v5.0 : boîte email (rubrique Email) — liste filtrée, lecture, vu/non vu, suppression
    // (jamais réimportés), réglages POP3/SMTP, vérification, reset « nouveaux emails seulement »,
    // ENVOI d'emails avec signature + onglet « Envoyés » -----
    if (r === 'emails') {
      if (req.method === 'GET' && !id) {
        // v4.9 : filtres q (recherche), unread (1 = non lus seulement) + compteurs pour les puces de filtre.
        // La boîte ne contient que les emails arrivés après la connexion (les anciens sont ignorés).
        const s2 = (q.get('q') || '').trim().toLowerCase();
        const unread = q.get('unread') === '1';
        const rows = await all('SELECT id,uid,from_name,from_addr,subject,preview,received,size,seen FROM emails ORDER BY id DESC LIMIT 400');
        const flt = rows.filter(x =>
          (!unread || !x.seen) &&
          (!s2 || [x.from_name, x.from_addr, x.subject, x.preview].some(v => String(v || '').toLowerCase().includes(s2))));
        return send(200, {
          emails: flt.slice(0, 200),
          counts: { all: rows.length, unread: rows.filter(x => !x.seen).length, shown: flt.length },
        });
      }
      // ----- v5.0 : emails ENVOYÉS (onglet « Envoyés ») — liste filtrée, lecture, suppression (unitaire et en lot)
      if (req.method === 'GET' && id === 'sent') {
        if (sub) {
          const row = await one('SELECT * FROM mail_sent WHERE id=?', sub);
          if (!row) return send(404, { error: 'Email envoyé introuvable' });
          return send(200, row);
        }
        const s2 = (q.get('q') || '').trim().toLowerCase();
        const rows = await all('SELECT id,to_addr,to_name,subject,preview,sent,size FROM mail_sent ORDER BY id DESC LIMIT 500');
        const flt = rows.filter(x => !s2 || [x.to_addr, x.to_name, x.subject, x.preview].some(v => String(v || '').toLowerCase().includes(s2)));
        return send(200, { sent: flt.slice(0, 200), counts: { all: rows.length, unread: 0, shown: flt.length } });
      }
      if (req.method === 'DELETE' && id === 'sent' && sub) { await run('DELETE FROM mail_sent WHERE id=?', sub); return send(200, { ok: 1 }); }
      if (req.method === 'POST' && id === 'sent' && sub === 'bulk-delete') {
        const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Number.isFinite);
        if (!ids.length) return send(200, { ok: 1, deleted: 0 });
        const ph = ids.map(() => '?').join(',');
        const r2 = await run(`DELETE FROM mail_sent WHERE id IN (${ph})`, ...ids);
        return send(200, { ok: 1, deleted: r2.changes || ids.length });
      }
      // ----- v5.0 : envoi d'un email (Nouvel email / Répondre / MCP) — signature jointe automatiquement
      if (req.method === 'POST' && id === 'send') {
        const r2 = await mailSend(b);
        if (r2.error) await logSys('error', 'email', 'Envoi email impossible : ' + String(r2.error).slice(0, 250), 'destinataire : ' + String(b.to || '').slice(0, 200) + '\nsujet : ' + String(b.subject || '').slice(0, 150), 'POST /api/emails/send', a.dname || a.user || '');
        return r2.error ? send(502, r2) : send(200, r2);
      }
      // ----- v5.21 : envoi email GROUPÉ — un email personnalisé par contact ({prenom}/{nom}/{email}) -----
      if (req.method === 'POST' && id === 'bulk') {
        const ids = (Array.isArray(b.ids) ? b.ids : []).map(x => parseInt(x, 10)).filter(x => x > 0).slice(0, 500);
        const subject0 = String(b.subject || '').trim().slice(0, 300), body0 = String(b.body || '').trim().slice(0, 20000);
        if (!ids.length || !subject0 || !body0) return send(400, { error: 'Destinataires, sujet et message requis.' });
        const results = [];
        for (const cid of ids) {
          const c = await one('SELECT id,name,prenom,email FROM contacts WHERE id=?', cid);
          if (!c) { results.push({ id: cid, name: '', ok: 0, skip: 1, error: 'Contact introuvable' }); continue; }
          const em = String(c.email || '').trim();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { results.push({ id: cid, name: c.name, ok: 0, skip: 1, error: "Pas d'adresse email valide" }); continue; }
          const sbj = persTxt(subject0, c), msg = persTxt(body0, c);
          const r2 = await mailSend({ to: em, subject: sbj, body: msg, sig: b.sig, attach: b.attach });
          if (r2.error) {
            results.push({ id: cid, name: c.name, email: em, ok: 0, error: r2.error });
            logSys('error', 'email', 'Envoi groupé impossible pour ' + (c.name || em) + ' : ' + String(r2.error).slice(0, 200), 'destinataire : ' + em + '\nsujet : ' + sbj.slice(0, 150), 'POST /api/emails/bulk', a.dname || a.user || '');
          } else {
            results.push({ id: cid, name: c.name, email: em, ok: 1 });
            try { await act(c.id, 'Email', 'Email groupé envoyé : ' + sbj.slice(0, 100)); } catch {}
          }
          await new Promise(z => setTimeout(z, MAIL_BULK_MS)); // v5.23 : délai anti-blocage réglable entre chaque email (variable MAIL_BULK_MS)
        }
        const sent = results.filter(x => x.ok).length, failed = results.filter(x => !x.ok && !x.skip).length, skipped = results.filter(x => x.skip).length;
        if (failed) logSys('warn', 'email', 'Envoi email groupé : ' + sent + ' envoyé(s), ' + failed + ' échec(s)', 'destinataires : ' + ids.length + '\nsujet : ' + subject0.slice(0, 150), 'POST /api/emails/bulk', a.dname || a.user || '');
        return send(200, { ok: 1, sent, failed, skipped, results });
      }
      // ----- v5.0 : test de la connexion sortante (SMTP) sans envoi
      if (req.method === 'POST' && id === 'smtp-test') {
        const sc = await smtpCfg();
        if (!sc.host || !sc.user || !sc.pass) return send(400, { error: "Renseignez le serveur sortant (SMTP), l'identifiant et le mot de passe, puis enregistrez." });
        try { await smtpSession(sc, { test: 1 }); return send(200, { ok: 1 }); }
        catch (e) { logSys('warn', 'email', 'Test SMTP en échec : ' + String(e.message || e).slice(0, 250), 'serveur : ' + sc.host + ':' + sc.port, 'POST /api/emails/smtp-test', a.dname || a.user || ''); return send(502, { error: String(e.message || e).slice(0, 250) }); }
      }
      if (req.method === 'GET' && id === 'status') {
        const cfg = await mailCfg();
        const sc = await smtpCfg();
        return send(200, { configured: !!(cfg.host && cfg.user && cfg.pass), active: cfg.active, host: cfg.host, port: cfg.port, user: cfg.user, tls: cfg.tls, lastCheck: (await getSetting('mail_last_check')) || '', lastError: (await getSetting('mail_last_error')) || '', unread: await mailUnread(), total: (await one('SELECT COUNT(*) n FROM emails')).n, baseline: (await getSetting('mail_baseline')) === '1',
          sent: (await one('SELECT COUNT(*) n FROM mail_sent')).n,
          // v5.2 : indique si la configuration vient des variables d'environnement (Coolify) ou des Réglages
          envPop: !!mailEnvSource.pop, envSmtp: !!mailEnvSource.smtp, dbType: DIALECT,
          smtpConfigured: !!(sc.host && sc.user && sc.pass), smtpHost: sc.host, smtpPort: sc.port, smtpSec: sc.sec, hasSmtpPass: !!(await getSetting('smtp_pass')) || !!cfg.pass,
          fromName: sc.fromName, sig: sc.sig, sigPreview: htmlText(sc.sig).replace(/\s+/g, ' ').slice(0, 150) });
      }
      if (req.method === 'GET' && id) {
        const row = await one('SELECT * FROM emails WHERE id=?', id);
        if (!row) return send(404, { error: 'Email introuvable' });
        if (!row.seen) { await run('UPDATE emails SET seen=1 WHERE id=?', id); row.seen = 1; }
        return send(200, row);
      }
      if (req.method === 'POST' && id === 'settings') {
        const host = String(b.host ?? '').trim().replace(/[\r\n]/g, '');
        const user = String(b.user ?? '').trim().replace(/[\r\n]/g, '');
        const port = parseInt(b.port, 10) || 995;
        if (!host || !user) return send(400, { error: 'Serveur et identifiant requis' });
        const old = await mailCfg();
        if (old.host !== host || old.user !== user) { // changement de compte : la boîte repart à zéro, baseline refaite au prochain contrôle
          await run('DELETE FROM emails');
          await run('DELETE FROM mail_deleted');
          await setSetting('mail_baseline', '0');
        }
        await setSetting('mail_host', host.slice(0, 120));
        await setSetting('mail_port', String(port));
        await setSetting('mail_user', user.slice(0, 200));
        if (b.pass !== undefined && String(b.pass).trim()) await setSetting('mail_pass', String(b.pass).trim().replace(/[\r\n]/g, ''));
        await setSetting('mail_tls', b.tls === '0' || b.tls === 0 || b.tls === false ? '0' : '1');
        await setSetting('mail_active', b.active === '0' || b.active === 0 || b.active === false ? '0' : '1');
        await setSetting('mail_last_error', '');
        // v5.0 : réglages d'envoi (serveur sortant SMTP) + nom d'expéditeur + signature — identifiant et
        // mot de passe d'envoi : par défaut ceux de la boîte (smtp_user / smtp_pass pour une exception)
        if (b.smtp_host !== undefined) await setSetting('smtp_host', String(b.smtp_host).trim().replace(/[\r\n]/g, '').slice(0, 120));
        if (b.smtp_port !== undefined) await setSetting('smtp_port', String(parseInt(b.smtp_port, 10) || 0));
        if (b.smtp_sec !== undefined) await setSetting('smtp_sec', ['ssl', 'starttls', 'none'].includes(String(b.smtp_sec)) ? String(b.smtp_sec) : 'ssl');
        if (b.smtp_user !== undefined) await setSetting('smtp_user', String(b.smtp_user).trim().replace(/[\r\n]/g, '').slice(0, 200));
        if (b.smtp_pass !== undefined && String(b.smtp_pass).trim()) await setSetting('smtp_pass', String(b.smtp_pass).trim().replace(/[\r\n]/g, ''));
        if (b.mail_from_name !== undefined) await setSetting('mail_from_name', String(b.mail_from_name).trim().slice(0, 120));
        if (b.mail_sig !== undefined) await setSetting('mail_sig', String(b.mail_sig).slice(0, 8000));
        await setSetting('smtp_last_error', '');
        return send(200, { ok: 1 });
      }
      if (req.method === 'POST' && id === 'test') {
        const cfg = await mailCfg();
        if (!cfg.host || !cfg.user || !(await getSetting('mail_pass'))) return send(400, { error: "Renseignez le serveur, l'identifiant et le mot de passe, puis enregistrez avant de tester." });
        try { const n = await popSync(cfg, true); return send(200, { ok: 1, messages: n.messages }); }
        catch (e) { return send(502, { error: String(e.message || e).slice(0, 250) }); }
      }
      if (req.method === 'POST' && id === 'check') return send(200, await mailCheck(true));
      if (req.method === 'POST' && id === 'read-all') { await run('UPDATE emails SET seen=1 WHERE seen=0'); return send(200, { ok: 1 }); }
      if (req.method === 'POST' && id === 'bulk-delete') {
        // v4.9 : suppression en lot — { ids: [..] } (sélection précise) ou sans ids (tout le filtre
        // courant : q / unread, sinon toute la boîte du CRM). Les emails supprimés entrent en liste
        // d'oubli : jamais réimportés, jamais réalertés.
        let n = 0;
        if (Array.isArray(b.ids) && b.ids.length) {
          const ids = b.ids.map(Number).filter(Number.isFinite);
          if (!ids.length) return send(200, { ok: 1, deleted: 0 });
          const ph = ids.map(() => '?').join(',');
          const olds = await all(`SELECT uid FROM emails WHERE id IN (${ph})`, ...ids);
          for (const o of olds) await mailForget(o.uid);
          await mailAlertsOff(olds.map(o => o.uid));
          await run(`DELETE FROM emails WHERE id IN (${ph})`, ...ids);
          n = olds.length;
        } else {
          const s2 = String(b.q || '').trim().toLowerCase();
          const unr = b.unread === '1' || b.unread === 1 || b.unread === true;
          const rows = await all('SELECT id,uid,from_name,from_addr,subject,preview,seen FROM emails ORDER BY id DESC LIMIT 400');
          const olds = rows.filter(x =>
            (!unr || !x.seen) &&
            (!s2 || [x.from_name, x.from_addr, x.subject, x.preview].some(v => String(v || '').toLowerCase().includes(s2))));
          for (const o of olds) await mailForget(o.uid);
          await mailAlertsOff(olds.length === rows.length ? undefined : olds.map(o => o.uid));
          for (const o of olds) await run('DELETE FROM emails WHERE id=?', o.id);
          n = olds.length;
          await mailForgetCap();
        }
        return send(200, { ok: 1, deleted: n });
      }
      if (req.method === 'POST' && id === 'bulk-seen') {
        const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Number.isFinite);
        if (!ids.length) return send(200, { ok: 1, updated: 0 });
        const ph = ids.map(() => '?').join(',');
        const r2 = await run(`UPDATE emails SET seen=? WHERE id IN (${ph})`, 1, ...ids);
        return send(200, { ok: 1, updated: r2.changes || ids.length });
      }
      if (req.method === 'POST' && id === 'reset') {
        // v4.9 : efface la boîte du CRM et repart de zéro — au prochain contrôle, tout ce qui est encore
        // sur le serveur est traité comme ancien (ignoré) : seuls les futurs nouveaux emails s'afficheront.
        await run('DELETE FROM emails');
        await run('DELETE FROM mail_deleted');
        await setSetting('mail_baseline', '0');
        await setSetting('mail_last_error', '');
        await mailAlertsOff();
        return send(200, { ok: 1 });
      }
      if (req.method === 'PUT' && id) { await run('UPDATE emails SET seen=? WHERE id=?', b.seen ? 1 : 0, id); return send(200, { ok: 1 }); }
      if (req.method === 'DELETE' && id) { // v4.9 : suppression unitaire — l'email ne revient plus à chaque vérification
        const row = await one('SELECT uid FROM emails WHERE id=?', id);
        await mailForget(row && row.uid);
        await mailAlertsOff(row && row.uid ? [row.uid] : []);
        await run('DELETE FROM emails WHERE id=?', id);
        return send(200, { ok: 1 });
      }
    }

    // ----- v5.3 : sauvegardes — autobackup chaque 24 h (rétention 10 jours), sauvegarde manuelle,
    // téléchargement PC (fichier unique ou ZIP complet), hook n8n, workflow n8n prêt à importer -----
    // GET    /api/backup                → état + liste des fichiers (actif, prochaine, dernière, taille…)
    // POST   /api/backup/run            → sauvegarde maintenant (comptabilisée « manual »)
    // POST   /api/backup/auto {on}      → active / désactive l'autobackup quotidien
    // POST   /api/backup/token          → régénère l'adresse n8n (ancienne adresse invalidée)
    // GET    /api/backup/download/<f>   → télécharge une sauvegarde
    // GET    /api/backup/download-all   → TOUT télécharger sur le PC (ZIP + LISEZMOI)
    // GET    /api/backup/latest?key=CLE → dernier fichier (pour n8n / scripts, auth par ?key=)
    // GET    /api/backup/n8n-workflow   → workflow n8n « Autobackup quotidien » prêt à importer
    // DELETE /api/backup/<f>            → supprime un fichier de sauvegarde
    if (r === 'backup') {
      const bkSend = (path, name) => { const buf = fs.readFileSync(path); res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': buf.length, 'content-disposition': 'attachment; filename="' + name + '"', 'cache-control': 'no-store' }); res.end(buf); };
      if (req.method === 'GET' && !id) return send(200, await backupStatus());
      if (req.method === 'POST' && id === 'run') { const r2 = await createBackup('manual'); return r2.error ? send(500, r2) : send(200, r2); }
      if (req.method === 'POST' && id === 'auto') {
        const on = !(b.on === false || b.on === '0' || b.on === 0);
        await setSetting('backup_auto', on ? '1' : '0');
        await setSetting('backup_last_error', '');
        return send(200, { ok: 1, on });
      }
      if (req.method === 'POST' && id === 'token') { const t = crypto.randomBytes(16).toString('hex'); await setSetting('backup_hook_token', t); return send(200, { ok: 1, token: t }); }
      if (req.method === 'GET' && id === 'download-all') {
        const files = backupFiles();
        const entries = [{ name: 'LISEZMOI-SAUVEGARDE.txt', data: Buffer.from(BK_README(), 'utf8') }, ...files.map(f => ({ name: f.file, data: fs.readFileSync(BACKUP_DIR + '/' + f.file) }))];
        const z = zipFiles(entries);
        res.writeHead(200, { 'content-type': 'application/zip', 'content-length': z.length, 'content-disposition': 'attachment; filename="crm-backups-' + new Date().toISOString().slice(0, 10) + '.zip"', 'cache-control': 'no-store' });
        return res.end(z);
      }
      if (req.method === 'GET' && id === 'n8n-workflow') {
        const borigin = (env.PUBLIC_URL || '').replace(/\/+$/, '') || 'http://' + (req.headers.host || 'localhost:' + PORT);
        const btok = await backupToken();
        const wf = {
          name: 'CRM — Autobackup quotidien (10 jours)',
          nodes: [
            { parameters: { rule: { interval: [{ field: 'hours', hoursInterval: BK_INT_H }] } }, id: 'f1a2b3c4-crm5-4a3b-8c1d-000000000001', name: 'Toutes les ' + BK_INT_H + ' h', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [-460, 0] },
            { parameters: { method: 'POST', url: borigin + '/api/hooks/backup/' + btok + '?download=1', options: { response: { response: { responseFormat: 'file', outputPropertyName: 'data' } } } }, id: 'f1a2b3c4-crm5-4a3b-8c1d-000000000002', name: 'Sauvegarde + fichier', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [-220, 0] },
            { parameters: { operation: 'upload', name: "=CRM-Backup-{{ $now.format('yyyy-LL-dd_HHmm') }}." + (DIALECT === 'postgres' ? 'sql' : 'db'), driveId: { __rl: true, value: 'My Drive', mode: 'list', cachedResultName: 'My Drive' }, folderId: { __rl: true, value: 'root', mode: 'list', cachedResultName: 'Racine (My Drive)' }, options: {} }, id: 'f1a2b3c4-crm5-4a3b-8c1d-000000000003', name: 'Envoyer sur Google Drive', type: 'n8n-nodes-base.googleDrive', typeVersion: 3, position: [40, 0], credentials: { googleDriveOAuth2Api: { id: 'A_CONNECTER', name: 'Compte Google Drive (à connecter)' } } },
          ],
          connections: {
            ['Toutes les ' + BK_INT_H + ' h']: { main: [[{ node: 'Sauvegarde + fichier', type: 'main', index: 0 }]] },
            ['Sauvegarde + fichier']: { main: [[{ node: 'Envoyer sur Google Drive', type: 'main', index: 0 }]] },
          },
          settings: { executionOrder: 'v1' },
          pinData: {},
        };
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="crm-autobackup-n8n.json"', 'cache-control': 'no-store' });
        return res.end(JSON.stringify(wf, null, 2));
      }
      if (req.method === 'GET' && (id === 'download' || id === 'latest') && sub === undefined) {
        // ?key=CLE accepté ici aussi (n8n / scripts) : la protection isAuthed a déjà validé au-dessus
        const f = id === 'latest' ? (backupFiles()[0] || {}).file : null;
        if (!f) return send(404, { error: 'Aucune sauvegarde disponible — lancez-en une d' + "'" + 'abord.' });
        try { return bkSend(BACKUP_DIR + '/' + f, f); } catch { return send(404, { error: 'Fichier illisible' }); }
      }
      if (req.method === 'GET' && id === 'download' && sub) {
        if (!BKNAME.test(sub)) return send(400, { error: 'Nom de fichier invalide' });
        if (!fs.existsSync(BACKUP_DIR + '/' + sub)) return send(404, { error: 'Sauvegarde introuvable' });
        try { return bkSend(BACKUP_DIR + '/' + sub, sub); } catch { return send(404, { error: 'Fichier illisible' }); }
      }
      if (req.method === 'DELETE' && id && BKNAME.test(id)) {
        if (!fs.existsSync(BACKUP_DIR + '/' + id)) return send(404, { error: 'Sauvegarde introuvable' });
        fs.unlinkSync(BACKUP_DIR + '/' + id);
        return send(200, { ok: 1 });
      }
    }

    // ----- v5.24 : devis & factures — PDF professionnel (« Télécharger PDF ») + envoi par email -----
    const fmtDA = v => (Math.round((+v || 0) * 100) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' DA';
    if (r === 'invoices' && req.method === 'POST' && !id) {
      const type0 = b.type === 'facture' ? 'facture' : 'devis';
      if (!b.number) b.number = await invoiceNum(type0);
      if (Array.isArray(b.items)) b.items = JSON.stringify(b.items);
      b.tva = Math.max(0, Math.min(100, +b.tva || 19));
      let tot = 0; try { for (const it0 of JSON.parse(b.items || '[]')) tot += (+it0.qty || 0) * (+it0.price || 0); } catch {}
      b.total = tot * (1 + b.tva / 100);
      b.status = ['brouillon', 'envoyé', 'payé', 'annulé'].includes(b.status) ? b.status : 'brouillon';
      const d = await insert('invoices', b);
      await audit(d.contact_id || null, 'invoices', d.id, 'création', (type0 === 'facture' ? 'Facture ' : 'Devis ') + d.number);
      emit('invoice.created', d);
      return send(200, d);
    }
    if (r === 'invoices' && req.method === 'PUT' && id) {
      if (Array.isArray(b.items)) b.items = JSON.stringify(b.items);
      if (b.items !== undefined || b.tva !== undefined) {
        const cur0 = await one('SELECT items,tva FROM invoices WHERE id=?', id);
        if (cur0) {
          let its = []; try { its = JSON.parse(b.items !== undefined ? b.items : cur0.items || '[]'); } catch {}
          const tva0 = b.tva !== undefined ? Math.max(0, Math.min(100, +b.tva || 0)) : (+cur0.tva || 0);
          let tot = 0; for (const it0 of its) tot += (+it0.qty || 0) * (+it0.price || 0);
          b.tva = tva0;
          b.total = tot * (1 + tva0 / 100);
        }
      }
      const d = await update('invoices', id, b);
      await audit(d && d.contact_id || null, 'invoices', id, 'modification', d ? (d.type === 'facture' ? 'Facture ' : 'Devis ') + d.number : '');
      emit('invoice.updated', d);
      return send(200, d);
    }
    if (r === 'invoices' && id && sub === 'pdf' && req.method === 'GET') {
      const buf0 = await invoicePdf(id);
      if (!buf0) return send(404, { error: 'Devis ou facture introuvable' });
      const inv0 = await one('SELECT type,number FROM invoices WHERE id=?', id);
      const nm0 = (inv0.type === 'facture' ? 'facture-' : 'devis-') + (inv0.number || id) + '.pdf';
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': buf0.length, 'content-disposition': 'attachment; filename="' + nm0 + '"; filename*=UTF-8\'\'' + encodeURIComponent(nm0), 'cache-control': 'no-store' });
      return res.end(buf0);
    }
    if (r === 'invoices' && id && sub === 'email' && req.method === 'POST') {
      const inv0 = await one('SELECT * FROM invoices WHERE id=?', id);
      if (!inv0) return send(404, { error: 'Devis ou facture introuvable' });
      const c0 = inv0.contact_id ? await one('SELECT * FROM contacts WHERE id=?', inv0.contact_id) : null;
      const em = String(b.to || (c0 && c0.email) || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return send(400, { error: 'Aucune adresse email valide — complétez la fiche du client ou indiquez un destinataire.' });
      const buf0 = await invoicePdf(id);
      const doc0 = inv0.type === 'facture' ? 'facture' : 'devis';
      const r2 = await mailSend({ to: em, subject: doc0.charAt(0).toUpperCase() + doc0.slice(1) + ' ' + (inv0.number || ''), body: 'Bonjour' + (c0 && c0.name ? ' ' + c0.name : '') + ',\n\nVeuillez trouver en pièce jointe notre ' + doc0 + ' ' + (inv0.number || '') + " d'un montant de " + fmtDA(inv0.total) + '.\n\nRestant à votre disposition pour toute question,\nCordialement,', rawAtts: [{ filename: doc0 + '-' + (inv0.number || id) + '.pdf', type: 'application/pdf', data: buf0 }] });
      if (r2.error) { await logSys('error', 'email', 'Envoi du ' + doc0 + ' ' + (inv0.number || '') + ' impossible : ' + String(r2.error).slice(0, 200), 'destinataire : ' + em, 'POST /api/invoices/' + id + '/email', a.dname || a.user || ''); return send(502, r2); }
      await run("UPDATE invoices SET status=? WHERE id=?", inv0.status === 'brouillon' ? 'envoyé' : inv0.status, id);
      if (c0) await act(c0.id, 'Email', doc0.charAt(0).toUpperCase() + doc0.slice(1) + ' ' + (inv0.number || '') + ' envoyé à ' + em);
      return send(200, { ok: 1, to: em });
    }

    // ----- v5.24 : assistant de première installation (visible une seule fois, admin uniquement) -----
    if (r === 'setup' && req.method === 'POST') {
      if (!isAdmin(a)) return send(403, { error: 'Administrateur uniquement.' });
      if ((await getSetting('setup_done')) === '1') return send(400, { error: "L'assistant de première installation est déjà terminé." });
      if (b.company !== undefined) { const v0 = String(b.company || '').trim().slice(0, 120); if (v0) await setSetting('company', v0); }
      if (b.logo !== undefined && b.logo) { const v0 = String(b.logo || '').trim(); if (v0.length > 400000) return send(400, { error: 'Logo trop lourd (max ~300 Ko).' }); await setSetting('logo', v0); }
      if (b.company_email !== undefined) await setSetting('company_email', String(b.company_email || '').trim().slice(0, 160));
      if (b.company_phone !== undefined) await setSetting('company_phone', String(b.company_phone || '').trim().slice(0, 60));
      if (b.company_address !== undefined) await setSetting('company_address', String(b.company_address || '').trim().slice(0, 240));
      if (b.invoice_terms !== undefined) await setSetting('invoice_terms', String(b.invoice_terms || '').slice(0, 2000));
      if (b.adminPass) {
        if (String(b.adminPass).length < 6) return send(400, { error: 'Mot de passe administrateur : 6 caractères minimum.' });
        const uid = a.uid || ((await one("SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY id LIMIT 1")) || {}).id;
        if (uid) await run('UPDATE users SET pass=? WHERE id=?', hashPass(b.adminPass), uid);
      }
      await setSetting('setup_done', '1');
      return send(200, { ok: 1 });
    }

    // ----- v5.33 : module Élèves — création d'inscription avec échéancier automatique -----
    // mode « complet » → une seule échéance du montant total ; mode « tranches » → n tranches
    // égales (reste sur la dernière), première échéance = start/aujourd'hui, écart réglable.
    // NB : la sous-action « /api/enrollments/{id}/schedule » est traitée plus bas — ce bloc ne
    // capte que la CRÉATION (POST sans id) pour ne pas masquer la régénération de l'échéancier.
    if (r === 'enrollments' && !id && req.method === 'POST') {
      if (!+b.student_id) return send(400, { error: "L'élève est requis." });
      if (!+b.formation_id) return send(400, { error: 'La formation est requise.' });
      const st0 = await one('SELECT id FROM students WHERE id=?', +b.student_id);
      if (!st0) return send(404, { error: 'Élève introuvable.' });
      const f0 = await one('SELECT * FROM formations WHERE id=?', +b.formation_id);
      if (!f0) return send(404, { error: 'Formation introuvable.' });
      const mode = b.mode === 'tranches' ? 'tranches' : 'complet';
      const total = Math.round(+b.total || +f0.price || 0);
      if (total <= 0) return send(400, { error: 'Le montant total de la formation doit être supérieur à 0.' });
      const tranches = mode === 'tranches' ? Math.max(2, Math.min(24, parseInt(b.tranches, 10) || 2)) : 1;
      const ins = await insert('enrollments', { student_id: +b.student_id, formation_id: +b.formation_id, mode, total, status: b.status || 'en cours', start: b.start || day0(), notes: b.notes || '' });
      await genSchedule(ins.id, total, tranches, b.first_due || b.start, b.gap_days);
      await audit(null, 'enrollments', ins.id, 'création', (f0.name || 'Formation') + ' — ' + (mode === 'complet' ? 'paiement complet' : tranches + ' tranches') + ' · ' + total);
      return send(200, { ...ins, tranches });
    }
    // ----- v5.33 : régénération de l'échéancier — redistribue le RESTANT (total − déjà payé) -----
    // sur n tranches ; les tranches déjà payées sont conservées telles quelles.
    if (r === 'enrollments' && id && sub === 'schedule' && req.method === 'POST') {
      const en0 = await one('SELECT * FROM enrollments WHERE id=?', id);
      if (!en0) return send(404, { error: 'Inscription introuvable.' });
      const paidRows = await all('SELECT COALESCE(SUM(amount),0) s FROM installments WHERE enrollment_id=? AND paid=1', id);
      const rest = Math.round(+en0.total - (paidRows[0] ? +paidRows[0].s : 0));
      if (rest <= 0) return send(400, { error: 'Tout est déjà encaissé — rien à répartir.' });
      await run('DELETE FROM installments WHERE enrollment_id=? AND paid=0', id);
      const tranches = Math.max(1, Math.min(24, parseInt(b.tranches, 10) || 2));
      await genSchedule(id, rest, tranches, b.first_due, b.gap_days);
      await audit(null, 'enrollments', id, 'échéancier', 'Régénération : ' + tranches + ' tranche(s) pour le restant');
      return send(200, { ok: 1, rest, tranches });
    }

    // ----- CRUD générique -----
    if (F[r]) {
      if (req.method === 'GET') {
        if (r === 'contacts') {
          if (id) return send(200, (await one('SELECT * FROM contacts WHERE id=?', id)) || {});
          const w = [], A2 = [];
          const s2 = (q.get('q') || '').trim();
          if (s2) {
            w.push('(name LIKE ? OR prenom LIKE ? OR email LIKE ? OR phone LIKE ? OR whatsapp LIKE ? OR profile LIKE ? OR vous_etes LIKE ? OR company LIKE ? OR formation LIKE ? OR commentaire LIKE ?)');
            for (let i = 0; i < 10; i++) A2.push('%' + s2 + '%');
          }
          const fNum = parseInt(q.get('folder_id'), 10);
          if (fNum > 0) { w.push('folder_id=?'); A2.push(fNum); }
          return send(200, await all('SELECT * FROM contacts' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY id DESC', ...A2));
        }
        if (id) return send(200, (await one(`SELECT * FROM ${r} WHERE id=?`, id)) || {});
        // Liste Tâches / Contrats / Paiements : requête sans paramètre numéroté et id filtre
        // strictement numérique — une valeur vide ou non numérique (ex. ?contact_id=) ne fait
        // plus planter PostgreSQL (« invalid input syntax for integer ») ni l'affichage côté CRM.
        if (HAS.includes(r)) {
          const cNum = parseInt(q.get('contact_id'), 10);
          const rows = cNum > 0
            ? await all(`SELECT t.*, c.name contact_name FROM ${r} t LEFT JOIN contacts c ON c.id=t.contact_id WHERE t.contact_id=? ORDER BY t.id DESC`, cNum)
            : await all(`SELECT t.*, c.name contact_name FROM ${r} t LEFT JOIN contacts c ON c.id=t.contact_id ORDER BY t.id DESC`);
          return send(200, rows);
        }
        return send(200, await all(`SELECT * FROM ${r} ORDER BY id DESC`));
      }
      if (req.method === 'POST') {
        if (r === 'contacts' && b.owner === undefined) b.owner = a.user || ''; // v5.25 : commercial responsable = créateur
        const d = await insert(r, b);
        const cid = d.contact_id || (r === 'contacts' ? d.id : null);
        await audit(cid, r, d.id, 'création', d.name || d.title || d.label || (d.type ? d.type + ' · ' : '') + (d.text || ''));
        emit(r + '.created', d);
        if (r === 'tasks') sendPush('Nouvelle tâche', String(d.title || '').slice(0, 120) + (d.due ? ' — pour le ' + d.due : ''), null, '/#tasks', 'taches').catch(() => {}); // v5.28 : notification « nouvelle tâche » (si l'utilisateur l'a choisie)
        return send(200, d);
      }
      if (req.method === 'PUT' && id) {
        const d = await update(r, id, b);
        const cid = d.contact_id || (r === 'contacts' ? d.id : null);
        await audit(cid, r, d.id, 'modification', d.name || d.title || d.label || (d.type ? d.type + ' · ' : '') + (d.text || ''));
        emit(r + '.updated', d);
        return send(200, d);
      }
      if (req.method === 'DELETE' && id) {
        // v5.33 : une formation utilisée par des inscriptions ne peut pas être supprimée (contrôle AVANT)
        if (r === 'formations') {
          const used = await one('SELECT COUNT(*) n FROM enrollments WHERE formation_id=?', id);
          if (used && +used.n > 0) return send(400, { error: 'Impossible de supprimer : ' + used.n + ' inscription(s) utilisent cette formation. Désactivez-la plutôt (case « active »).' });
        }
        const old = await one(`SELECT * FROM ${r} WHERE id=?`, id);
        await run(`DELETE FROM ${r} WHERE id=?`, id);
        if (r === 'trackers') await run('DELETE FROM tracker_snapshots WHERE tracker_id=?', id); // supprimer un suivi efface aussi ses archivages
        // v5.33 : module Élèves — suppression en cascade (inscription → tranches ; élève → inscriptions + tranches)
        if (r === 'enrollments') await run('DELETE FROM installments WHERE enrollment_id=?', id);
        if (r === 'students') {
          const en = await all('SELECT id FROM enrollments WHERE student_id=?', id);
          for (const e0 of en) await run('DELETE FROM installments WHERE enrollment_id=?', e0.id);
          await run('DELETE FROM enrollments WHERE student_id=?', id);
        }
        if (old) await audit(old.contact_id || (r === 'contacts' ? old.id : null), r, id, 'suppression', old.name || old.title || old.label || old.text || '');
        emit(r + '.deleted', { id });
        return send(200, { ok: 1 });
      }
    }
    if (r === 'leads' && req.method === 'POST') {
      let c = (b.email && await one('SELECT * FROM contacts WHERE email=?', b.email)) || (b.phone && await one('SELECT * FROM contacts WHERE phone=?', b.phone));
      c = c ? await update('contacts', c.id, b) : await insert('contacts', b);
      await act(c.id, 'Système', 'Lead reçu' + (b.source ? ' via ' + b.source : ''));
      await audit(c.id, 'contacts', c.id, 'lead', 'Lead reçu' + (b.source ? ' via ' + b.source : ''));
      await notify({ contact_id: c.id, source: 'system', type: 'lead', severity: 'info', title: 'Nouveau lead : ' + (c.name || c.email || c.phone), message: b.source ? 'Source : ' + b.source : '', meta: { contact_id: c.id }, dedupe: 'lead:' + c.id + ':' + Date.now() });
      emit('lead.created', { contact: c });
      return send(200, { contact: c });
    }
    if (r === 'webhook_log') {
      if (req.method === 'GET') return send(200, await all('SELECT id,event,status,created FROM webhook_log ORDER BY id DESC LIMIT 100'));
      if (id === 'test') { await emit('test', { ok: 1 }); return send(200, { ok: 1 }); }
      if (sub === 'retry') { const w = await one('SELECT * FROM webhook_log WHERE id=?', id); if (!w) return send(404, {}); const st = HOOK ? await post(w.payload) : 'non configuré'; await run('UPDATE webhook_log SET status=? WHERE id=?', st, id); return send(200, { status: st }); }
    }
    // ----- v5.17 : journal des erreurs système (admin uniquement) — consultation, recherche, purge -----
    if (r === 'logs') {
      if (req.method === 'GET') {
        const lv = String(q.get('level') || ''), qs = String(q.get('q') || '').trim(), lim = Math.min(500, +q.get('limit') || 300);
        const w = [], args = [];
        if (lv === 'error' || lv === 'warn') { w.push('level=?'); args.push(lv); }
        if (qs) { w.push('(msg LIKE ? OR detail LIKE ? OR path LIKE ? OR who LIKE ? OR source LIKE ?)'); const lk = '%' + qs + '%'; args.push(lk, lk, lk, lk, lk); }
        const items = await all('SELECT * FROM sys_log' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY id DESC LIMIT ' + lim, ...args);
        const counts = {}; for (const x of await all('SELECT level, COUNT(*) n FROM sys_log GROUP BY level')) counts[x.level] = x.n;
        return send(200, { items, counts, total: (await one('SELECT COUNT(*) n FROM sys_log')).n });
      }
      if (req.method === 'DELETE') { await run('DELETE FROM sys_log'); return send(200, { ok: 1 }); }
      return send(404, {});
    }
    // ----- v5.17 : réception des erreurs JavaScript du navigateur (tout utilisateur connecté) -----
    if (r === 'log-client' && req.method === 'POST') {
      const items = Array.isArray(b.items) ? b.items.slice(0, 10) : [{ message: b.message, detail: b.detail || b.stack, path: b.path }];
      let n = 0;
      for (const it of items) if (it && String(it.message || '').trim()) { await logSys('error', 'navigateur', String(it.message).slice(0, 600), String(it.detail || '').slice(0, 4000), String(it.path || '').slice(0, 250), (a.dname || a.user || '') + ' — ' + String(req.headers['user-agent'] || '').slice(0, 80)); n++; }
      return send(200, { ok: 1, saved: n });
    }
    // ----- réglages sauvegardés (consignes du chatbot, adresse du chatbot) + régénération du lien formulaire -----
    if (r === 'settings') {
      // v5.4 : les mots de passe ne sont JAMAIS renvoyés ; les tokens de webhook ne sont renvoyés qu'aux accès Paramètres
      if (req.method === 'GET') { const o = Object.fromEntries((await all('SELECT key,value FROM settings')).map(x => [x.key, x.value])); delete o.mail_pass; delete o.smtp_pass; if (o.ai_or_key) { o.ai_or_key_set = '1'; delete o.ai_or_key; } /* v5.27 : clé OpenRouter jamais renvoyée */ for (const k of ['api_key_generated', 'admin_pass_generated', 'auth_secret']) delete o[k]; /* v5.24 : secrets jamais renvoyes */ if (!can(a, 'set')) for (const k of ['contact_hook_token', 'alert_hook_token', 'backup_hook_token']) delete o[k]; return send(200, o); }
      if (id === 'hook-token' && req.method === 'POST') { const t = crypto.randomBytes(16).toString('hex'); await setSetting('contact_hook_token', t); return send(200, { ok: 1, token: t }); }
      if (id === 'alert-token' && req.method === 'POST') { const t = crypto.randomBytes(16).toString('hex'); await setSetting('alert_hook_token', t); return send(200, { ok: 1, token: t }); }
      if (req.method === 'POST') {
        for (const [k, v] of Object.entries(b)) if (['bot_consignes', 'bot_webhook_url', 'company_email', 'company_phone', 'company_address', 'invoice_terms', 'lang', 'ai_or_key', 'ai_or_model', 'ai_or_url'].includes(k)) await setSetting(k, String(v ?? '').slice(0, 30000));
        return send(200, { ok: 1 });
      }
    }
    // ===== v5.27 : Assistant IA (OpenRouter) — génération email / WhatsApp =====
    if (r === 'ai' && id === 'generate' && req.method === 'POST') {
      const aic = await aiCfgOf();
      if (!aic.key) return send(400, { error: 'Aucune clé OpenRouter — ouvrez Paramètres → Assistant IA (ou définissez OPENROUTER_KEY dans Coolify).' });
      const kind = (b && b.kind) === 'wa' ? 'wa' : 'email';
      let ct = null;
      if (b && b.contact_id) { try { ct = await one('SELECT * FROM contacts WHERE id=?', Number(b.contact_id) || 0); } catch {} }
      const out0 = await aiGenText(aic, kind, ct, String((b && b.note) || ''), String((b && b.to) || '').slice(0, 300));
      if (out0.error) {
        try { await run('INSERT INTO sys_log(level,source,msg,detail) VALUES(?,?,?,?)', ['err', 'ai', 'génération ' + kind, String(out0.error).slice(0, 300)]); } catch {}
        return send(502, { error: out0.error });
      }
      return send(200, { ok: 1, kind, ...(kind === 'email' ? { subject: out0.subject || '' } : {}), body: out0.body || '', model: aic.model });
    }
    // Envoyer les consignes au chatbot (webhook configuré ici ou variable CHAT_WEBHOOK_URL)
    if (r === 'chatbot' && id === 'push' && req.method === 'POST') {
      const url = (await getSetting('bot_webhook_url')) || process.env.CHAT_WEBHOOK_URL || '';
      if (!url) return send(400, { error: 'Aucune adresse de chatbot : renseignez le champ « Connexion du chatbot » ou la variable CHAT_WEBHOOK_URL dans Coolify' });
      const consignes = (await getSetting('bot_consignes')) || '';
      let st = 'ok';
      try { const x2 = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'consignes', consignes, at: new Date().toISOString() }), signal: AbortSignal.timeout(15000), ...DISPATCH }); st = x2.ok ? 'ok' : 'erreur ' + x2.status; } catch { st = 'échec'; }
      await run('INSERT INTO webhook_log(event,status,payload) VALUES(?,?,?)', 'chatbot.consignes', st, JSON.stringify({ consignes: consignes.slice(0, 500) }));
      return send(200, { ok: st === 'ok', status: st });
    }
    if (r === 'stats' && req.method === 'GET') {
      await maybeScan();
      const T9 = todayStr(), ym = T9.slice(0, 7), until30 = addDays(30), since180 = addDays(-180);
      const [tc, td, au, ce, pl, ca, enc, ex30, renT, renR, own] = await Promise.all([
        one('SELECT COUNT(*) n FROM contacts'), one('SELECT COUNT(*) n FROM tasks WHERE done=0 AND due IS NOT NULL AND due<=?', T9),
        unreadCount(), one("SELECT COUNT(*) n FROM contracts WHERE status='actif' AND expiry IS NOT NULL AND expiry<=?", addDays(ALERT_DAYS)),
        one("SELECT COUNT(*) n FROM payments WHERE status NOT IN ('payé','annulé') AND due IS NOT NULL AND due<?", T9),
        one("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status='payé' AND paid_at LIKE ?", ym + '%'),
        one("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status NOT IN ('payé','annulé')"),
        one("SELECT COUNT(*) n FROM contracts WHERE status='actif' AND expiry IS NOT NULL AND expiry<=?", until30),
        one('SELECT COUNT(*) n FROM contracts WHERE expiry IS NOT NULL AND expiry<=? AND expiry>=?', T9, since180),
        one('SELECT COUNT(*) n FROM contracts c1 WHERE c1.expiry IS NOT NULL AND c1.expiry<=? AND c1.expiry>=? AND EXISTS(SELECT 1 FROM contracts c2 WHERE c2.contact_id=c1.contact_id AND c2.id!=c1.id AND c2.start IS NOT NULL AND c2.start>=c1.expiry)', T9, since180),
        all("SELECT COALESCE(c.owner,'') o, COUNT(DISTINCT c.id) nc, COALESCE(SUM(CASE WHEN p.status='payé' AND p.paid_at LIKE ? THEN p.amount ELSE 0 END),0) ca FROM contacts c LEFT JOIN payments p ON p.contact_id=c.id GROUP BY o ORDER BY ca DESC", ym + '%')
      ]);
      const exl = await all("SELECT c.id, c.name, c.expiry, ct.name contact_name, ct.id contact_id FROM contracts c LEFT JOIN contacts ct ON ct.id=c.contact_id WHERE c.status='actif' AND c.expiry IS NOT NULL AND c.expiry<=? ORDER BY c.expiry LIMIT 6", until30);
      return send(200, { contacts: tc.n, tasks_due: td.n, alerts_unread: au, contracts_expiring: ce.n, payments_late: pl.n,
        ca_mois: ca.s || 0, a_encaisser: enc.s || 0, contrats_expirant_30j: ex30.n, taux_renouvellement: renT.n ? Math.round((renR.n / renT.n) * 100) : null, contrats_expirants: exl,
        par_commercial: own.map(x => ({ owner: x.o || '(non assigné)', contacts: x.nc, ca_mois: x.ca || 0 })) });
    }
    if (r === 'branding' && req.method === 'POST') {
      const set = async (k, v) => { if (v === '') await run('DELETE FROM settings WHERE key=?', k); else await run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v); };
      if (b.logo !== undefined) { const v = String(b.logo || '').trim(); if (v.length > 400000) return send(400, { error: 'Logo trop lourd (max ~300 Ko) : utilisez une URL ou une image plus petite.' }); await set('logo', v); }
      if (b.company !== undefined) await set('company', String(b.company || '').trim());
      return send(200, { ok: 1 });
    }
    // v5.4 : la configuration complète (clé API, adresses de webhooks) n'est envoyée qu'à l'admin ou à l'accès Paramètres
    const cfgFull = isAdmin(a) || can(a, 'set');
    if (r === 'config') {
      const hook = process.env.CHAT_WEBHOOK_URL;
      const agents = (env.AGENTS || '').split(';').map(x => x.trim()).filter(Boolean).map(x => { const i = x.indexOf('='); return i < 0 ? { name: 'Assistant', id: x } : { name: x.slice(0, i).trim() || 'Assistant', id: x.slice(i + 1).trim() }; });
      const a2 = !agents.length && hook ? [{ name: 'Assistant', id: 'default' }] : agents;
      const S = Object.fromEntries((await all('SELECT key,value FROM settings')).map(x => [x.key, x.value]));
      const origin = (env.PUBLIC_URL || '').replace(/\/+$/, '') || 'http://' + (req.headers.host || 'localhost:' + PORT);
      const out = { company: S.company || env.COMPANY || 'Mon entreprise', logo: S.logo || LOGO, librechat: env.LIBRECHAT_URL || '', hook: !!HOOK, chat: !!(hook || (env.LIBRECHAT_URL && env.LIBRECHAT_API_KEY)), n8n: !!(N8N_BASE && N8N_KEY), agents: a2, alertDays: ALERT_DAYS, db: { type: DIALECT, redis: !!RC }, apiBase: origin, botUrl: S.bot_webhook_url || hook || '', waha: !!WAHA_URL, wahaSession: WAHA_SESSION, waChannel: WA_CHANNEL, waSendOnly: WA_SEND_ONLY, waDailyMax: WA_DAILY_MAX, lang: S.lang || 'fr', companyEmail: S.company_email || '', companyPhone: S.company_phone || '', companyAddress: S.company_address || '', setupPending: !((await getSetting('setup_done')) === '1'), aiModel: S.ai_or_model || '', aiKeySet: !!(S.ai_or_key || env.OPENROUTER_KEY) };
      if (cfgFull) { const tok = await hookToken(), atok = await alertToken(), bktok = await backupToken(); out.contactHookUrl = origin + '/api/hooks/contact/' + tok; out.alertsHookUrl = origin + '/api/hooks/alerts/' + atok; out.backupHookUrl = origin + '/api/hooks/backup/' + bktok; out.calHookUrl = origin + '/api/hooks/cal/' + (await calToken()); /* v5.26 : agenda chatbot */ out.mcpUrl = origin + '/mcp?token=' + encodeURIComponent(KEY); out.apiKey = KEY; out.wahaHookUrl = origin + '/api/hooks/waha/' + (await wahaToken()); out.keyUrlDeprecated = true; /* v5.24 : ?key=/?token= dépréciés — Authorization: Bearer recommandé */ }
      return send(200, out);
    }
    // Liste des conversations IA (fiche client + onglet Mémoire IA)
    if (r === 'chat' && id === 'sessions' && req.method === 'GET') {
      const rows = await all("SELECT agent, session, COUNT(*) AS n, MAX(id) AS mx, MAX(created) AS last, (SELECT content FROM chat_messages p WHERE p.agent=c.agent AND p.session=c.session ORDER BY p.id DESC LIMIT 1) AS preview FROM chat_messages c GROUP BY agent, session ORDER BY mx DESC LIMIT 200");
      return send(200, rows);
    }
    if (r === 'chat' && id === 'history') {
      const agent = q.get('agent') || b.agent || 'default';
      if (req.method === 'GET') { const rows = await hist(agent, await resolve(agent, q.get('session')), Math.min(1000, +q.get('limit') || 200)); return send(200, rows); }
      if (req.method === 'POST') {
        const s = await resolve(agent, b.session || 'main'); const list = Array.isArray(b.messages) ? b.messages : [b]; let n = 0;
        for (const m of list) if (['user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content) { await addMsg(agent, s, m.role, m.content); n++; }
        return n ? send(200, { ok: 1, saved: n, session: s }) : send(400, { error: 'role et content requis' });
      }
      if (req.method === 'DELETE') { await run('DELETE FROM chat_messages WHERE agent=? AND session=?', agent, await resolve(agent, q.get('session') || 'main')); return send(200, { ok: 1 }); }
    }
    if (r === 'chat' && req.method === 'POST') {
      const agent = String(b.agent || 'default'), session = String(b.session || 'main');
      const msgs = Array.isArray(b.messages) ? b.messages : []; const lm = msgs[msgs.length - 1];
      if (lm && lm.role === 'user' && lm.content) await addMsg(agent, session, 'user', lm.content);
      const ctx = (await hist(agent, session, LIMIT)).map(({ role, content }) => ({ role, content }));
      const consignes = (await getSetting('bot_consignes')) || '';
      const wh = process.env.CHAT_WEBHOOK_URL;
      if (wh) {
        // Webhook n8n : réponse complète en un bloc (le workflow exécute sa logique puis répond)
        const x = await fetch(wh, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent, session, messages: ctx, message: lm?.content, consignes }), signal: AbortSignal.timeout(180000), ...DISPATCH });
        const t = await x.text(); let j; try { j = JSON.parse(t); } catch { j = { reply: t }; }
        if (!x.ok) { logSys('error', 'chat', 'Le webhook du chatbot a répondu ' + x.status, 'vérifie que le workflow n8n est actif (URL Production)\nurl : ' + wh, 'POST /api/chat', a.dname || a.user || ''); return send(502, { error: 'n8n ' + x.status + ' — vérifie que le workflow est actif (URL Production)' }); }
        const reply = String(j.reply ?? j.output ?? j.text ?? j.message ?? '');
        if (reply) await addMsg(agent, session, 'assistant', reply);
        return send(200, { reply, session });
      }
      const base = (env.LIBRECHAT_URL || '').replace(/\/$/, ''), k = env.LIBRECHAT_API_KEY;
      if (!base || !k) return send(400, { error: 'CHAT_WEBHOOK_URL (ou LIBRECHAT_URL et LIBRECHAT_API_KEY) manquant' });
      // LibreChat : streaming SSE — le texte arrive au fil de la génération (latence perçue minimale)
      const ctx2 = consignes ? [{ role: 'system', content: consignes }, ...ctx] : ctx;
      let x;
      try { x = await fetch(base + '/api/agents/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + k }, body: JSON.stringify({ model: agent, messages: ctx2, stream: true }), signal: AbortSignal.timeout(180000), ...DISPATCH }); }
      catch (e) { logSys('error', 'chat', 'LibreChat injoignable (' + (e.cause?.code || e.message) + ')', 'url : ' + base, 'POST /api/chat', a.dname || a.user || ''); return send(502, { error: 'LibreChat injoignable (' + (e.cause?.code || e.message) + ')' }); }
      if (!x.ok) { const j = await x.json().catch(() => ({})); return send(502, { error: (j.error && (j.error.message || j.error)) || 'LibreChat ' + x.status }); }
      const ct = x.headers.get('content-type') || '';
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const push = o => res.write('data: ' + JSON.stringify(o) + '\n\n');
      let full = '';
      if (ct.includes('text/event-stream')) {
        const reader = x.body.getReader(); const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          const lines = buf.split('\n'); buf = lines.pop();
          for (const line of lines) {
            const t = line.trim(); if (!t.startsWith('data:')) continue;
            const pl = t.slice(5).trim(); if (pl === '[DONE]') continue;
            try { const j = JSON.parse(pl); const d = j.choices?.[0]?.delta?.content ?? j.delta?.content ?? j.delta ?? (typeof j.content === 'string' ? j.content : ''); if (d) { full += d; push({ delta: d }); } } catch {}
          }
        }
      } else {
        const j = await x.json().catch(() => ({}));
        full = String(j.choices?.[0]?.message?.content || j.message?.content || '');
        if (full) push({ delta: full });
      }
      if (full) await addMsg(agent, session, 'assistant', full);
      push({ done: true, reply: full, session });
      return res.end();
    }
    if (r === 'export') return send(200, Object.assign(Object.fromEntries(await Promise.all(Object.keys(F).map(async t => [t, await all(`SELECT * FROM ${t}`)]))), { alerts: await all('SELECT * FROM alerts'), emails: await all('SELECT id,uid,from_name,from_addr,subject,preview,received,size,seen FROM emails'), mail_sent: await all('SELECT id,to_addr,to_name,subject,preview,sent,size FROM mail_sent'), chat: await all('SELECT id,agent,session,role,created FROM chat_messages'), docs: await all('SELECT id,name,mime,size,uploaded_by,created FROM docs'), wa_msgs: await all('SELECT * FROM wa_msgs'), settings: await all("SELECT key,value FROM settings WHERE key != 'mail_pass' AND key != 'smtp_pass' AND key != 'api_key_generated' AND key != 'admin_pass_generated' AND key != 'auth_secret'"), snapshots: await all('SELECT id,tracker_id,created,total FROM tracker_snapshots ORDER BY id DESC LIMIT 500') }));
    send(404, {});
  } catch (e) {
    // v5.24 : clé API masquée dans les logs (l'URL d'une requête ou un message d'erreur peut la contenir)
    console.error(maskKey(p), req.method, maskKey(e.message));
    // v5.17 : toute erreur inattendue atterrit dans le journal (onglet « Journal des erreurs »)
    logSys('error', 'serveur', maskKey(String(e.message || e)).slice(0, 600), maskKey(String(e.stack || '')).slice(0, 3500), maskKey(req.method + ' ' + p), _auth ? String(_auth.dname || _auth.user || '') : '');
    if (!res.headersSent) send(500, { error: String(e.message || e) });
  }
}).listen(PORT, async () => { try { await tplSeed(); await segSeed(); } catch {} setTimeout(() => { runReminders(true).catch(() => {}); }, 45000); setInterval(() => { runReminders().catch(() => {}); }, 3600000);
// v5.26 : WhatsApp automatique — scan des règles toutes les 20 min, worker (file) toutes les 60 s (worker unique)
setTimeout(() => { waScanRules().catch(e2 => console.error('waScanRules : ' + e2.message)); }, 60000); setInterval(() => { waScanRules().catch(e2 => console.error('waScanRules : ' + e2.message)); }, 1200000);
setInterval(() => { waWorker().catch(e2 => console.error('waWorker : ' + e2.message)); }, 60000); console.log('CRM v' + VERSION + ' on ' + PORT + ' | db: ' + DIALECT + (RC ? ' + redis' : '') + (DIALECT === 'postgres' ? ' (POSTGRES_URL)' : ' (volume /data — ajoutez POSTGRES_URL pour la persistance PostgreSQL)') + ' | n8n: ' + (N8N_BASE && N8N_KEY ? N8N_BASE : 'non configuré') + ' | connexion : ' + ADMIN_USER + ' (admin, mot de passe : ADMIN_PASS ou généré au 1er démarrage) + comptes utilisateurs & rôles | sécurité v5.25 : identifiants jamais par défaut, anti-bruteforce 5/15 min, CSP/XFO/HSTS, CSRF, sessions indépendantes du mot de passe', 'MCP : /mcp | email : ' + (MAIL_POLL / 1000) + 's (nouveaux emails seulement) + envoi SMTP avec signature' + (mailEnvSource.pop ? ' | config POP3 : variables MAIL_HOST/MAIL_USER' : '') + (mailEnvSource.smtp ? ' | config SMTP : variables SMTP_HOST/SMTP_USER' : '') + ' | autobackup : chaque ' + BK_INT_H + 'h (' + BK_KEEP + ' conservées, dossier ' + BACKUP_DIR + ')' + ' | documents : ' + DOCS_DIR + ' (max ' + Math.round(DOCS_MAX / 1048576) + ' Mo)' + (WAHA_URL ? ' | WhatsApp : ' + WAHA_URL + ' (session ' + WAHA_SESSION + ')' : ' | WhatsApp : non configuré (WAHA_URL)') + ' | webhook formulaire : ' + (await hookToken()).slice(0, 6) + '… | webhook alertes : ' + (await alertToken()).slice(0, 6) + '…'); });

// v5.17 : erreurs fatales du processus Node — journalisées au lieu d'interrompre brutalement le service
process.on('uncaughtException', e => { console.error('uncaughtException : ' + (e.stack || e)); logSys('error', 'processus', String(e.message || e).slice(0, 600), String(e.stack || '').slice(0, 3500), 'uncaughtException', ''); });
process.on('unhandledRejection', e => { const m = e && e.message ? e.message : String(e); console.error('unhandledRejection : ' + m); logSys('error', 'processus', String(m).slice(0, 600), String((e && e.stack) || '').slice(0, 3500), 'unhandledRejection', ''); });


// Préchauffage du cache n8n : le tableau de bord et la liste des workflows répondent instantanément
if (N8N_BASE && N8N_KEY) {
  const warm = async () => {
    try { await cached('n8n:ov:' + N8N_BASE, TTL, overview); } catch {}
    try { await cached('n8n:wf:' + N8N_BASE, 120, workflowsList); } catch {}
  };
  setTimeout(warm, 1500);
  setInterval(warm, 45000);
}
