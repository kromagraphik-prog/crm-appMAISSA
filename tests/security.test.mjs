// v5.24 — tests unitaires des modules src/ (node:test, aucune dépendance ajoutée)
// Lancement : npm test  (script défini dans package.json)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPass, checkPass, sanitizeHtml, maskSecret, loginGuard, CSP } from '../src/security.mjs';
import { wahaChatId, digitsOf, persTxt, waMsgNorm, multipartParts } from '../src/wahatools.mjs';
import { htmlText, mailParse, encWord, qpEnc, smtpBuild } from '../src/mime.mjs';
import { crc32, zipFiles } from '../src/zip.mjs';

// ---------- mots de passe (scrypt + sel) ----------
test('hashPass/checkPass : mot de passe correct accepté, incorrect refusé', () => {
  const h = hashPass('MonMotDePasse42');
  assert.match(h, /^[0-9a-f]{32}:[0-9a-f]{64}$/);
  assert.equal(checkPass('MonMotDePasse42', h), true);
  assert.equal(checkPass('mauvais', h), false);
  assert.equal(checkPass('', h), false);
  assert.equal(checkPass('x', null), false);
  assert.equal(checkPass('x', 'garbage'), false);
});

test('hashPass : deux hachages du même mot de passe diffèrent (sel aléatoire)', () => {
  assert.notEqual(hashPass('abc'), hashPass('abc'));
});

// ---------- anti-bruteforce ----------
test('loginGuard : 5 échecs autorisés puis blocage, remise à zéro après succès', () => {
  const ip = '1.2.3.4', user = 'alice';
  for (let i = 0; i < 5; i++) {
    const g = loginGuard.hit(ip, user);
    assert.equal(g.ok, 1, 'essai ' + (i + 1) + ' doit être autorisé');
    loginGuard.fail(ip, user);
  }
  const blocked = loginGuard.hit(ip, user);
  assert.equal(blocked.ok, 0, 'le 6ᵉ essai doit être bloqué');
  assert.ok(blocked.wait > 0);
  // un autre couple IP+identifiant n'est pas touché
  assert.equal(loginGuard.hit('1.2.3.4', 'bob').ok, 1);
  assert.equal(loginGuard.hit('5.6.7.8', 'alice').ok, 1);
  // succès : compteur remis à zéro
  loginGuard.reset(ip, user);
  assert.equal(loginGuard.hit(ip, user).ok, 1);
});

// ---------- sanitizeHtml (anti-XSS sur le HTML entrant) ----------
test('sanitizeHtml : supprime scripts, iframes, on*, javascript:', () => {
  const out = sanitizeHtml('<p onclick="x()">Bonjour<script>alert(1)</script><iframe src="https://evil"></iframe>' +
    '<a href="javascript:bad()">lien</a><img src="https://ok/i.png" onerror="h()"><b>fin</b></p>');
  assert.doesNotMatch(out, /<script|<iframe|onerror|onclick|javascript:/i);
  assert.match(out, /Bonjour/);
  assert.match(out, /<b>fin<\/b>/);
  // forme obfusquée avec espaces et majuscules
  const out2 = sanitizeHtml('<A HREF="JaVaScRiPt:alert(1)">x</A><div onMouseOver = "p()" >y</div>');
  assert.doesNotMatch(out2, /javascript:/i);
  assert.doesNotMatch(out2, /onmouseover/i);
});

// ---------- masquage de clé dans les logs ----------
test('maskSecret : clé et paramètres d\u2019URL masqués', () => {
  const k = 'SECRETKEY123';
  const s = maskSecret('GET /api/stats?key=SECRETKEY123 puis Bearer SECRETKEY123 ?token=SECRETKEY123', k);
  assert.doesNotMatch(s, /SECRETKEY123/);
  assert.match(s, /\?key=\*\*\*/);
  assert.match(s, /\?token=\*\*\*/);
  assert.match(s, /Bearer \*\*\*/);
});

// ---------- WhatsApp : normalisation des numéros ----------
test('wahaChatId : numéros et identifiants normalisés, invalide rejeté', () => {
  assert.equal(wahaChatId('+213 (555) 12-34-56'), '213555123456@c.us');
  assert.equal(wahaChatId('213555123456'), '213555123456@c.us');
  assert.equal(wahaChatId('213555123456@c.us'), '213555123456@c.us');
  assert.equal(wahaChatId('123-456@g.us'), '123456@g.us'); // tirets retirés puis identifiant de groupe conservé
  assert.equal(wahaChatId('999888@lid'), '999888@lid');
  assert.equal(wahaChatId(''), '');
  assert.equal(wahaChatId('pas un numéro'), '');
});

test('digitsOf : garde uniquement les chiffres', () => {
  assert.equal(digitsOf('+213 (555) 12'), '21355512');
  assert.equal(digitsOf(null), '');
});

// ---------- personnalisation des envois groupés ----------
test('persTxt : remplace {prenom}, {nom}, {email} (accolades simples ou doubles)', () => {
  const c = { name: 'Ben Ali', prenom: 'Karim', email: 'k@mail.dz' };
  assert.equal(persTxt('Bonjour {prenom} {NOM}, votre email : {{email}}', c), 'Bonjour Karim Ben Ali, votre email : k@mail.dz');
  assert.equal(persTxt('Bonjour {prenom}', { name: 'Solo' }), 'Bonjour Solo');
});

// ---------- normalisation d'un message WAHA ----------
test('waMsgNorm : message entrant normalisé, timestamp et mid déduits', () => {
  const m = waMsgNorm({ body: 'Salam', fromMe: false, timestamp: 1700000000, pushname: 'Karim', id: 'ABC123' });
  assert.equal(m.dir, 'in');
  assert.equal(m.body, 'Salam');
  assert.equal(m.who, 'Karim');
  assert.equal(m.mid, 'ABC123');
  assert.equal(waMsgNorm(null), null);
  assert.equal(waMsgNorm({ body: '' }), null);
});

// ---------- multipart/form-data (documents) ----------
test('multipartParts : extrait champs et fichiers d\u2019un corps multipart', () => {
  const b = Buffer.from(
    '--BND\r\nContent-Disposition: form-data; name="chat"\r\n\r\n213555123456@c.us\r\n' +
    '--BND\r\nContent-Disposition: form-data; name="file"; filename="doc.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4-test\r\n' +
    '--BND--\r\n');
  const parts = multipartParts(b, 'multipart/form-data; boundary=BND');
  assert.equal(parts.length, 2);
  assert.equal(parts[0].name, 'chat');
  assert.equal(parts[0].data.toString(), '213555123456@c.us');
  assert.equal(parts[1].filename, 'doc.pdf');
  assert.equal(parts[1].type, 'application/pdf');
  assert.equal(parts[1].data.toString(), '%PDF-1.4-test');
});

// ---------- email : texte HTML → texte brut + encodage ----------
test('htmlText : retire balises et scripts, garde le texte', () => {
  const t = htmlText('<h1>Titre</h1><p>Bonjour <b>vous</b></p><script>evil()</script>');
  assert.match(t, /Titre/);
  assert.match(t, /Bonjour vous/);
  assert.doesNotMatch(t, /script|evil/);
});

test('encWord : encode les sujets accentués en RFC 2047, laisse l\u2019ASCII', () => {
  assert.equal(encWord('plain subject'), 'plain subject');
  assert.match(encWord('Offre de formation — Inscription Été'), /=\?UTF-8\?B\?/);
});

test('qpEnc : contenu encodable, séquences =XX', () => {
  const out = qpEnc('Bonjour = é');
  assert.doesNotMatch(out, /[^ \tA-Za-z0-9!"#$%&'()*+,\-./:;<=>?@\[\\\]^_`{|}~\r\n=]/);
  assert.match(out, /=3D/); // le « = » littéral est encodé
});

test('smtpBuild : message complet avec en-têtes et texte', () => {
  const raw = smtpBuild({ from: 'crm@domain.dz', fromName: 'CRM', tos: ['a@b.dz'], subject: 'Test', text: 'Bonjour', html: '<p>Bonjour</p>' });
  assert.match(raw, /^From: "CRM" <crm@domain\.dz>/m);
  assert.match(raw, /Subject: Test/);
  assert.match(raw, /multipart\/alternative/);
  assert.match(raw, /Bonjour/);
});

// ---------- mailParse : message POP3 complet ----------
test('mailParse : expéditeur, sujet et texte extraits d\u2019un message brut', () => {
  // le corps est reconstitué comme des octets réels du fil SMTP (latin1) : l\u2019apostrophe ’
  // (U+2019, 3 octets UTF-8) doit ressortir intacte après le décodage
  const body = Buffer.from('Bonjour, je m\u2019inscris.', 'utf8').toString('latin1');
  const raw = 'From: Karim Ben Ali <karim@mail.dz>\r\nSubject: =?UTF-8?B?' +
    Buffer.from('Demande d\u2019inscription', 'utf8').toString('base64') + '?=\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n' + body;
  const p = mailParse(raw);
  assert.equal(p.fromAddr, 'karim@mail.dz');
  assert.equal(p.fromName, 'Karim Ben Ali');
  assert.equal(p.subject, 'Demande d\u2019inscription');
  assert.match(p.text, /je m\u2019inscris/);
});

// ---------- ZIP (sauvegardes « tout télécharger ») ----------
test('zipFiles : archive valide avec CRC correct', () => {
  const data = Buffer.from('Contenu de sauvegarde CRM v5.24');
  const z = zipFiles([{ name: 'test.txt', data }]);
  // signature « local file header » et « end of central directory »
  assert.equal(z.readUInt32LE(0), 0x04034b50);
  assert.equal(z.readUInt32LE(z.length - 22), 0x06054b50);
  // CRC32 de contrôle (valeur de référence du CRC-32 de « 123456789 »)
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

// ---------- CSP ----------
test('CSP : polices Google et scripts inline autorisés, framing interdit', () => {
  assert.match(CSP, /style-src[^;]*fonts\.googleapis\.com/);
  assert.match(CSP, /script-src[^;]*'unsafe-inline'/);
  assert.match(CSP, /frame-ancestors 'none'/);
});
