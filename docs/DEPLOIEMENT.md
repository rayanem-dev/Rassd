# Mettre Raasd en ligne

Raasd a besoin d'un **stockage persistant** (base SQLite + photos dans `/app/data`). Sans lui, tout est perdu à chaque redémarrage : évitez les offres gratuites sans disque.

## Option A — Render (le plus simple, sans serveur à gérer)
1. Compte sur render.com, relier GitHub.
2. **New + › Blueprint**, choisir le dépôt `Rassd` et la branche à déployer : `render.yaml` crée le service et le disque (plan *starter*, environ 7 $/mois + disque).
3. À la fin, Render donne une adresse `https://raasd-xxxx.onrender.com` (HTTPS inclus). Ouvrez-la : l'assistant crée l'organisation et l'administrateur.
4. Paramètres › Organisation : renseigner « Adresse publique de l'application » (liens dans les e-mails).
5. Nom de domaine perso : Render › Settings › Custom Domains.

## Option B — Un VPS (Hetzner, OVH, Scaleway… ~4 €/mois)
Sur un serveur Linux avec Docker :
```bash
git clone -b claude/keen-bell-eawcuk https://github.com/rayanem-dev/Rassd.git && cd Rassd
echo "RAASD_DOMAIN=raasd.mon-domaine.com" > .env     # le domaine doit pointer vers l'IP du serveur
docker compose up -d --build
```
Caddy obtient et renouvelle le certificat HTTPS tout seul.
Mise à jour : `git pull && docker compose up -d --build`.

## Après la mise en ligne
- **E-mails** : Administration › Règles d'envoi › SMTP (Brevo, Gmail avec mot de passe d'application, Office 365…), puis « Envoyer un test ».
- **Sauvegardes** : Paramètres › Télécharger une sauvegarde (à faire régulièrement), ou sauvegarder le volume `/app/data`.
- **Installation sur téléphone** : en HTTPS, le bouton « Installer » apparaît dans le pied de page ; l'appareil photo fonctionne.
