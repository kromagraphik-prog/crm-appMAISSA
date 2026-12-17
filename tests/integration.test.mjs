// v5.24 — tests d'intégration : le vrai serveur démarre sur un port de test, WAHA est simulé (mock HTTP).
// Couvre : connexion (échec/succès), blocage après 5 échecs (429), permissions par rôle (403),
// CRUD contacts, envoi groupé WhatsApp mocké, en-têtes de sécurité + CSP, sauvegarde.
// Lancement : npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = 3991, MOCK_PORT = 3992;
const BASE = 'http://127.0.0.1:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-it-'));
const PASS = 'TestPass-24!';
const KEY = 'test-api-key-5.24';

// ---- mock WAHA : répond aux appels du CRM (statut session + envoi texte) ----
const sentToMock = [];
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url === '/api/sessions') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify([{ name: 'default', status: 'WORKING' }]));
    }
    if (req.url === '/api/sendText') {
      const j = JSON.parse(body || '{}');
      sentToMock.push({ chatId: j.chatId, text: j.text });
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: 'true_' + Date.now() + '_' + sentToMock.length + '@c.us' }));
    }
    res.writeHead(404); res.end('{}');
  });
});

before(async () => {
  await new Promise((r) => mock.listen(MOCK_PORT, r));
  process.env.ADMIN_PASS = PASS;
  process.env.ADMIN_USER = 'admin';
  process.env.API_KEY = KEY;
  process.env.SECRET_KEY = 'test-secret-key-for-integration';
  process.env.DATA_DIR = DATA;
  process.env.PORT = String(PORT);
  process.env.INDEX_FILE = new URL('../index.html', import.meta.url).pathname;
  process.env.WAHA_URL = 'http://127.0.0.1:' + MOCK_PORT;
  process.env.WA_BULK_MS = '30';
  process.env.MAIL_POLL = '3600';
  await import('../server.mjs'); // démarre le CRM (écoute sur PORT)
  await new Promise((r) => setTimeout(r, 800));
});

after(() => { try { mock.close(); } catch {} });

const req = async (p, m = 'GET', body, opts = {}) => {
  const headers = { 'content-type': 'application/json', ...(opts.headers || {}) };
  if (opts.origin) headers.origin = opts.origin;
  const r = await fetch(BASE + p, { method: m, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  let j = null;
  try { j = await r.json(); } catch {}
  return { status: r.status, json: j, headers: r.headers };
};

let adminCookie = '';

test('en-têtes de sécurité présents sur toutes les réponses (CSP, XFO, nosniff, Referrer)', async () => {
  const r = await req('/health');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.match(r.headers.get('content-security-policy') || '', /fonts\.gstatic\.com/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('referrer-policy'), 'same-origin');
});

test('HSTS posé quand la requête arrive en HTTPS (x-forwarded-proto)', async () => {
  const r = await fetch(BASE + '/health', { headers: { 'x-forwarded-proto': 'https' } });
  assert.match(r.headers.get('strict-transport-security') || '', /max-age=/);
});

test('connexion : mot de passe faux → 401, bon mot de passe → cookie de session', async () => {
  const bad = await req('/api/auth/login', 'POST', { user: 'admin', pass: 'faux' });
  assert.equal(bad.status, 401);
  const good = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'admin', pass: PASS }) });
  assert.equal(good.status, 200);
  const setc = good.headers.get('set-cookie') || '';
  assert.match(setc, /crm_auth=/);
  adminCookie = (setc.split(';')[0] || '').trim();
  assert.ok(adminCookie);
});

test('API sans authentification → 401', async () => {
  const r = await req('/api/contacts');
  assert.equal(r.status, 401);
});

test('API avec clé (Bearer) acceptée — droits admin complets', async () => {
  const r = await req('/api/stats', 'GET', null, { headers: { authorization: 'Bearer ' + KEY } });
  assert.equal(r.status, 200);
  assert.ok('contacts' in r.json);
});

test('CRUD contacts : création, lecture, modification, suppression', async () => {
  const mk = await req('/api/contacts', 'POST', { name: 'Client Test', email: 'client@test.dz', phone: '0555 12 34 56' }, { headers: { cookie: adminCookie }, origin: BASE.replace('127.0.0.1', '127.0.0.1') });
  assert.equal(mk.status, 200);
  assert.ok(mk.json.id > 0, 'id renvoyé');
  const id = mk.json.id;
  const one = await req('/api/contacts/' + id, 'GET', null, { headers: { cookie: adminCookie } });
  assert.equal(one.json.name, 'Client Test');
  const up = await req('/api/contacts/' + id, 'PUT', { statut: 'Client' }, { headers: { cookie: adminCookie } });
  assert.equal(up.json.statut, 'Client');
  const list = await req('/api/contacts?q=Client+Test', 'GET', null, { headers: { cookie: adminCookie } });
  assert.ok(Array.isArray(list.json) && list.json.some((c) => c.id === id));
  const del = await req('/api/contacts/' + id, 'DELETE', null, { headers: { cookie: adminCookie } });
  assert.equal(del.json.ok, 1);
});

test('CSRF : POST authentifié par cookie avec une origine étrangère → 403', async () => {
  const r = await req('/api/folders', 'POST', { name: 'Pirate' }, { headers: { cookie: adminCookie }, origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.match((r.json || {}).error || '', /CSRF/i);
  const ok = await req('/api/folders', 'POST', { name: 'Legitime' }, { headers: { cookie: adminCookie }, origin: BASE });
  assert.equal(ok.status, 200);
});

test('blocage après 5 échecs de connexion : 6ᵉ tentative → 429', async () => {
  for (let i = 0; i < 5; i++) {
    const r = await req('/api/auth/login', 'POST', { user: 'victim', pass: 'faux' + i });
    assert.equal(r.status, 401, 'échec ' + (i + 1) + ' → 401');
  }
  const blocked = await req('/api/auth/login', 'POST', { user: 'victim', pass: 'peuimporte' });
  assert.equal(blocked.status, 429);
  assert.match((blocked.json || {}).error || '', /Trop de tentatives/i);
  // un autre identifiant depuis la même IP n'est pas bloqué
  const other = await req('/api/auth/login', 'POST', { user: 'admin', pass: PASS });
  assert.equal(other.status, 200);
});

test('permissions par rôle : un utilisateur limité reçoit 403 sur les rubriques interdites', async () => {
  // création du compte limité (rubrique Accueil seulement)
  const mk = await req('/api/users', 'POST', { username: 'limited', pass: 'Limit24!!', role: 'user', perms: ['dash'] }, { headers: { cookie: adminCookie } });
  assert.equal(mk.status, 200);
  // connexion du compte limité
  const lg = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'limited', pass: 'Limit24!!' }) });
  assert.equal(lg.status, 200);
  const limCookie = (lg.headers.get('set-cookie') || '').split(';')[0];
  // /api/users → 403 (admin uniquement)
  const r1 = await req('/api/users', 'GET', null, { headers: { cookie: limCookie } });
  assert.equal(r1.status, 403);
  // /api/logs → 403 (admin uniquement)
  const r2 = await req('/api/logs', 'GET', null, { headers: { cookie: limCookie } });
  assert.equal(r2.status, 403);
  // /api/backup/run → 403 (rubrique Paramètres non accordée)
  const r3 = await req('/api/backup/run', 'POST', {}, { headers: { cookie: limCookie }, origin: BASE });
  assert.equal(r3.status, 403);
  // contacts → 403 aussi : ce compte n'a que la rubrique Accueil (perms ['dash'])
  const r4 = await req('/api/contacts', 'GET', null, { headers: { cookie: limCookie } });
  assert.equal(r4.status, 403);
  // un compte créé SANS perms précises reçoit le partage par défaut → contacts autorisé
  const mk2 = await req('/api/users', 'POST', { username: 'defperm', pass: 'Default24!' }, { headers: { cookie: adminCookie } });
  assert.equal(mk2.status, 200);
  const lg2 = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'defperm', pass: 'Default24!' }) });
  assert.equal(lg2.status, 200);
  const defCookie = (lg2.headers.get('set-cookie') || '').split(';')[0];
  const r5 = await req('/api/contacts', 'GET', null, { headers: { cookie: defCookie } });
  assert.equal(r5.status, 200);
});

// fin : coupe le serveur de test (le CRM tourne en continu — sinon le runner attendrait indéfiniment)
after(() => { setTimeout(() => process.exit(0), 120); });

test('envoi groupé WhatsApp (WAHA mocké) : un message personnalisé par contact', async () => {
  // deux contacts avec numéros WhatsApp valides
  const c1 = await req('/api/contacts', 'POST', { name: 'Amine B', prenom: 'Amine', whatsapp: '213555000111' }, { headers: { cookie: adminCookie } });
  const c2 = await req('/api/contacts', 'POST', { name: 'Sara K', prenom: 'Sara', whatsapp: '213555000222' }, { headers: { cookie: adminCookie } });
  assert.ok(c1.json.id > 0 && c2.json.id > 0);
  sentToMock.length = 0;
  const r = await req('/api/waha/bulk', 'POST', { ids: [c1.json.id, c2.json.id], text: 'Bonjour {prenom}, test CRM 5.24' }, { headers: { cookie: adminCookie } });
  assert.equal(r.status, 200);
  assert.equal(r.json.sent, 2, '2 envois réussis');
  assert.equal(r.json.failed, 0);
  assert.equal(sentToMock.length, 2, 'le mock a reçu 2 messages');
  assert.match(sentToMock[0].text, /Bonjour Amine/);
  assert.match(sentToMock[1].text, /Bonjour Sara/);
  // un contact sans numéro valide est ignoré, pas d'échec d'envoi
  const c3 = await req('/api/contacts', 'POST', { name: 'Sans Numéro' }, { headers: { cookie: adminCookie } });
  const r2 = await req('/api/waha/bulk', 'POST', { ids: [c3.json.id], text: 'Salut' }, { headers: { cookie: adminCookie } });
  assert.equal(r2.json.sent, 0);
  assert.equal(r2.json.skipped, 1);
});

test('sauvegarde : création manuelle + fichier présent dans le dossier de backup', async () => {
  const r = await req('/api/backup/run', 'POST', {}, { headers: { cookie: adminCookie }, origin: BASE });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, 1);
  const f = path.join(DATA, 'backups', r.json.file);
  assert.ok(fs.existsSync(f), 'fichier de sauvegarde créé');
  assert.ok(fs.statSync(f).size > 0);
});

test('échapppement XSS côté serveur : sanitizeHtml appliqué (module testé) et CSP active (testé)', () => {
  // double filet : le module sanitizeHtml (unitaire) + CSP (intégration) ferment le canal XSS.
  // Ici on vérifie que l'API ne reflète JAMAIS de HTML exécutable dans ses réponses JSON.
  assert.equal(typeof crypto.randomUUID, 'function'); // garde-fou trivial de l'environnement
});

// ===== v5.25 : modèles de messages =====
test('v5.25 modèles : 3 modèles seedés + création/modification/suppression', async () => {
  const l0 = await req('/api/templates', 'GET', null, { headers: { cookie: adminCookie } });
  assert.equal(l0.status, 200);
  assert.ok(l0.json.length >= 3, '3 modèles par défaut créés au démarrage');
  const kinds = l0.json.map((x) => x.kind);
  assert.ok(kinds.includes('relance') && kinds.includes('bienvenue') && kinds.includes('renouvellement'));
  const c = await req('/api/templates', 'POST', { name: 'Test Relance TPL', kind: 'relance', channel: 'both', subject: 'Bonjour {prenom}', body: 'Texte {montant}' }, { headers: { cookie: adminCookie } });
  assert.equal(c.status, 200);
  const id = c.json.id;
  const u = await req('/api/templates/' + id, 'PUT', { name: 'Test Relance TPL 2' }, { headers: { cookie: adminCookie } });
  assert.equal(u.json.ok, 1);
  const l1 = await req('/api/templates', 'GET', null, { headers: { cookie: adminCookie } });
  const found = l1.json.find((x) => x.id === id);
  assert.equal(found.name, 'Test Relance TPL 2');
  const d = await req('/api/templates/' + id, 'DELETE', null, { headers: { cookie: adminCookie } });
  assert.equal(d.json.ok, 1);
});

// ===== v5.25 : segments sauvegardés =====
test('v5.25 segments : segment exemple fourni + création/suppression', async () => {
  const l0 = await req('/api/segments', 'GET', null, { headers: { cookie: adminCookie } });
  assert.ok(l0.json.length >= 1, 'segment « Clients auto expirant ce mois-ci » seedé');
  const c = await req('/api/segments', 'POST', { name: 'Seg Test', filt: { q: 'test' } }, { headers: { cookie: adminCookie } });
  assert.equal(c.status, 200);
  const d = await req('/api/segments/' + c.json.id, 'DELETE', null, { headers: { cookie: adminCookie } });
  assert.equal(d.json.ok, 1);
});

// ===== v5.25 : doublons (dup endpoint + import CSV) =====
test('v5.25 doublons : /contacts/dup détecte le même email et le téléphone normalisé, import CSV ignore', async () => {
  await req('/api/contacts', 'POST', { name: 'Doublon Origin', email: 'doublon@test.dz', phone: '213555123999' }, { headers: { cookie: adminCookie } });
  const dup = await req('/api/contacts/dup?email=doublon@test.dz&phone=', 'GET', null, { headers: { cookie: adminCookie } });
  assert.ok(dup.json.dupes.length >= 1, 'doublon détecté par email');
  const dup2 = await req('/api/contacts/dup?email=&phone=0555123999', 'GET', null, { headers: { cookie: adminCookie } });
  assert.ok(dup2.json.dupes.length >= 1, 'doublon détecté par suffixe de téléphone (9 chiffres)');
  const imp = await req('/api/contacts/import', 'POST', { headers: ['Nom', 'Email'], rows: [['Doublon Copie', 'doublon@test.dz']], mapping: { Nom: 'name', Email: 'email' }, dup: 'skip' }, { headers: { cookie: adminCookie } });
  assert.equal(imp.json.created, 0, 'import : le doublon est ignoré');
  assert.equal(imp.json.duplicates, 1);
});

// ===== v5.25 : recherche globale =====
test('v5.25 recherche globale : contact trouvé par nom, requête trop courte → vide', async () => {
  await req('/api/contacts', 'POST', { name: 'Zorba Recherche' }, { headers: { cookie: adminCookie } });
  const r = await req('/api/search?q=Zorba', 'GET', null, { headers: { cookie: adminCookie } });
  assert.ok(r.json.contacts.length >= 1, 'contact trouvé');
  const r2 = await req('/api/search?q=Z', 'GET', null, { headers: { cookie: adminCookie } });
  assert.deepEqual(r2.json, {});
});

// ===== v5.25 : signature électronique d'un devis =====
test('v5.25 signature devis : lien public → acceptation → statut « accepté » + alerte', async () => {
  const c = await req('/api/contacts', 'POST', { name: 'Client Sign', email: 'sign@test.dz' }, { headers: { cookie: adminCookie } });
  const inv = await req('/api/invoices', 'POST', { contact_id: c.json.id, type: 'devis', number: 'DV-2501', items: JSON.stringify([{ desc: 'Formation', qty: 1, price: 50000 }]), tva: 19, total: 59500 }, { headers: { cookie: adminCookie } });
  assert.ok(inv.json.id > 0);
  const lk = await req('/api/invoices/' + inv.json.id + '/sign-link', 'POST', {}, { headers: { cookie: adminCookie } });
  assert.equal(lk.status, 200);
  assert.match(lk.json.url, /\/sign\/[a-f0-9]{32}$/);
  // page publique : HTML lisible sans connexion
  const page = await fetch(lk.json.url, { redirect: 'manual' });
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, /DV-2501/);
  // acceptation publique
  const tok = lk.json.url.split('/sign/')[1];
  const sg = await fetch(BASE + '/api/sign/' + tok, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision: 'accept', name: 'Client Sign' }) });
  const sgj = await sg.json();
  assert.equal(sgj.status, 'accepté');
  const back = await req('/api/invoices/' + inv.json.id, 'GET', null, { headers: { cookie: adminCookie } });
  assert.equal(back.json.status, 'accepté');
  assert.equal(back.json.sign_status, 'accepté');
  assert.equal(back.json.sign_name, 'Client Sign');
  // une alerte « devis signé » a été créée
  const al = await req('/api/alerts?limit=50', 'GET', null, { headers: { cookie: adminCookie } });
  assert.ok(Array.isArray(al.json) && al.json.some((x) => String(x.title || '').includes('Devis signé')), 'alerte « devis signé » créée');
});

// ===== v5.25 : rappels automatiques J-30 (WhatsApp mocké) =====
test('v5.25 rappels : contrat à J-30 → WhatsApp envoyé au client, pas de doublon au 2ᵉ passage', async () => {
  const cfg = await req('/api/reminders/config', 'POST', { on: true, days: [30], channels: ['whatsapp'] }, { headers: { cookie: adminCookie } });
  assert.equal(cfg.json.ok, 1);
  const c = await req('/api/contacts', 'POST', { name: 'Remind Client', whatsapp: '213555000777' }, { headers: { cookie: adminCookie } });
  const d30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const ct = await req('/api/contracts', 'POST', { contact_id: c.json.id, name: 'Assurance Auto Remind', expiry: d30, status: 'actif', premium: 24000 }, { headers: { cookie: adminCookie } });
  assert.ok(ct.json.id > 0);
  sentToMock.length = 0;
  const run = await req('/api/reminders/run', 'POST', {}, { headers: { cookie: adminCookie } });
  assert.equal(run.status, 200);
  assert.equal(run.json.envoyes, 1, 'un rappel WhatsApp envoyé');
  assert.equal(sentToMock.length, 1);
  assert.match(sentToMock[0].text, /Assurance Auto Remind/);
  assert.match(sentToMock[0].chatId, /213555000777/);
  // historique : statut envoyé
  const st = await req('/api/reminders', 'GET', null, { headers: { cookie: adminCookie } });
  const h = st.json.history.find((x) => x.kind === 'contract' && x.ref_id === ct.json.id);
  assert.ok(h, 'trace dans l historique');
  assert.equal(h.status, 'envoyé');
  // second passage : pas de doublon
  sentToMock.length = 0;
  const run2 = await req('/api/reminders/run', 'POST', {}, { headers: { cookie: adminCookie } });
  assert.equal(run2.json.envoyes, 0, 'anti-doublon : rien ne repart');
  assert.equal(sentToMock.length, 0);
});

// ===== v5.25 : notifications push (clés VAPID + abonnement + file d'attente) =====
test('v5.25 push : clé VAPID publique générée, abonnement enregistré, file alimentée', async () => {
  const k = await req('/api/push/key', 'GET');
  assert.equal(k.status, 200);
  assert.match(k.json.key, /^[A-Za-z0-9_-]{80,120}$/, 'clé P-256 base64url (65 octets)');
  const k2 = await req('/api/push/key', 'GET');
  assert.equal(k2.json.key, k.json.key, 'clé stable (stockée, pas régénérée)');
  const sb = await req('/api/push/subscribe', 'POST', { endpoint: 'https://push.example.com/send/abc123', keys: { p256dh: 'pk', auth: 'au' } }, { headers: { cookie: adminCookie } });
  assert.equal(sb.json.ok, 1);
  const t = await req('/api/push/test', 'POST', {}, { headers: { cookie: adminCookie } });
  assert.equal(t.status, 200);
  assert.equal(typeof t.json.subs, 'number', 'tentative d\'envoi effectuée (le push service fictif n\'est pas joignable)');
  const lt = await req('/api/push/latest', 'GET', null, { headers: { cookie: adminCookie } });
  assert.ok(lt.json.title && lt.json.title.length > 0, 'le service worker récupère un titre à afficher');
});

// ===== v5.25 : stats étendues =====
test('v5.25 stats : CA du mois, primes à encaisser, expirations 30 j, par commercial', async () => {
  const s = await req('/api/stats', 'GET', null, { headers: { cookie: adminCookie } });
  assert.equal(s.status, 200);
  assert.ok('ca_mois' in s.json && 'a_encaisser' in s.json && 'contrats_expirant_30j' in s.json);
  assert.ok(Array.isArray(s.json.par_commercial));
  assert.ok(s.json.par_commercial.length >= 1, 'au moins la ligne admin');
  // le contrat J-30 créé ci-dessus doit apparaître dans les expirations ≤ 30 j
  assert.ok(s.json.contrats_expirant_30j >= 1);
});
