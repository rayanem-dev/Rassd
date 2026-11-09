// Données de démonstration (fictives) : node server/seed.js   — refuse d'écraser une base déjà utilisée.
import { resolve } from 'node:path';
import { createApp } from './index.js';
import { hashPassword } from './auth.js';
import { updateSettings, getSettings } from './settings.js';
import { nowIso } from './db.js';
import { addDays, todayIn } from './util.js';

const { db } = createApp();
if (db.get('SELECT 1 FROM users LIMIT 1')) { console.error('La base contient déjà des utilisateurs : démonstration non chargée.'); process.exit(1); }
const PW = 'demo1234';
updateSettings(db, { org_name: 'Entreprise Démo', org_tagline: 'Suivi des chantiers', tz: 'Europe/Paris', pw_min: 8 });
const sv = {};
[['Construction', '#E85D04'], ['Électromécanique', '#2563EB'], ['Entretien', '#16A34A']].forEach(([n, c], i) => { sv[n] = db.run('INSERT INTO services(name,color,position) VALUES(?,?,?)', n, c, i).id; });
const user = (name, email, role, service) => db.run('INSERT INTO users(email,name,role,service_id,pass_hash,must_change,created_at,title) VALUES(?,?,?,?,?,0,?,?)', email, name, role, service ? sv[service] : null, hashPassword(PW), nowIso(), role === 'admin' ? 'Administrateur' : role === 'direction' ? 'Directeur' : role === 'chef_service' ? 'Chef de service' : 'Technicien').id;
const u = {
  admin: user('Alice Admin', 'admin@demo.test', 'admin', null), dir: user('Denis Direction', 'direction@demo.test', 'direction', null),
  c1: user('Chloé Construction', 'chef.construction@demo.test', 'chef_service', 'Construction'), c2: user('Karim Électro', 'chef.electro@demo.test', 'chef_service', 'Électromécanique'), c3: user('Nadia Entretien', 'chef.entretien@demo.test', 'chef_service', 'Entretien'),
  a1: user('Ali Benali', 'ali@demo.test', 'agent', 'Construction'), a2: user('Sara Meziane', 'sara@demo.test', 'agent', 'Construction'), a3: user('Yanis Koch', 'yanis@demo.test', 'agent', 'Électromécanique'), a4: user('Léa Martin', 'lea@demo.test', 'agent', 'Entretien'),
};
const site = (n, ref, s) => db.run('INSERT INTO sites(name,ref,service_id,created_at) VALUES(?,?,?,?)', n, ref, sv[s], nowIso()).id;
const s = { pont: site('Pont de la Rive', 'CT-2026-014', 'Construction'), base: site('Base de vie Nord', 'CT-2026-021', 'Construction'), poste: site('Poste électrique HT', 'CT-2026-033', 'Électromécanique'), pomp: site('Station de pompage', 'CT-2025-087', 'Électromécanique'), route: site('Route d\'accès', 'EN-2026-005', 'Entretien'), cloture: site('Clôture périmétrique', 'EN-2026-009', 'Entretien') };
const today = todayIn(getSettings(db).tz);
const rep = (d, site_, user_, eff, av, travaux, diff = '') => db.run('INSERT INTO reports(date,site_id,user_id,effectif,avancement,travaux,lignes,difficultes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', d, site_, user_, eff, av, travaux, JSON.stringify([{ zone: 'Zone A', texte: travaux.split('\n')[0].replace(/^\* /, ''), avancement: av }]), diff, nowIso(), nowIso());
for (let i = 6; i >= 0; i -= 1) {
  const d = addDays(today, -i), dow = new Date(d + 'T00:00:00Z').getUTCDay();
  if (dow === 0 || dow === 6) continue;
  rep(d, s.pont, u.a1, 12 + (i % 3), 40 + (6 - i) * 4, '* Coulage de la dalle culée A\n* Ferraillage culée B', i === 3 ? 'Pluie : arrêt de 2 h' : '');
  rep(d, s.base, u.a2, 6, 70 + (6 - i), '* Pose des cloisons\n* Raccordement électrique');
  rep(d, s.poste, u.a3, 8, 25 + (6 - i) * 3, '* Montage des cellules HT\n* Tirage de câbles');
  if (i > 0) { rep(d, s.route, u.a4, 5, 55 + (6 - i) * 2, '* Reprofilage de la piste'); rep(d, s.cloture, u.a4, 4, 30 + (6 - i), '* Pose de poteaux'); }
}
console.log(`Démonstration chargée. Connexion : admin@demo.test / ${PW}  (aussi direction@, chef.construction@, ali@… — même mot de passe)`);
