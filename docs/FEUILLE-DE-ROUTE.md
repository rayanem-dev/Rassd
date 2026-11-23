# Feuille de route Raasd

## À faire plus tard (demandé, non urgent) : version PHP / MySQL

**Pourquoi** : l'hébergement du propriétaire est un compte revendeur (resellerpanel.com, type cPanel) : PHP + MySQL, pas de serveur Node ≥ 22.13. La version actuelle (Node + SQLite) demande un VPS ou un hébergeur Node (voir `DEPLOIEMENT.md`).

**Objectif** : même produit (mêmes écrans, mêmes droits, mêmes règles), installable sur un hébergement mutualisé classique avec un nom de domaine.

**Pistes décidées d'avance**
- Garder le dossier `public/` (interface JS) tel quel : seule l'API change. L'API PHP doit exposer **les mêmes routes et les mêmes réponses JSON** que `server/index.js` (voir `test/api.test.js`, qui sert de cahier des charges et peut être rejoué contre la version PHP).
- Base MySQL/MariaDB : reprendre le schéma de `server/db.js` (tables `settings`, `services`, `roles`, `users`, `sessions`, `sites`, `reports`, `media`, `service_conso`, `consolides`, `outbox`, `audit`).
- Mots de passe : `password_hash()` ; sessions : cookie HttpOnly + SameSite=Strict, même en-tête anti-CSRF `x-requested-with: raasd`.
- Médias : dossier hors racine web, servis via un script PHP qui contrôle les droits.
- Tâche du soir (envoi automatique, rappels, relance des e-mails) : **cron cPanel** appelant un script PHP chaque minute (pas de processus permanent en mutualisé).
- E-mails : SMTP configuré dans l'admin (PHPMailer ou client SMTP minimal) ; pas de dépendance exigée à l'installation.
- Installation : un fichier `install.php` (assistant : accès MySQL, organisation, compte admin), à supprimer ensuite.

**Reste à décider avec le propriétaire** : version PHP disponible sur l'hébergement, présence de cron et d'`ext-pdo_mysql`, limite de taille d'envoi (photos/vidéos).

## Autres idées
- Traduction arabe / anglais (le sélecteur de langue du pied de page est prêt, il manque les dictionnaires).
- Photos dans les e-mails (aujourd'hui : signalées, ouvertes dans l'application).
