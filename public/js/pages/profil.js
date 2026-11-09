import { h, state, post, patch, toast, fail, champ } from '../ui.js';
import { refreshSettings } from '../app.js';

export async function render(root) {
  const { user } = state.me;
  const name = h('input', { value: user.name, maxlength: 80, required: true }), title = h('input', { value: user.title || '', maxlength: 80 }), phone = h('input', { value: user.phone || '', maxlength: 40, type: 'tel' });
  const cur = h('input', { type: 'password', autocomplete: 'current-password' }), n1 = h('input', { type: 'password', autocomplete: 'new-password' });
  root.append(h('div', { class: 'entete' }, h('h1', { text: 'Mon profil' })),
    h('div', { class: 'grid g2' },
      h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault(); try { await patch('/api/me', { name: name.value, title: title.value, phone: phone.value }); await refreshSettings(); toast('Profil enregistré'); } catch (x) { fail(x); } } },
        h('h2', { text: 'Informations' }), champ('Nom', name), champ('Fonction', title), champ('Téléphone', phone), h('p', { class: 'aide', text: `${user.email} · rôle : ${state.me.role.label}${state.me.service ? ' · ' + state.me.service.name : ''}` }), h('button', { class: 'btn', text: 'Enregistrer' })),
      h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault(); try { await post('/api/me/password', { current: cur.value, next: n1.value }); cur.value = n1.value = ''; toast('Mot de passe modifié'); } catch (x) { fail(x); } } },
        h('h2', { text: 'Mot de passe' }), champ('Mot de passe actuel', cur), champ('Nouveau mot de passe', n1, `Au moins ${state.S.pw_min} caractères.`), h('button', { class: 'btn', text: 'Changer le mot de passe' }))));
}
