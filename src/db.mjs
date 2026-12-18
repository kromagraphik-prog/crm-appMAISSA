import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// v5.24 — base de données : PostgreSQL (POSTGRES_URL) ou SQLite (volume /data).
// Expose initDb(env) → { DIALECT, pool, db, dataDir, DOCS_DIR, tsStr, all, one, run,
// setSetting, getSetting, F, FA, HAS, identOk, insert, update } — mêmes helpers qu'avant,
// le reste du serveur n'a pas changé de comportement.
// Horodatage UTC « 2026-12-16 20:15:00 » — utilisé par toute l'application (journal, messages, sauvegardes)
export const tsStr = d => { const p = n => String(n).padStart(2, '0'); return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()); };
export async function initDb(env) {
// ---------- base de données : PostgreSQL permanent si POSTGRES_URL, sinon SQLite (volume /data) ----------
const PGURL = env.POSTGRES_URL || env.DATABASE_URL || env.PG_URL || '';
let DIALECT = 'sqlite', pool = null, db = null;
let dataDir = env.DATA_DIR || '/data';
try { fs.mkdirSync(dataDir, { recursive: true }); fs.accessSync(dataDir, fs.constants.W_OK); } catch { dataDir = './data'; fs.mkdirSync(dataDir, { recursive: true }); }
// v5.16 : les documents sont stockés sur le disque (même volume que la base) + métadonnées en SQL
const DOCS_DIR = dataDir + '/documents';
try { fs.mkdirSync(DOCS_DIR, { recursive: true }); } catch {}
if (PGURL) {
  let pg;
  try { pg = (await import('pg')).default; } catch { throw new Error('POSTGRES_URL est défini : ajoutez le paquet pg (npm i pg) ou retirez POSTGRES_URL'); }
  pool = new pg.Pool({ connectionString: PGURL, max: 8, idleTimeoutMillis: 30000, ssl: /sslmode=(require|true)|ssl=true/.test(PGURL) ? { rejectUnauthorized: false } : undefined });
  DIALECT = 'postgres';
  let lastErr = null;
  for (let i = 0; i < 10; i++) {
    try { await pool.query('SELECT 1'); lastErr = null; break; }
    catch (e) { lastErr = e; console.error('PostgreSQL injoignable (' + (i + 1) + '/10) : ' + e.message); await new Promise(r => setTimeout(r, 3000)); }
  }
  if (lastErr) throw new Error('PostgreSQL injoignable : ' + lastErr.message);
}
// opportunities / campaigns / invoices : tables historiques conservées pour compatibilité (plus utilisées par l'UI v3)
const DDL_COMMON = (T, TS, ID, R) => `
CREATE TABLE IF NOT EXISTS contacts(id ${ID}, name TEXT, prenom TEXT, email TEXT, phone TEXT, whatsapp TEXT, profile TEXT, vous_etes TEXT, company TEXT, formation TEXT, statut TEXT DEFAULT 'Nouveau', commentaire TEXT, date_inscription TEXT, envois INTEGER DEFAULT 0, folder_id INTEGER, source TEXT, tags TEXT, notes TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS folders(id ${ID}, name TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS opportunities(id ${ID}, contact_id INTEGER, title TEXT, value ${R} DEFAULT 0, stage TEXT DEFAULT 'Nouveau', status TEXT DEFAULT 'open', created ${TS}, updated ${TS});
CREATE TABLE IF NOT EXISTS activities(id ${ID}, contact_id INTEGER, type TEXT, text TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS tasks(id ${ID}, contact_id INTEGER, title TEXT, due TEXT, done INTEGER DEFAULT 0, created ${TS});
CREATE TABLE IF NOT EXISTS campaigns(id ${ID}, name TEXT, channel TEXT, budget ${R} DEFAULT 0, created ${TS});
CREATE TABLE IF NOT EXISTS invoices(id ${ID}, contact_id INTEGER, type TEXT DEFAULT 'devis', number TEXT, items TEXT, tva ${R} DEFAULT 19, total ${R} DEFAULT 0, status TEXT DEFAULT 'brouillon', created ${TS});
CREATE TABLE IF NOT EXISTS links(id ${ID}, title TEXT, url TEXT, category TEXT);
CREATE TABLE IF NOT EXISTS webhook_log(id ${ID}, event TEXT, status TEXT, payload TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS sys_log(id ${ID}, ts ${TS}, level TEXT, source TEXT, msg TEXT, detail TEXT, path TEXT, who TEXT);
CREATE INDEX IF NOT EXISTS idx_syslog ON sys_log(level,id);
CREATE TABLE IF NOT EXISTS chat_messages(id ${ID}, agent TEXT, session TEXT, role TEXT, content TEXT, created ${TS});
CREATE INDEX IF NOT EXISTS idx_chat ON chat_messages(agent,session,id);
CREATE TABLE IF NOT EXISTS trackers(id ${ID}, name TEXT, workflow_id TEXT, workflow_name TEXT, node TEXT, mode TEXT DEFAULT 'items', cols TEXT DEFAULT '[]', lim INTEGER DEFAULT 50, created ${TS});
CREATE TABLE IF NOT EXISTS tracker_snapshots(id ${ID}, tracker_id INTEGER, kpis TEXT, days TEXT, aggs TEXT, cols TEXT, rows TEXT, total INTEGER DEFAULT 0, created ${TS});
CREATE INDEX IF NOT EXISTS idx_snap ON tracker_snapshots(tracker_id,id);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS alerts(id ${ID}, contact_id INTEGER, source TEXT DEFAULT 'system', type TEXT, severity TEXT DEFAULT 'info', title TEXT, message TEXT, meta TEXT DEFAULT '{}', dedupe TEXT, status TEXT DEFAULT 'unread', created ${TS});
CREATE TABLE IF NOT EXISTS emails(id ${ID}, uid TEXT, from_name TEXT, from_addr TEXT, subject TEXT, preview TEXT, body TEXT, received TEXT, size INTEGER DEFAULT 0, seen INTEGER DEFAULT 0, created ${TS});
CREATE TABLE IF NOT EXISTS mail_sent(id ${ID}, to_addr TEXT, to_name TEXT, subject TEXT, preview TEXT, body TEXT, sent TEXT, size INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_alerts ON alerts(status,created);
CREATE TABLE IF NOT EXISTS audit_log(id ${ID}, contact_id INTEGER, entity TEXT, entity_id INTEGER, action TEXT, detail TEXT, created ${TS});
CREATE INDEX IF NOT EXISTS idx_audit ON audit_log(contact_id,id);
CREATE TABLE IF NOT EXISTS contracts(id ${ID}, contact_id INTEGER, name TEXT, type TEXT, insurer TEXT, reference TEXT, premium ${R} DEFAULT 0, start TEXT, expiry TEXT, status TEXT DEFAULT 'actif', notes TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS payments(id ${ID}, contact_id INTEGER, contract_id INTEGER, label TEXT, amount ${R} DEFAULT 0, due TEXT, paid_at TEXT, status TEXT DEFAULT 'en attente', method TEXT, notes TEXT, created ${TS});
CREATE INDEX IF NOT EXISTS idx_pay ON payments(status,due);
CREATE TABLE IF NOT EXISTS users(id ${ID}, username TEXT UNIQUE, pass TEXT, role TEXT DEFAULT 'user', perms TEXT DEFAULT '[]', active INTEGER DEFAULT 1, created ${TS}, last_login TEXT, dname TEXT);
-- v5.25 : modèles de messages, segments sauvegardés, rappels automatiques, notifications push
CREATE TABLE IF NOT EXISTS templates(id ${ID}, name TEXT, kind TEXT DEFAULT 'autre', channel TEXT DEFAULT 'both', subject TEXT, body TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS segments(id ${ID}, name TEXT, filt TEXT DEFAULT '{}', creator TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS reminders(id ${ID}, kind TEXT, ref_id INTEGER, contact_id INTEGER, days INTEGER, channel TEXT, sent ${TS}, status TEXT DEFAULT 'envoyé', error TEXT, who TEXT);
-- v5.26.1 : colonne « user » renommée « uname » — « user » est un mot réservé PostgreSQL (erreur « syntax error at or near user »)
CREATE TABLE IF NOT EXISTS push_subs(id ${ID}, endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT, uname TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS push_queue(id ${ID}, uname TEXT, title TEXT, body TEXT, url TEXT, created ${TS});
-- v5.26 : dossiers de documents, agenda de rendez-vous, WhatsApp envoi-seul (règles + file d'attente)
-- docs est créée ICI (avec toutes ses colonnes) : elle doit exister avant la boucle d'ALTER ci-dessous,
-- sinon une base neuve perdait contact_id/folder_id (la table était créée après les ALTER).
CREATE TABLE IF NOT EXISTS docs(id ${ID}, name TEXT, mime TEXT, size INTEGER DEFAULT 0, uploaded_by TEXT, created ${TS}, contact_id INTEGER, folder_id INTEGER);
CREATE TABLE IF NOT EXISTS doc_folders(id ${ID}, name TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS appointments(id ${ID}, contact_id INTEGER, title TEXT, start TEXT, duration INTEGER DEFAULT 30, note TEXT, status TEXT DEFAULT 'prévu', source TEXT DEFAULT 'manuel', by TEXT, created ${TS});
CREATE INDEX IF NOT EXISTS idx_appt ON appointments(start);
CREATE TABLE IF NOT EXISTS wa_rules(id ${ID}, name TEXT, kind TEXT DEFAULT 'contract', days INTEGER DEFAULT 0, hour INTEGER DEFAULT 9, wdays TEXT DEFAULT '1,2,3,4,5', template TEXT, active INTEGER DEFAULT 1, created ${TS});
CREATE TABLE IF NOT EXISTS wa_queue(id ${ID}, rule_id INTEGER, kind TEXT, ref_id INTEGER, contact_id INTEGER, chat TEXT, text TEXT, due TEXT, status TEXT DEFAULT 'en attente', error TEXT, created ${TS}, sent_at TEXT);
CREATE INDEX IF NOT EXISTS idx_waq ON wa_queue(status, due);
-- v5.33 : module Élèves (école de formation) — formations cataloguées, élèves, inscriptions
-- (paiement complet OU par tranches) et échéancier de tranches (une ligne par échéance).
CREATE TABLE IF NOT EXISTS formations(id ${ID}, name TEXT, price ${R} DEFAULT 0, duration TEXT, description TEXT, active INTEGER DEFAULT 1, created ${TS});
CREATE TABLE IF NOT EXISTS students(id ${ID}, name TEXT, prenom TEXT, email TEXT, phone TEXT, whatsapp TEXT, status TEXT DEFAULT 'actif', notes TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS enrollments(id ${ID}, student_id INTEGER, formation_id INTEGER, mode TEXT DEFAULT 'complet', total ${R} DEFAULT 0, status TEXT DEFAULT 'en cours', start TEXT, notes TEXT, created ${TS});
CREATE TABLE IF NOT EXISTS installments(id ${ID}, enrollment_id INTEGER, seq INTEGER DEFAULT 1, amount ${R} DEFAULT 0, due TEXT, paid INTEGER DEFAULT 0, paid_at TEXT, method TEXT, created ${TS});
CREATE INDEX IF NOT EXISTS idx_inst ON installments(enrollment_id, seq);
CREATE INDEX IF NOT EXISTS idx_enr ON enrollments(student_id, id);
`;
if (pool) {
  for (const st of DDL_COMMON('pg', 'TIMESTAMPTZ DEFAULT now()', 'SERIAL PRIMARY KEY', 'DOUBLE PRECISION').split(';').filter(s => s.trim())) await pool.query(st);
} else {
  db = new DatabaseSync(dataDir + '/crm.db');
  db.exec('PRAGMA busy_timeout=5000');
  db.exec(DDL_COMMON('sq', 'TEXT DEFAULT CURRENT_TIMESTAMP', 'INTEGER PRIMARY KEY', 'REAL'));
}
// v5.26.1 : migration sûre — les bases créées avant le correctif ont encore la colonne « user » (mot réservé PostgreSQL).
// Si elle existe, on la renomme « uname » sans perdre les abonnements et la file de notifications.
try { if (pool) await pool.query('ALTER TABLE push_queue ADD COLUMN IF NOT EXISTS url TEXT'); else db.exec('ALTER TABLE push_queue ADD COLUMN url TEXT'); } catch {}
for (const [t2] of [['push_subs'], ['push_queue']]) {
  try {
    if (pool) {
      const ex0 = await pool.query("SELECT 1 FROM information_schema.columns WHERE table_name=$1 AND column_name='user'", [t2]);
      if (ex0 && ex0.rowCount > 0) await pool.query('ALTER TABLE ' + t2 + ' RENAME COLUMN "user" TO uname');
    } else {
      const cols0 = db.prepare('PRAGMA table_info(' + t2 + ')').all();
      if (cols0.some(c0 => c0.name === 'user')) db.exec('ALTER TABLE ' + t2 + ' RENAME COLUMN user TO uname');
    }
  } catch {}
}
try { await (pool ? pool.query('ALTER TABLE activities ADD COLUMN type TEXT') : db.exec('ALTER TABLE activities ADD COLUMN type TEXT')); } catch {}
try { await (pool ? pool.query('ALTER TABLE alerts ADD COLUMN dedupe TEXT') : db.exec('ALTER TABLE alerts ADD COLUMN dedupe TEXT')); } catch {}
// v5.25 : colonnes nouvelles — documents liés à une fiche client, commercial responsable, signature de devis
for (const [t2, c2, ty2] of [['docs', 'contact_id', 'INTEGER'], ['docs', 'folder_id', 'INTEGER'], ['contacts', 'owner', 'TEXT'], ['contacts', 'optout_wa', 'INTEGER DEFAULT 0'], ['invoices', 'sign_token', 'TEXT'], ['invoices', "sign_status", "TEXT DEFAULT ''"], ['invoices', 'sign_name', 'TEXT'], ['invoices', 'sign_at', 'TEXT']]) {
  try { await (pool ? pool.query('ALTER TABLE ' + t2 + ' ADD COLUMN ' + c2 + ' ' + ty2) : db.exec('ALTER TABLE ' + t2 + ' ADD COLUMN ' + c2 + ' ' + ty2)); } catch {}
}
// v5.5 : « nom affiché » de chaque compte — utilisé par l'accueil (« Bonjour Yacine Seninai ») et la barre latérale
try { await (pool ? pool.query('ALTER TABLE users ADD COLUMN dname TEXT') : db.exec('ALTER TABLE users ADD COLUMN dname TEXT')); } catch {}
// Nouveaux champs contact v4 : formation souhaitée, statut de suivi, commentaire libre
for (const [col, def] of [['formation', 'TEXT'], ['statut', "TEXT DEFAULT 'Nouveau'"], ['commentaire', 'TEXT']]) {
  try { await (pool ? pool.query('ALTER TABLE contacts ADD COLUMN ' + col + ' ' + def) : db.exec('ALTER TABLE contacts ADD COLUMN ' + col + ' ' + def)); } catch {}
}
// Champs contact v4.3 : prénom, WhatsApp, profile, « vous êtes », date d'inscription, envois + dossier de classement
for (const [col, def] of [['prenom', 'TEXT'], ['whatsapp', 'TEXT'], ['profile', 'TEXT'], ['vous_etes', 'TEXT'], ['date_inscription', 'TEXT'], ['envois', 'INTEGER DEFAULT 0'], ['folder_id', 'INTEGER']]) {
  try { await (pool ? pool.query('ALTER TABLE contacts ADD COLUMN ' + col + ' ' + def) : db.exec('ALTER TABLE contacts ADD COLUMN ' + col + ' ' + def)); } catch {}
}
try { await (pool ? pool.query('CREATE INDEX IF NOT EXISTS idx_cfolder ON contacts(folder_id)') : db.exec('CREATE INDEX IF NOT EXISTS idx_cfolder ON contacts(folder_id)')); } catch {}
// v4.5 : colonnes personnalisées du tableau contacts (façon Google Sheets) — chaque dossier a ses
// propres colonnes ; les valeurs saisies sont stockées en JSON dans contacts.custom_data.
try {
  await (pool
    ? pool.query('CREATE TABLE IF NOT EXISTS contact_columns(id SERIAL PRIMARY KEY, folder_id INTEGER, name TEXT, position INTEGER DEFAULT 0, created TIMESTAMPTZ DEFAULT now())')
    : db.exec("CREATE TABLE IF NOT EXISTS contact_columns(id INTEGER PRIMARY KEY, folder_id INTEGER, name TEXT, position INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP)"));
} catch {}
try { await (pool ? pool.query("ALTER TABLE contacts ADD COLUMN custom_data TEXT DEFAULT '{}'") : db.exec("ALTER TABLE contacts ADD COLUMN custom_data TEXT DEFAULT '{}'")); } catch {}
try { await (pool ? pool.query('CREATE INDEX IF NOT EXISTS idx_ccols ON contact_columns(folder_id)') : db.exec('CREATE INDEX IF NOT EXISTS idx_ccols ON contact_columns(folder_id)')); } catch {}
// v4.8 : boîte email — l'uid POP3 (UIDL) identifie un message de façon stable, l'index unique évite les doublons
try { await (pool ? pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_euid ON emails(uid)') : db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_euid ON emails(uid)')); } catch {}
// v4.9 : liste d'oubli — uids des emails supprimés par l'utilisateur ou ignorés à la première connexion.
// Un uid présent ici n'est JAMAIS réimporté ni réalerté : corrige le bug où les emails supprimés
// (ou sortis par la rétention) revenaient à chaque vérification, rechargement d'alertes et de pages.
try { await (pool ? pool.query('CREATE TABLE IF NOT EXISTS mail_deleted(id SERIAL PRIMARY KEY, uid TEXT, created TIMESTAMPTZ DEFAULT now())') : db.exec("CREATE TABLE IF NOT EXISTS mail_deleted(id INTEGER PRIMARY KEY, uid TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP)")); } catch {}
try { await (pool ? pool.query('CREATE UNIQUE INDEX IF NOT EXISTS idx_mdel ON mail_deleted(uid)') : db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_mdel ON mail_deleted(uid)')); } catch {}
// v5.16 : documents (métadonnées ; le fichier lui-même est dans DOCS_DIR) + messages WhatsApp
try {
  await (pool
    ? pool.query("CREATE TABLE IF NOT EXISTS docs(id SERIAL PRIMARY KEY, name TEXT, mime TEXT, size INTEGER DEFAULT 0, uploaded_by TEXT, created TIMESTAMPTZ DEFAULT now())")
    : db.exec("CREATE TABLE IF NOT EXISTS docs(id INTEGER PRIMARY KEY, name TEXT, mime TEXT, size INTEGER DEFAULT 0, uploaded_by TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP)"));
} catch {}
try { await (pool ? pool.query('CREATE INDEX IF NOT EXISTS idx_docs_created ON docs(created)') : db.exec('CREATE INDEX IF NOT EXISTS idx_docs_created ON docs(created)')); } catch {}
try {
  await (pool
    ? pool.query("CREATE TABLE IF NOT EXISTS wa_msgs(id SERIAL PRIMARY KEY, chat TEXT, dir TEXT DEFAULT 'in', body TEXT, who TEXT, status TEXT DEFAULT 'ok', err TEXT, created TIMESTAMPTZ DEFAULT now())")
    : db.exec("CREATE TABLE IF NOT EXISTS wa_msgs(id INTEGER PRIMARY KEY, chat TEXT, dir TEXT DEFAULT 'in', body TEXT, who TEXT, status TEXT DEFAULT 'ok', err TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP)"));
} catch {}
try { await (pool ? pool.query('CREATE INDEX IF NOT EXISTS idx_wa_chat ON wa_msgs(chat, id)') : db.exec('CREATE INDEX IF NOT EXISTS idx_wa_chat ON wa_msgs(chat, id)')); } catch {}
// v5.19 : identifiant WhatsApp de chaque message (anti-doublons webhook <-> récupération directe)
try { await (pool ? pool.query('ALTER TABLE wa_msgs ADD COLUMN mid TEXT') : db.exec('ALTER TABLE wa_msgs ADD COLUMN mid TEXT')); } catch {}
try { await (pool ? pool.query('CREATE INDEX IF NOT EXISTS idx_wa_mid ON wa_msgs(mid)') : db.exec('CREATE INDEX IF NOT EXISTS idx_wa_mid ON wa_msgs(mid)')); } catch {}
// v5.21 : nom du fichier joint de chaque message WhatsApp (pièces jointes envoyées / reçues)
try { await (pool ? pool.query('ALTER TABLE wa_msgs ADD COLUMN fname TEXT') : db.exec('ALTER TABLE wa_msgs ADD COLUMN fname TEXT')); } catch {}

// Adaptateur : mêmes helpers all/one/run pour SQLite et PostgreSQL (async)
const pgSql = s => {
  let max = 0;
  let out = s.replace(/\?(\d+)/g, (m, n) => { max = Math.max(max, +n); return '$' + n; });
  return out.replace(/\?/g, () => '$' + (++max));
};
const normRows = rows => rows.map(r => { const o = {}; for (const k in r) o[k] = r[k] instanceof Date ? tsStr(r[k]) : r[k]; return o; });
const all = async (s, ...p) => pool ? normRows((await pool.query(pgSql(s), p)).rows) : db.prepare(s).all(...p);
const one = async (s, ...p) => (await all(s, ...p))[0];
const run = async (s, ...p) => {
  if (!pool) { const r = db.prepare(s).run(...p); return { changes: r.changes, lastInsertRowid: r.lastInsertRowid }; }
  let q2 = pgSql(s);
  // la table settings n'a pas de colonne id : pas de RETURNING
  if (/^insert/i.test(q2.trim()) && !/insert\s+into\s+settings/i.test(q2)) q2 += ' RETURNING id';
  const r = await pool.query(q2, p);
  return { changes: r.rowCount, lastInsertRowid: r.rows[0] ? r.rows[0].id : null };
};
const F = {
  contacts: ['name', 'prenom', 'email', 'phone', 'whatsapp', 'profile', 'vous_etes', 'company', 'formation', 'statut', 'commentaire', 'date_inscription', 'envois', 'folder_id', 'source', 'tags', 'notes', 'custom_data', 'optout_wa'],
  folders: ['name'],
  activities: ['contact_id', 'type', 'text'],
  tasks: ['contact_id', 'title', 'due', 'done'],
  contracts: ['contact_id', 'name', 'type', 'insurer', 'reference', 'premium', 'start', 'expiry', 'status', 'notes'],
  payments: ['contact_id', 'contract_id', 'label', 'amount', 'due', 'paid_at', 'status', 'method', 'notes'],
  links: ['title', 'url', 'category'],
  trackers: ['name', 'workflow_id', 'workflow_name', 'node', 'mode', 'cols', 'lim'],
  invoices: ['contact_id', 'type', 'number', 'items', 'tva', 'total', 'status'], // v5.24 : devis & factures
  templates: ['name', 'kind', 'channel', 'subject', 'body'], // v5.25 : modèles de messages
  segments: ['name', 'filt', 'creator'], // v5.25 : segments sauvegardés
  doc_folders: ['name'], // v5.26 : dossiers de documents
  appointments: ['contact_id', 'title', 'start', 'duration', 'note', 'status', 'source', 'by'], // v5.26 : agenda RDV
  wa_rules: ['name', 'kind', 'days', 'hour', 'wdays', 'template', 'active'], // v5.26 : messages WhatsApp automatiques
  doc_folders: ['name'], // v5.26 : dossiers de documents
  appointments: ['contact_id', 'title', 'start', 'duration', 'note', 'status', 'source', 'by'], // v5.26 : agenda RDV
  wa_rules: ['name', 'kind', 'days', 'hour', 'wdays', 'template', 'active'], // v5.26 : messages WhatsApp automatiques
  doc_folders: ['name'], // v5.26 : dossiers de documents
  appointments: ['contact_id', 'title', 'start', 'duration', 'note', 'status', 'source', 'by'], // v5.26 : agenda RDV
  wa_rules: ['name', 'kind', 'days', 'hour', 'wdays', 'template', 'active'], // v5.26 : messages WhatsApp automatiques
  // v5.33 : module Élèves — formations, élèves, inscriptions, échéancier de tranches
  formations: ['name', 'price', 'duration', 'description', 'active'],
  students: ['name', 'prenom', 'email', 'phone', 'whatsapp', 'status', 'notes'],
  enrollments: ['student_id', 'formation_id', 'mode', 'total', 'status', 'start', 'notes'],
  installments: ['enrollment_id', 'seq', 'amount', 'due', 'paid', 'paid_at', 'method'],
};
const FA = { ...F, alerts: ['contact_id', 'source', 'type', 'severity', 'title', 'message', 'meta', 'dedupe', 'status'] };
const HAS = ['activities', 'tasks', 'contracts', 'payments', 'invoices']; // v5.24 : listes filtrées par contact
// v5.24 : liste blanche stricte des identifiants SQL construits dynamiquement (tables/colonnes).
// Les tables utilisables par insert()/update()/le CRUD générique sont EXCLUSIVEMENT les clés de
// FA/F ci-dessus ; le garde IDENT rejette tout autre identifiant avant toute construction SQL.
const IDENT = /^[a-z_][a-z0-9_]*$/;
const identOk = t => IDENT.test(String(t || '')) && !!FA[t];

// Réglages sauvegardés en base (consignes du chatbot, adresse du chatbot, token du webhook formulaire)
const setSetting = (k, v) => run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v ?? ''));
const getSetting = async k => (await one('SELECT value FROM settings WHERE key=?', k))?.value;

const prep = b => { const o = { ...b }; if (o.cols !== undefined && typeof o.cols !== 'string') o.cols = JSON.stringify(o.cols); return o; };
const insert = async (t, b) => {
  if (!identOk(t)) throw new Error('Table non autorisée : ' + t); // v5.24 : liste blanche stricte
  b = prep(b);
  const k = FA[t].filter(f => b[f] !== undefined);
  if (pool) return (await all(`INSERT INTO ${t}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')}) RETURNING *`, ...k.map(f => b[f])))[0];
  const r = await run(`INSERT INTO ${t}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, ...k.map(f => b[f]));
  return one(`SELECT * FROM ${t} WHERE id=?`, r.lastInsertRowid);
};
const update = async (t, id, b) => {
  if (!identOk(t)) throw new Error('Table non autorisée : ' + t); // v5.24 : liste blanche stricte
  b = prep(b);
  const k = FA[t].filter(f => b[f] !== undefined);
  if (k.length) await run(`UPDATE ${t} SET ${k.map(f => f + '=?').join(',')} WHERE id=?`, ...k.map(f => b[f]), id);
  return one(`SELECT * FROM ${t} WHERE id=?`, id);
};

  return { DIALECT, pool, db, dataDir, DOCS_DIR, tsStr, all, one, run, setSetting, getSetting, F, FA, HAS, identOk, insert, update };
}
