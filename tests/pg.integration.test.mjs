// v5.26.1 — tests d'intégration PostgreSQL RÉEL.
// Le bug « syntax error at or near "user" » (mot réservé PostgreSQL) ne se voit QUE sur un vrai
// PostgreSQL : les tests SQLite seuls ne le détectent pas. Ce fichier démarre le serveur contre :
//   1) crmtest — base VIDE : toutes les tables doivent se créer, l'API doit fonctionner de bout en bout ;
//   2) crmold  — base « v5.23 » déjà remplie (colonne « user » d'époque, sans les tables/colonnes récentes)
//      → migration sûre : renommage user→uname sans perte de données, ALTER des colonnes récentes
//        (contacts.optout_wa, docs.folder_id, invoices.sign_status, alerts.dedupe…), création des
//        tables récentes (appointments, wa_rules, wa_queue, doc_folders, templates, segments, reminders).
// Moteur, par ordre de préférence :
//   1) POSTGRES_TEST_URL (PostgreSQL externe, ex. docker run -p 5432:5432 -e POSTGRES_PASSWORD=… postgres:16)
//   2) docker présent → conteneur éphémère postgres:16
//   3) paquet embedded-postgres (devDependency — binaires PostgreSQL réels)
// Sans moteur disponible, les tests sont SAUTÉS proprement (npm test reste vert partout).
// Lancement : npm test
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';

const ROOT = new URL('..', import.meta.url).pathname;
const PGPORT = 45432;
const SRVPORT = 4591;
const PGU = 'crm', PGP = 'crmpass';

const kids = [];
let engine = null; // { kind, base } — base = chaîne de connexion sans nom de base (mode env)
let pgUrl = '', oldUrl = '';
let ep = null, dockerName = '';
let engineLog = '';

const jf = async r => { try { return await r.json(); } catch { return {}; } };
const swapDb = (url, db) => { try { const u = new URL(url); u.pathname = '/' + db; return u.toString(); } catch { return url; } };
const q = async (sql, params = [], db = 'postgres') => {
  const { Client } = await import('pg');
  const cs = engine && engine.kind === 'env' ? swapDb(engine.base, db) : `postgresql://${PGU}:${PGP}@127.0.0.1:${PGPORT}/${db}`;
  const c = new Client({ connectionString: cs });
  await c.connect();
  try { return await c.query(sql, params); } finally { await c.end().catch(() => {}); }
};
const waitReady = async (db = 'postgres') => {
  for (let i = 0; i < 60; i++) {
    try { await q('SELECT 1', [], db); return true; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
};

// ---------- démarrage du moteur (au chargement du module) ----------
try {
  if (process.env.POSTGRES_TEST_URL) {
    engine = { kind: 'env', base: process.env.POSTGRES_TEST_URL };
    if (!(await waitReady())) throw new Error('POSTGRES_TEST_URL injoignable');
  } else {
    let hasDocker = false;
    try { execSync('docker info', { stdio: 'ignore' }); hasDocker = true; } catch {}
    if (hasDocker) {
      dockerName = 'crm-pg-test-' + Date.now();
      try {
        execSync(`docker run -d --rm --name ${dockerName} -e POSTGRES_USER=${PGU} -e POSTGRES_PASSWORD=${PGP} -p ${PGPORT}:5432 postgres:16`, { stdio: 'ignore' });
        engine = { kind: 'docker', base: '' };
        if (!(await waitReady())) throw new Error('postgres:16 non prêt en 30 s');
      } catch (e0) {
        engineLog += 'docker : ' + e0.message + ' ; ';
        try { execSync(`docker rm -f ${dockerName}`, { stdio: 'ignore' }); } catch {}
        engine = null;
      }
    }
    if (!engine) {
      const EmbeddedPostgres = (await import('embedded-postgres')).default;
      const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-pgdata-'));
      ep = new EmbeddedPostgres({ databaseDir: dataDir, database: 'postgres', user: PGU, password: PGP, port: PGPORT, persistent: false });
      await ep.initialise();
      await ep.start();
      engine = { kind: 'embedded', base: '' };
    }
    for (const d0 of ['crmtest', 'crmold']) { try { await q('CREATE DATABASE ' + d0); } catch {} }
    // attendre que les deux bases acceptent réellement les connexions : le serveur démarre
    // en mode dégradé si PostgreSQL ne répond pas encore (10 tentatives puis health quand même)
    if (!(await waitReady('crmtest')) || !(await waitReady('crmold'))) throw new Error('bases de test non prêtes');
    pgUrl = `postgresql://${PGU}:${PGP}@127.0.0.1:${PGPORT}/crmtest`;
    oldUrl = `postgresql://${PGU}:${PGP}@127.0.0.1:${PGPORT}/crmold`;
  }
} catch (e1) {
  engineLog += String(e1.message || e1);
  engine = null;
}
if (engine && engine.kind === 'env') {
  pgUrl = process.env.POSTGRES_TEST_URL;
  oldUrl = swapDb(pgUrl, 'crmold526');
  try { await q('CREATE DATABASE crmold526'); } catch {}
}

after(async () => {
  for (const k of kids) { try { k.kill('SIGKILL'); } catch {} }
  if (ep) { try { await ep.stop(); } catch {} }
  if (dockerName) { try { execSync('docker rm -f ' + dockerName, { stdio: 'ignore' }); } catch {} }
});

const bootServer = async (dbUrl0, port) => {
  const D0 = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-pgsrv-'));
  const out = fs.openSync(D0 + '/out.log', 'a'), err = fs.openSync(D0 + '/err.log', 'a');
  const ch = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, DATA_DIR: D0, PORT: String(port), ADMIN_PASS: 'PgPass526', API_KEY: 'pg-key-526', POSTGRES_URL: dbUrl0, INDEX_FILE: path.join(ROOT, 'index.html') },
    stdio: ['ignore', out, err],
  });
  kids.push(ch);
  const B0 = 'http://127.0.0.1:' + port;
  let up = 0;
  for (let i = 0; i < 90 && !up; i++) {
    try { const h = await fetch(B0 + '/health'); if (h.ok) { const j = await jf(h); if (j.ok && j.db === 'postgres') up = 1; } } catch {}
    if (!up) await new Promise(r => setTimeout(r, 500));
  }
  const tail = () => { try { return fs.readFileSync(D0 + '/err.log', 'utf8').slice(-600) || fs.readFileSync(D0 + '/out.log', 'utf8').slice(-300); } catch { return ''; } };
  return { ch, B0, up, tail };
};

const SKIP = () => 'PostgreSQL indisponible — fournissez POSTGRES_TEST_URL, ou installez docker, ou npm i -D embedded-postgres';

// ---------- schéma « v5.23 » : les tables de l'époque, avec la colonne « user » et sans les ajouts v5.24+ ----------
const OLD_DDL = `
CREATE TABLE IF NOT EXISTS users(id SERIAL PRIMARY KEY, username TEXT UNIQUE, pass TEXT, role TEXT DEFAULT 'user', perms TEXT DEFAULT '[]', active INTEGER DEFAULT 1, created TIMESTAMPTZ DEFAULT now(), last_login TEXT, dname TEXT);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS folders(id SERIAL PRIMARY KEY, name TEXT, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS contacts(id SERIAL PRIMARY KEY, name TEXT, prenom TEXT, email TEXT, phone TEXT, whatsapp TEXT, profile TEXT, vous_etes TEXT, company TEXT, formation TEXT, statut TEXT DEFAULT 'Nouveau', commentaire TEXT, date_inscription TEXT, envois INTEGER DEFAULT 0, folder_id INTEGER, source TEXT, tags TEXT, notes TEXT, created TIMESTAMPTZ DEFAULT now(), owner TEXT);
CREATE TABLE IF NOT EXISTS activities(id SERIAL PRIMARY KEY, contact_id INTEGER, type TEXT, text TEXT, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS alerts(id SERIAL PRIMARY KEY, contact_id INTEGER, source TEXT DEFAULT 'system', type TEXT, severity TEXT DEFAULT 'info', title TEXT, message TEXT, meta TEXT DEFAULT '{}', status TEXT DEFAULT 'unread', created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS tasks(id SERIAL PRIMARY KEY, contact_id INTEGER, title TEXT, due TEXT, done INTEGER DEFAULT 0, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS contracts(id SERIAL PRIMARY KEY, contact_id INTEGER, name TEXT, type TEXT, insurer TEXT, reference TEXT, premium DOUBLE PRECISION DEFAULT 0, start TEXT, expiry TEXT, status TEXT DEFAULT 'actif', notes TEXT, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS payments(id SERIAL PRIMARY KEY, contact_id INTEGER, contract_id INTEGER, label TEXT, amount DOUBLE PRECISION DEFAULT 0, due TEXT, paid_at TEXT, status TEXT DEFAULT 'en attente', method TEXT, notes TEXT, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS invoices(id SERIAL PRIMARY KEY, contact_id INTEGER, type TEXT DEFAULT 'devis', number TEXT, items TEXT, tva DOUBLE PRECISION DEFAULT 19, total DOUBLE PRECISION DEFAULT 0, status TEXT DEFAULT 'brouillon', created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS docs(id SERIAL PRIMARY KEY, name TEXT, mime TEXT, size INTEGER DEFAULT 0, uploaded_by TEXT, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS audit_log(id SERIAL PRIMARY KEY, contact_id INTEGER, entity TEXT, entity_id INTEGER, action TEXT, detail TEXT, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS sys_log(id SERIAL PRIMARY KEY, ts TIMESTAMPTZ DEFAULT now(), level TEXT, source TEXT, msg TEXT, detail TEXT, path TEXT, who TEXT);
CREATE TABLE IF NOT EXISTS wa_msgs(id SERIAL PRIMARY KEY, chat TEXT, dir TEXT DEFAULT 'in', body TEXT, who TEXT, status TEXT DEFAULT 'ok', err TEXT, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS push_subs(id SERIAL PRIMARY KEY, endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT, "user" TEXT, created TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS push_queue(id SERIAL PRIMARY KEY, "user" TEXT, title TEXT, body TEXT, created TIMESTAMPTZ DEFAULT now())`;
const OLD_ROWS = `
INSERT INTO contacts(name, prenom, email, phone, statut) VALUES ('Client v523 A', 'Ali', 'olda@ex.dz', '213555000001', 'Client'), ('Client v523 B', 'Nadia', 'oldb@ex.dz', '213555000002', 'Contacté')
INSERT INTO alerts(contact_id, type, title, message) VALUES (1, 'rappel', 'Alerte v523', 'Ancienne alerte')
INSERT INTO tasks(contact_id, title, due) VALUES (1, 'Tâche v523', '2027-06-30')
INSERT INTO contracts(contact_id, name, expiry, status) VALUES (1, 'Contrat v523', '2027-06-30', 'actif')
INSERT INTO payments(contact_id, label, amount, due, status) VALUES (1, 'Prime v523', 12000, '2027-06-30', 'en attente')
INSERT INTO invoices(contact_id, number, total, status) VALUES (1, 'F-523-001', 9000, 'envoyé')
INSERT INTO docs(name, mime, size, uploaded_by) VALUES ('Police v523.pdf', 'application/pdf', 12345, 'olduser')
INSERT INTO push_subs(endpoint, p256dh, auth, "user", created) VALUES ('https://push.ex/sub/v523', 'BQoldkey', 'authold', 'olduser', now())
INSERT INTO push_queue("user", title, body, created) VALUES ('olduser', 'Ancienne notification', 'Corps v523', now())
INSERT INTO settings(key, value) VALUES ('company', 'Assurance v523')`;

test('PostgreSQL réel — base vide : toutes les tables se créent, API fonctionnelle, plus aucune colonne « user »', async t => {
  if (!engine || !pgUrl) return t.skip(SKIP());
  const srv = await bootServer(pgUrl, SRVPORT);
  try {
    assert.ok(srv.up, 'serveur démarré sur PostgreSQL vide — log : ' + srv.tail());
    const h = await jf(await fetch(srv.B0 + '/health'));
    assert.equal(h.db, 'postgres', 'health signale le dialecte postgres');
    const names = (await q("SELECT table_name FROM information_schema.tables WHERE table_schema='public'", [], 'crmtest')).rows.map(r => r.table_name);
    for (const t0 of ['users', 'settings', 'folders', 'contacts', 'activities', 'alerts', 'tasks', 'contracts', 'payments', 'invoices', 'docs', 'doc_folders', 'appointments', 'wa_rules', 'wa_queue', 'wa_msgs', 'push_subs', 'push_queue', 'templates', 'segments', 'reminders', 'sys_log', 'audit_log'])
      assert.ok(names.includes(t0), 'table « ' + t0 + ' » créée — tables vues : ' + names.join(','));
    const bad = await q("SELECT table_name FROM information_schema.columns WHERE column_name='user'", [], 'crmtest');
    assert.equal(bad.rows.length, 0, 'aucune colonne « user » (mot réservé PostgreSQL) dans le schéma');
    const H0 = { 'content-type': 'application/json', authorization: 'Bearer pg-key-526', origin: srv.B0 };
    const c0 = await jf(await fetch(srv.B0 + '/api/contacts', { method: 'POST', headers: H0, body: JSON.stringify({ name: 'Client PG', email: 'pg@test.dz', whatsapp: '213555777001' }) }));
    assert.ok(c0.id > 0, 'contact créé sur PostgreSQL');
    const ap0 = await jf(await fetch(srv.B0 + '/api/appointments', { method: 'POST', headers: H0, body: JSON.stringify({ start: '2027-01-20 10:00', contact_id: c0.id, title: 'RDV PG' }) }));
    assert.ok(ap0.id > 0, 'RDV créé sur PostgreSQL');
    const sub = await jf(await fetch(srv.B0 + '/api/push/subscribe', { method: 'POST', headers: H0, body: JSON.stringify({ endpoint: 'https://push.ex/sub/pg', keys: { p256dh: 'BQpg', auth: 'authpg' } }) }));
    assert.equal(sub.ok, 1, 'abonnement push accepté (INSERT avec uname)');
    const subs = await q('SELECT uname, endpoint FROM push_subs', [], 'crmtest');
    assert.equal(subs.rows.length, 1, 'abonnement stocké');
    assert.equal(subs.rows[0].endpoint, 'https://push.ex/sub/pg');
    assert.ok('uname' in subs.rows[0], 'colonne uname renseignée');
    const pl = await fetch(srv.B0 + '/api/push/latest');
    assert.equal(pl.status, 200, 'push/latest répond (SELECT WHERE uname)');
    const rules = await jf(await fetch(srv.B0 + '/api/wa/rules', { headers: H0 }));
    assert.ok(Array.isArray(rules.rules), 'règles WhatsApp automatiques listées sur PostgreSQL');
  } finally { srv.ch.kill('SIGKILL'); }
});

test('PostgreSQL réel — base v5.23 remplie : user→uname sans perte, colonnes et tables récentes ajoutées', async t => {
  if (!engine || !oldUrl) return t.skip(SKIP());
  for (const st of OLD_DDL.split(';')) { if (st.trim()) await q(st, [], 'crmold'); }
  for (const st of OLD_ROWS.split('\n')) { if (st.trim()) await q(st, [], 'crmold'); }
  const srv = await bootServer(oldUrl, SRVPORT + 1);
  try {
    assert.ok(srv.up, 'serveur démarré sur la base v5.23 — log : ' + srv.tail());
    // 1. renommage de la colonne réservée, sans perte de données
    const cols = (await q("SELECT column_name FROM information_schema.columns WHERE table_name='push_subs'", [], 'crmold')).rows.map(r => r.column_name);
    assert.ok(cols.includes('uname'), 'push_subs.uname présent');
    assert.ok(!cols.includes('user'), 'push_subs « user » (réservé) disparu');
    const colsQ = (await q("SELECT column_name FROM information_schema.columns WHERE table_name='push_queue'", [], 'crmold')).rows.map(r => r.column_name);
    assert.ok(colsQ.includes('uname') && !colsQ.includes('user'), 'push_queue : user renommée uname');
    const oldSub = await q('SELECT uname, endpoint, p256dh, auth FROM push_subs', [], 'crmold');
    assert.equal(oldSub.rows.length, 1, 'abonnement v5.23 conservé');
    assert.equal(oldSub.rows[0].uname, 'olduser', 'uname = ancienne valeur de user');
    assert.equal(oldSub.rows[0].endpoint, 'https://push.ex/sub/v523', 'endpoint conservé');
    const oldQ = await q('SELECT uname, title, body FROM push_queue', [], 'crmold');
    assert.equal(oldQ.rows.length, 1, 'file de notifications conservée');
    assert.equal(oldQ.rows[0].title, 'Ancienne notification');
    assert.equal(oldQ.rows[0].uname, 'olduser');
    // 2. colonnes récentes ajoutées par les migrations
    const colsOf = async t0 => (await q('SELECT column_name FROM information_schema.columns WHERE table_name=$1', [t0], 'crmold')).rows.map(r => r.column_name);
    const cc = await colsOf('contacts');
    assert.ok(cc.includes('optout_wa'), 'contacts.optout_wa ajoutée');
    assert.ok(cc.includes('custom_data'), 'contacts.custom_data ajoutée');
    const dc = await colsOf('docs');
    assert.ok(dc.includes('contact_id') && dc.includes('folder_id'), 'docs.contact_id + docs.folder_id ajoutées');
    const ic = await colsOf('invoices');
    assert.ok(ic.includes('sign_status'), 'invoices.sign_status ajoutée');
    const ac = await colsOf('alerts');
    assert.ok(ac.includes('dedupe'), 'alerts.dedupe ajoutée');
    // 3. tables récentes créées
    const names = (await q("SELECT table_name FROM information_schema.tables WHERE table_schema='public'", [], 'crmold')).rows.map(r => r.table_name);
    for (const t0 of ['appointments', 'wa_rules', 'wa_queue', 'doc_folders', 'templates', 'segments', 'reminders'])
      assert.ok(names.includes(t0), 'table « ' + t0 + ' » créée sur la base migrée');
    // 4. anciennes données lisibles via l'API + nouvelles écritures OK
    const H0 = { 'content-type': 'application/json', authorization: 'Bearer pg-key-526', origin: srv.B0 };
    const cts = await jf(await fetch(srv.B0 + '/api/contacts', { headers: H0 }));
    assert.equal(cts.length, 2, 'les 2 contacts v5.23 sont conservés');
    const contracts = await jf(await fetch(srv.B0 + '/api/contracts', { headers: H0 }));
    assert.ok(contracts.some(x => x.name === 'Contrat v523'), 'contrat v5.23 visible via l\'API');
    const c0 = await jf(await fetch(srv.B0 + '/api/contacts', { method: 'POST', headers: H0, body: JSON.stringify({ name: 'Après migration', optout_wa: 1 }) }));
    assert.ok(c0.id > 0 && c0.optout_wa === 1, 'nouveau contact avec optout_wa sur la base migrée');
    const ap0 = await jf(await fetch(srv.B0 + '/api/appointments', { method: 'POST', headers: H0, body: JSON.stringify({ start: '2027-02-10 09:00', contact_id: c0.id, title: 'RDV après migration' }) }));
    assert.ok(ap0.id > 0, 'RDV créé sur la base migrée');
    // 5. écriture sur les tables push migrées
    const sub = await jf(await fetch(srv.B0 + '/api/push/subscribe', { method: 'POST', headers: H0, body: JSON.stringify({ endpoint: 'https://push.ex/sub/new', keys: { p256dh: 'BQn', auth: 'an' } }) }));
    assert.equal(sub.ok, 1, 'nouvel abonnement accepté sur table migrée');
    const subs2 = await q('SELECT uname, endpoint FROM push_subs ORDER BY id', [], 'crmold');
    assert.equal(subs2.rows.length, 2, 'ancien + nouvel abonnement coexistent');
    assert.equal(subs2.rows[0].uname, 'olduser');
    assert.ok((subs2.rows[1].uname || '') !== '', 'nouvel abonnement a uname renseignée');
  } finally { srv.ch.kill('SIGKILL'); }
});
