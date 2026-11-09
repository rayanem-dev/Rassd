import { h, clear, state, get, post, del, api, qs, toast, fail, champ, confirmer, debounce, addDays, fr, frLong, num } from '../ui.js';
import { reloadRef } from '../app.js';

const MAXPX = 1280;
/** Réduit une photo à 1280 px (JPEG) avant l'envoi ; les vidéos partent telles quelles. */
async function prepare(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, MAXPX / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
    return blob ? new File([blob], (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

export async function render(root) {
  const { S, me, perms: P, today } = { S: state.S, me: state.me, perms: state.perms, today: state.me.today };
  const lsite = S.label_site;
  let date = today, lignes = [], existing = null, queue = [], sitesOk = [];
  const ref = await reloadRef(date);
  const draw = () => ref.sites.filter((s) => ref.writable.includes(s.id));
  sitesOk = draw();
  if (!sitesOk.length) { root.append(h('div', { class: 'entete' }, h('h1', { text: 'Saisir mon rapport' })), h('div', { class: 'card vide', text: `Aucun ${lsite.toLowerCase()} ne vous est attribué. Demandez à un administrateur de vous rattacher à un ${S.label_service.toLowerCase()} ou à un ${lsite.toLowerCase()}.` })); return; }

  const $sel = h('select'), $date = h('input', { type: 'date', value: date, max: today, min: addDays(today, -P.backdate_days) });
  if (!P.backdate_days) $date.disabled = true;
  const $eff = h('input', { type: 'number', min: 0, max: 1000, step: 1, inputmode: 'numeric' }), $av = h('input', { type: 'number', min: 0, max: 100, step: 0.1, inputmode: 'decimal' });
  const mk = (id, ph) => h('textarea', { id, maxlength: S.rep_text_max, placeholder: ph || '' });
  const $tr = mk('travaux'), $di = mk('difficultes'), $co = mk('commentaire');
  const $lignes = h('div'), $medias = h('div', { class: 'medias' }), $info = h('div', { class: 'aide' }), $msg = h('div', { role: 'alert' }), $deja = h('div', { class: 'aide' }), $reprise = h('div', { class: 'aide' });
  const $file = h('input', { type: 'file', accept: 'image/*,video/*', multiple: true, hidden: true });
  const $cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });   // appareil photo direct
  const siteId = () => Number($sel.value);
  sitesOk.forEach((s) => $sel.append(h('option', { value: s.id, text: s.name + (s.ref ? ` — ${s.ref}` : '') })));

  const cle = () => `raasd_brouillon|${me.user.id}|${siteId()}|${$date.value}`;
  const sauverBrouillon = debounce(() => { try { localStorage.setItem(cle(), JSON.stringify({ eff: $eff.value, av: $av.value, tr: $tr.value, di: $di.value, co: $co.value, lignes })); } catch { /* ignoré */ } }, 500);
  const effacerBrouillon = () => { try { localStorage.removeItem(cle()); } catch { /* ignoré */ } };
  const message = (t, ok) => { clear($msg); if (t) $msg.append(h('div', { class: 'msg ' + (ok ? 'ok' : 'err'), text: t })); };

  function majAuto() {
    const v = lignes.map((l) => l.avancement).filter((x) => x !== '' && x != null && isFinite(Number(x))).map(Number);
    $av.placeholder = v.length ? `auto : ${num(v.reduce((t, x) => t + x, 0) / v.length)} %` : '';
  }
  function dessinerLignes() {
    clear($lignes);
    lignes.forEach((l, i) => {
      const zi = h('input', { placeholder: 'Ouvrage / zone', maxlength: 120, value: l.zone || '', oninput: (e) => { l.zone = e.target.value; sauverBrouillon(); } });
      const ti = h('input', { placeholder: 'Ce qui a été fait', maxlength: 600, value: l.texte || '', oninput: (e) => { l.texte = e.target.value; sauverBrouillon(); } });
      const ai = h('input', { type: 'number', min: 0, max: 100, step: 0.1, inputmode: 'decimal', placeholder: '%', title: l.prev != null ? `Dernier rapport : ${l.prev} %` : '', value: l.avancement ?? '', oninput: (e) => { l.avancement = e.target.value; majAuto(); sauverBrouillon(); } });
      const rl = h('label', { style: { display: 'flex', gap: '4px', alignItems: 'center', fontSize: '12px', whiteSpace: 'nowrap', margin: 0 }, title: 'Travaux de routine (entretien courant…)' }, h('input', { type: 'checkbox', checked: !!l.routine, onchange: (e) => { l.routine = e.target.checked; } }), 'routine');
      $lignes.append(h('div', { class: 'ligne-rap' }, zi, ti, ai, rl, h('button', { type: 'button', class: 'btn sec petit', title: 'Supprimer la ligne', text: '✕', onclick: () => { lignes.splice(i, 1); dessinerLignes(); } })));
    });
    majAuto();
  }
  function dessinerMedias() {
    clear($medias);
    (existing?.media || []).forEach((m) => $medias.append(h('div', { class: 'media' }, m.kind === 'image' ? h('img', { src: `/api/media/${m.id}`, alt: m.name, loading: 'lazy' }) : h('span', { text: '🎞 ' + (m.name || 'Vidéo') }),
      h('button', { type: 'button', 'aria-label': 'Retirer', text: '✕', onclick: async () => { if (!(await confirmer('Retirer ce média ?', 'Retirer', true))) return; try { await del(`/api/media/${m.id}`); existing.media = existing.media.filter((x) => x.id !== m.id); dessinerMedias(); } catch (e) { fail(e); } } }))));
    queue.forEach((f, i) => { const u = f.type.startsWith('image/') ? URL.createObjectURL(f) : null; $medias.append(h('div', { class: 'media', title: 'À envoyer à l\'enregistrement' }, u ? h('img', { src: u, alt: f.name }) : h('span', { text: '🎞 ' + f.name }), h('button', { type: 'button', 'aria-label': 'Retirer', text: '✕', onclick: () => { queue.splice(i, 1); dessinerMedias(); } }))); });
    const n = (existing?.media?.length || 0) + queue.length;
    $info.textContent = S.media_enabled ? `${n} / ${S.media_max_count} — photos réduites automatiquement, vidéos de ${S.media_max_mb} Mo au plus.` : 'Photos et vidéos désactivées par l\'administrateur.';
  }
  async function ajouterFichiers(files) {
    for (const f of files) {
      if (f.type.startsWith('video/') && f.size > S.media_max_mb * 1048576) { toast(`« ${f.name} » dépasse ${S.media_max_mb} Mo`, true); continue; }
      if ((existing?.media?.length || 0) + queue.length >= S.media_max_count) { toast(`${S.media_max_count} médias au plus`, true); break; }
      queue.push(await prepare(f));
    }
    dessinerMedias();
  }
  $file.addEventListener('change', async () => { await ajouterFichiers([...$file.files]); $file.value = ''; });
  $cam.addEventListener('change', async () => { await ajouterFichiers([...$cam.files]); $cam.value = ''; });

  function remplir(r) {
    $eff.value = r?.effectif ?? ''; $av.value = r?.avancement ?? ''; $tr.value = r?.travaux ?? ''; $di.value = r?.difficultes ?? ''; $co.value = r?.commentaire ?? '';
    lignes = (r?.lignes || []).map((l) => ({ ...l })); dessinerLignes(); majCompteurs();
  }
  const majCompteurs = () => document.querySelectorAll('.compteur').forEach((c) => { const t = document.getElementById(c.dataset.for); c.textContent = `${t.value.length} / ${t.maxLength}`; });
  async function charger() {
    message(''); queue = []; $reprise.textContent = '';
    const r = (await get('/api/reports' + qs({ mine: true, date: $date.value, site: siteId() })))[0] || null;
    existing = r;
    if (r) { remplir(r); $deja.textContent = `Rapport déjà enregistré (modifié le ${new Date(r.updated_at).toLocaleString('fr-FR')}) : vous pouvez le corriger.`; if (!r.can_edit) message('Ce rapport n\'est plus modifiable (jour passé ou consolidé validé).'); }
    else {
      $deja.textContent = ''; remplir(null);
      try { const b = JSON.parse(localStorage.getItem(cle()) || 'null'); if (b) { $eff.value = b.eff; $av.value = b.av; $tr.value = b.tr; $di.value = b.di; $co.value = b.co; lignes = b.lignes || []; dessinerLignes(); majCompteurs(); $reprise.textContent = '📝 Brouillon rétabli depuis cet appareil.'; } } catch { /* ignoré */ }
    }
    dessinerMedias();
  }
  async function reprendre() {
    const { report } = await get('/api/reports/last' + qs({ site: siteId(), date: $date.value }));
    if (!report) { $reprise.textContent = 'Aucun rapport précédent sur ce ' + lsite.toLowerCase() + '.'; return; }
    $eff.value = report.effectif ?? ''; $tr.value = report.travaux; $av.value = report.avancement ?? '';
    lignes = report.lignes.map((l) => ({ ...l, prev: l.avancement })); dessinerLignes(); majCompteurs(); sauverBrouillon();
    $reprise.textContent = `↻ Repris du rapport du ${fr(report.date)} : mettez à jour les avancements.`;
  }
  async function enregistrer(ev) {
    ev.preventDefault(); message('');
    const btn = ev.submitter || document.getElementById('b-save'); btn.disabled = true;
    try {
      const r = await post('/api/reports', { date: $date.value, site_id: siteId(), effectif: $eff.value, avancement: $av.value, travaux: $tr.value, lignes, difficultes: $di.value, commentaire: $co.value });
      let ko = 0; const rid = r.id;
      for (const f of queue) {
        try { await api('POST', `/api/reports/${rid}/media${qs({ name: f.name })}`, f, { raw: true, headers: { 'content-type': f.type } }); } catch (e) { ko += 1; toast(`Média « ${f.name} » : ${e.message}`, true); }
      }
      effacerBrouillon(); queue = [];
      await charger();
      message(ko ? `Rapport enregistré, mais ${ko} média(s) n'ont pas pu être envoyés.` : r.created ? 'Rapport enregistré. Merci !' : 'Rapport mis à jour.', !ko);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { message(e.message); } finally { btn.disabled = false; }
  }

  // ---- assemblage
  const effBox = h('div', { class: 'eff-box' }, h('button', { type: 'button', 'aria-label': 'Moins un', text: '−', onclick: () => { $eff.value = Math.max(0, (Number($eff.value) || 0) - 1); sauverBrouillon(); } }), $eff, h('button', { type: 'button', 'aria-label': 'Plus un', text: '+', onclick: () => { $eff.value = Math.min(1000, (Number($eff.value) || 0) + 1); sauverBrouillon(); } }));
  const compteur = (id) => h('div', { class: 'compteur', 'data-for': id });
  const bloc = (id, label, ta, aide, on = true) => on ? champ(label, h('div', {}, ta, compteur(id)), aide) : '';
  const form = h('form', { autocomplete: 'off', onsubmit: enregistrer },
    h('p', { class: 'aide' }, 'Rapport établi par : ', h('b', { text: me.user.name }), me.user.title ? ` · ${me.user.title}` : ''),
    h('div', { class: 'grid g2' }, champ(`${lsite}`, $sel), champ(P.backdate_days ? `Date (jusqu'à ${P.backdate_days} j en arrière)` : 'Date (jour même)', $date)),
    h('div', { class: 'grid g2' }, champ('Effectif présent', effBox), S.rep_use_avancement ? champ('Avancement global (%)', $av, 'Calculé : moyenne des lignes ; ce que vous saisissez ici l\'emporte.') : ''),
    S.rep_use_lignes ? champ('Avancement par ouvrage / zone', h('div', {}, $lignes, h('div', { class: 'barre', style: { marginTop: '8px' } },
      h('button', { type: 'button', class: 'btn sec', text: '+ Ligne', onclick: () => { lignes.push({ zone: '', texte: '', avancement: '' }); dessinerLignes(); } }),
      h('button', { type: 'button', class: 'btn sec', text: '↻ Reprendre le dernier rapport', onclick: () => reprendre().catch(fail) })), $reprise)) : '',
    bloc('travaux', 'Travaux réalisés', $tr, 'Appuyez sur Entrée pour aller à la ligne et commencez chaque point par * (ex. « * Décoffrage du regard »).'),
    bloc('difficultes', 'Difficultés / incidents (facultatif)', $di, '', S.rep_use_difficultes),
    bloc('commentaire', 'Commentaire du jour (facultatif)', $co, '', S.rep_use_commentaire),
    S.media_enabled ? champ('Photos et vidéos (facultatif)', h('div', {}, $medias,
      h('div', { class: 'barre' }, h('button', { type: 'button', class: 'btn sec', text: '📷 Prendre une photo', onclick: () => $cam.click() }), h('button', { type: 'button', class: 'btn sec', text: '🖼 Choisir un fichier', title: 'Photo ou vidéo de la galerie / des fichiers', onclick: () => $file.click() }), $cam, $file), $info)) : '',
    $msg, h('button', { id: 'b-save', class: 'btn btn-fixe', style: { maxWidth: '340px' }, text: 'Enregistrer le rapport' }), $deja,
    existing ? '' : '');
  form.addEventListener('input', (e) => { if (e.target.matches('textarea')) majCompteurs(); sauverBrouillon(); });
  const suppr = h('button', { type: 'button', class: 'btn danger', style: { marginLeft: '8px' }, text: 'Supprimer ce rapport', hidden: true, onclick: async () => { if (!existing || !(await confirmer('Supprimer définitivement ce rapport ?', 'Supprimer', true))) return; try { await del(`/api/reports/${existing.id}`); toast('Rapport supprimé'); effacerBrouillon(); await charger(); } catch (e) { fail(e); } } });
  const obs = new MutationObserver(() => { suppr.hidden = !existing; }); obs.observe($deja, { childList: true, characterData: true, subtree: true });
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Saisir mon rapport' }), h('span', { class: 'muted', text: frLong(today) })), h('div', { class: 'card' }, form));
  $deja.after(suppr);
  $sel.addEventListener('change', () => charger().catch(fail));
  $date.addEventListener('change', async () => { await reloadRef($date.value); charger().catch(fail); });
  await charger();
  suppr.hidden = !existing;
}
