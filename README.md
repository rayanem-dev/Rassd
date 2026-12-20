# Raasd

**Rapports journaliers par service, consolidés et pilotés.**

Chaque agent rapporte chaque jour ; chaque chef de service vise, rédige la synthèse et valide le consolidé de son service ; la direction suit tous les services et reçoit le consolidé général. L'administrateur configure tout : utilisateurs par service, services, chantiers, rôles et droits, règles d'envoi, vocabulaire, couleurs, champs du rapport.

Application autonome et vendable : **aucune dépendance** (Node.js ≥ 22.13, SQLite intégré), **marque blanche** (nom, couleur, vocabulaire), données chez le client.

## Démarrage

```bash
npm start                # http://localhost:3000 — au premier lancement, un assistant crée l'organisation et l'administrateur
npm run seed             # (facultatif, base vide) charge une démonstration fictive : admin@demo.test / demo1234
npm test                 # tests d'intégration (API, droits, verrouillage, SMTP simulé, envoi automatique)
```

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Écoute HTTP |
| `RAASD_DB` | `./data/raasd.db` | Fichier de base SQLite |
| `RAASD_DATA` | `./data` | Dossier des photos/vidéos (`media/AAAA-MM-JJ/`) |

Docker : `docker build -t raasd . && docker run -p 3000:3000 -v raasd-data:/app/data raasd`.
Mettre un proxy HTTPS (Caddy, nginx…) devant : le cookie de session passe en `Secure` dès que `X-Forwarded-Proto: https` est transmis.

## Le circuit

1. **Agent** — « Saisir mon rapport » : chantier, effectif, avancement par ouvrage/zone, travaux (puces avec `*`), difficultés, commentaire, photos (appareil photo **ou** fichier/galerie) et vidéos. Brouillon gardé sur l'appareil, « reprendre le dernier rapport ».
2. **Chef de service** — « Mon service » : état des chantiers (reçu / manquant), visa des rapports, synthèse du service, **Valider et transmettre**. Une fois validé, le jour est verrouillé pour les agents ; « Rouvrir » lève le verrou.
3. **Direction** — « Synthèse du jour » : tous les services, effectifs, avancement, manquants ; **Générer le consolidé** (versions numérotées), aperçu/impression, **Envoyer**.
4. **Chaque soir** (option) : consolidé généré et envoyé automatiquement ; rappel aux chefs de service dont des rapports manquent.

## Administration (tout est configurable)

- **Utilisateurs** : par service, rôle, chantiers supplémentaires ; mot de passe temporaire (changement obligatoire) ; import CSV ; activation/désactivation.
- **Services** et **Chantiers** (avec date de fermeture pour les chantiers temporaires).
- **Rôles et droits** : écrire, portée de lecture (soi / service / tous), visa, consolidation de service, consolidation générale, statistiques, gestion des chantiers, jours de saisie en arrière, administration. Rôles personnalisables.
- **Règles d'envoi** : pour chaque rôle, « consolidé complet », « rapport de son service » ou rien ; adresses externes ; heure ; SMTP avec test.
- **Paramètres** : nom, couleur, fuseau, vocabulaire (Chantier/Site/Projet… Service/Département/Équipe…), jours ouvrés, champs du rapport, médias, politique de validation, sécurité, **sauvegarde** de la base.
- **Courriels** (tout ce qui part, relance des échecs) et **Journal d'audit**.

## Sécurité

Mots de passe `scrypt`, sessions par cookie `HttpOnly` + `SameSite=Strict`, en-tête anti-CSRF, verrou anti force brute, CSP stricte, médias servis uniquement aux personnes autorisées (format vérifié à l'envoi), droits contrôlés côté serveur à chaque requête.

## Notes

- Les e-mails contiennent le rapport complet ; les photos/vidéos y sont signalées et s'ouvrent dans l'application (renseigner l'adresse publique dans Paramètres pour les liens).
- Interface en français. Le sélecteur de langue du pied de page (bibliothèque `basdepage`) est prêt pour d'autres langues (arabe/anglais : à brancher sur un dictionnaire).
- Sans SMTP configuré, les e-mails restent en attente dans « Courriels » (rien n'est perdu).

## Structure

```
server/   API HTTP, droits, rapports, consolidation, rendu HTML, SMTP, tâches planifiées
public/   interface (JS natif, sans build) ; lib/ = bibliothèques du pied de page et du bouton d'installation
test/     tests d'intégration
```

© 2026 JawlaDev — Tous droits réservés

## Windows : lanceur
Double-cliquez sur `Lancer-Raasd.bat` : il vérifie Node.js (22.13 ou plus), affiche l'adresse à donner aux autres PC du réseau et ouvre le navigateur. Laissez la fenêtre ouverte pendant l'utilisation.

### Démarrage automatique (Windows)
`Installer-demarrage-auto.bat` crée une tâche planifiée : Raasd se lance sans fenêtre à chaque ouverture de session (journal : `data\raasd.log`). `Retirer-demarrage-auto.bat` l'enlève. Pour un PC serveur, activez aussi la connexion automatique de Windows.
