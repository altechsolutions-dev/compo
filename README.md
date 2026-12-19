# Compo

PWA construite avec React, TypeScript et Vite. Les espaces créés sont conservés localement sur l’appareil.

## Démarrage

```sh
npm install
npm run dev
```

## Production

```sh
npm run build
npm run preview
```

`vite-plugin-pwa` génère le manifeste et le service worker à la compilation. L’interface est mise en cache pour les visites hors ligne ; l’installation nécessite HTTPS en production.

# Compo

PWA de gestion de matchs de football à 5, construite avec React, TypeScript et Vite.

## Démarrage

```sh
npm install
cp .env.example .env
npm run dev
```

## Invitations Supabase

1. Créez un projet Supabase et copiez son URL ainsi que sa clé publique `anon` dans `.env` (`VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`). La clé `service_role` ne doit jamais être utilisée dans le navigateur.
2. Exécutez [`supabase/schema.sql`](supabase/schema.sql) dans le SQL Editor du projet Supabase.
   Pour un projet déjà configuré, appliquez dans l’ordre les migrations qui ne sont pas encore présentes : [`20261019000100_organization_invitations.sql`](supabase/migrations/20261019000100_organization_invitations.sql), [`20261019000200_match_slots.sql`](supabase/migrations/20261019000200_match_slots.sql), [`20261019000300_match_attendees.sql`](supabase/migrations/20261019000300_match_attendees.sql), [`20261019000400_match_capacity.sql`](supabase/migrations/20261019000400_match_capacity.sql), [`20261019000500_match_creator_signup.sql`](supabase/migrations/20261019000500_match_creator_signup.sql), [`20261023000100_fix_join_organization_ambiguous_column.sql`](supabase/migrations/20261023000100_fix_join_organization_ambiguous_column.sql), [`20261023000200_leave_organization.sql`](supabase/migrations/20261023000200_leave_organization.sql), [`20261023000300_remove_organization_member.sql`](supabase/migrations/20261023000300_remove_organization_member.sql), [`20261023000400_transfer_organization_creator_on_leave.sql`](supabase/migrations/20261023000400_transfer_organization_creator_on_leave.sql), [`20261023000500_prevent_duplicate_organization_join.sql`](supabase/migrations/20261023000500_prevent_duplicate_organization_join.sql), puis [`20261023000600_unique_organization_names.sql`](supabase/migrations/20261023000600_unique_organization_names.sql).
   La migration des noms uniques échoue avec un message explicite si des organisations existantes ont déjà des noms identiques (sans tenir compte de la casse ni des espaces périphériques) ; renommez ces doublons avant de la relancer.
   Sans Supabase CLI, ouvrez **SQL Editor**, puis exécutez le contenu de chaque fichier de migration, dans cet ordre. L’exécution manuelle dans SQL Editor ne met pas à jour l’historique des migrations du CLI ; si vous reprenez ensuite `supabase db push`, vérifiez et réconciliez cet historique avant le déploiement.
   Pour les fiches joueur, appliquez ensuite [`20261023000700_create_players.sql`](supabase/migrations/20261023000700_create_players.sql). Cette migration crée une fiche pour chaque membre-joueur existant et installe les déclencheurs pour les nouvelles adhésions. Après les migrations du match en direct jusqu’à `20261023001100_allow_paused_match_actions.sql`, appliquez [`20261024000100_update_player_stats_on_match_finish.sql`](supabase/migrations/20261024000100_update_player_stats_on_match_finish.sql), [`20261024000200_match_man_of_the_match_vote.sql`](supabase/migrations/20261024000200_match_man_of_the_match_vote.sql), [`20261024000300_best_scorer_stats.sql`](supabase/migrations/20261024000300_best_scorer_stats.sql), puis [`20261024000400_match_motm_voting_deadline.sql`](supabase/migrations/20261024000400_match_motm_voting_deadline.sql) pour les statistiques de fin, le sondage de l’homme du match, le compteur de titres de meilleur buteur et la clôture automatique du vote.
   Enfin, exécutez [`20261025000200_match_guest_attendees.sql`](supabase/migrations/20261025000200_match_guest_attendees.sql), y compris après `schema.sql`, pour autoriser l’inscription d’invités par pseudo sans compte. Appliquez ensuite les migrations plus récentes dans l’ordre, dont [`20261214000100_persist_guest_players.sql`](supabase/migrations/20261214000100_persist_guest_players.sql), qui conserve la fiche statistique de chaque invité dans son club.
   Appliquez également toutes les migrations plus récentes dans l’ordre, notamment celles du vote invité et des distinctions : `schema.sql` seul ne les contient pas.
3. Dans Authentication > URL Configuration, définissez `Site URL` sur l’URL de production et ajoutez aux `Redirect URLs` les URL correspondant à chaque environnement : `http://127.0.0.1:5174/**` en local, les domaines exacts de préproduction et de production, ainsi que le motif de domaine de preview fourni par votre hébergeur. L’application transmet l’origine courante comme URL de retour OAuth ; si cette URL n’est pas autorisée par Supabase, celui-ci peut utiliser `Site URL` à la place. Gardez les motifs de preview aussi précis que possible.
4. Redémarrez Vite après toute modification de `.env`.
5. Pour les notifications push, appliquez aussi [`20261028000100_push_notifications.sql`](supabase/migrations/20261028000100_push_notifications.sql), puis ajoutez la clé publique VAPID à `VITE_WEB_PUSH_PUBLIC_KEY` dans `.env`. Générez une paire de clés avec `npx web-push generate-vapid-keys`, déployez la fonction avec `supabase functions deploy send-match-push`, puis configurez les secrets serveur :

   ```sh
   supabase secrets set VAPID_PUBLIC_KEY=<clé-publique> VAPID_PRIVATE_KEY=<clé-privée> VAPID_SUBJECT=mailto:admin@example.com
   ```

   La clé publique configurée côté client doit être identique à `VAPID_PUBLIC_KEY`. La clé privée ne doit jamais être ajoutée à `.env` avec un préfixe `VITE_`. Les utilisateurs activent ensuite les alertes dans l’onglet **Club**; l’autorisation du navigateur et HTTPS en production sont nécessaires.

Un organisateur connecté peut créer une organisation et partager son lien ou son code. Les invités doivent créer un compte ou se connecter avant de rejoindre. Les accès directs aux tables sont fermés par RLS ; les opérations passent par des fonctions RPC.

Les créneaux créés par un utilisateur connecté sont enregistrés dans Supabase et partagés avec les membres de son organisation. Leur capacité est configurable de 2 à 30 joueurs (10 par défaut). Les inscriptions des membres connectés sont également stockées dans Supabase et limitées à la capacité choisie. En mode démo, les matchs et inscriptions restent stockés localement. La PWA conserve son shell hors ligne, mais les opérations Supabase nécessitent une connexion.

Depuis la carte d’un match planifié disposant de places, un membre peut inscrire un joueur de l’effectif du club ou ajouter un invité. Le joueur du club reste lié à son compte et à ses statistiques. Pour cette inscription, appliquez la migration [`20261123000100_add_existing_player_to_match.sql`](supabase/migrations/20261123000100_add_existing_player_to_match.sql) avant de déployer le client.

Les invités enregistrés dans l’effectif sont également proposés dans « Joueur du club », avec la mention « Invité ». Leur inscription réutilise leur fiche et leurs statistiques, sans leur attribuer de compte. Appliquez [`20261215000100_add_club_guest_to_match.sql`](supabase/migrations/20261215000100_add_club_guest_to_match.sql) après la migration des invités persistants pour activer cette inscription.

## Navigation mobile

Un bandeau d’activation des notifications apparaît sur tous les onglets de l’espace connecté tant que cet appareil n’est pas abonné avec une autorisation valide. Il disparaît après l’activation et explique les blocages du navigateur ou une configuration Web Push manquante. Sur iPhone et iPad, ouvrez Compo depuis l’écran d’accueil pour activer les notifications.

L’espace connecté s’ouvre sur **Accueil**, avec le prochain match et le dernier résultat du club actif, puis les autres matchs à venir en liste. La création des matchs reste accessible depuis Accueil. **Club** s’ouvre sur l’effectif et regroupe l’accès aux discussions et l’historique des matchs terminés, du plus récent au plus ancien, sans dupliquer le calendrier à venir. Les non-lus des discussions restent signalés dans la navigation. **Profil** affiche la grande carte personnelle, la note globale actuelle et les statistiques existantes du club. Sur mobile et en PWA installée, la navigation reste fixée en bas de l’écran pendant le défilement, avec un espace réservé pour ne pas masquer le contenu. Les drawers s’affichent au-dessus du direct et s’arrêtent au-dessus de cette navigation : leurs dernières actions restent accessibles par défilement. Le choix des buteurs utilise des cartes carrées, avec la note au-dessus du nom comme sur le profil. En paysage, il couvre tout l’écran, navigation comprise, avec deux rangées de cinq joueurs pour un match à cinq contre cinq, sans défilement. Les grands carrés et leurs notes s’adaptent à la largeur et à la hauteur disponibles ; le bouton de fermeture permet de revenir au direct. Les cartes des autres pages restent inchangées. Changer d’onglet ou de section ferme les drawers ouverts et rétablit le défilement de la page ; les liens ciblant un match continuent d’ouvrir ses détails.

Le direct n’a plus d’onglet permanent : lancez un match depuis ses détails pour ouvrir `/app/matches/:matchId/live`. Un match en cours ou en pause reste accessible depuis l’accueil et le calendrier. En paysage, chaque score affiche « + Ajouter un but » pour ouvrir le choix du buteur de cette équipe, sans enregistrer de but avant sa sélection. Le score et l’historique sont actualisés dès la sélection du buteur, avant la réponse du serveur ; en cas d’échec, seul le but non enregistré est retiré et une erreur est affichée. L’annulation du but devient disponible après sa confirmation. Après sa clôture, le résumé s’ouvre dans Club. Les anciens liens de calendrier, d’effectif et de direct sont redirigés en conservant leur contexte.

Les joueurs sont représentés par une carte commune avec leur nom et leur note globale actuelle, y compris dans le vote public invité. Les cartes compactes ont toutes la même largeur et la même hauteur ; les noms longs sont limités à deux lignes, avec le nom complet conservé dans le texte accessible et l’infobulle. La grande carte du Profil est conservée. Les groupes de joueurs passent à la ligne lorsque l’espace manque, sans réduire les cartes. Dans les détails d’un match à venir, tous les inscrits figurent dans une seule liste : la croix sur leur carte permet de les retirer selon les droits existants, ou de se désister depuis sa propre carte. Les cartes d’équipe gardent un fond neutre avec seulement une bordure latérale rouge ou bleue ; la sélection est indiquée séparément sans recolorer le fond. Une note indisponible est affichée `—`, jamais inventée. L’interface utilise uniquement un thème sombre.

Pour les notes du vote invité, appliquez [`20261218000100_guest_match_player_ratings.sql`](supabase/migrations/20261218000100_guest_match_player_ratings.sql), après les migrations précédentes et avant de déployer le client. La nouvelle RPC expose seulement les identifiants et notes des participants au match terminé désigné par un lien de vote valide ; elle ne donne pas accès au reste de l’effectif ni aux statistiques détaillées. Un échec de chargement des notes est annoncé sans bloquer le vote.

Le scénario transactionnel associé s’exécute sur une base de test à jour avec :

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/guest_match_player_ratings.sql
```

## Composition automatique

Appliquez les migrations dans l'ordre jusqu'à `20261215000400_single_match_composition.sql`, avant de déployer le client. Si les migrations de composition précédentes sont déjà appliquées, seule cette dernière est nécessaire pour passer à la composition unique ; elle supprime le scrutin et conserve les équipes enregistrées.

Appliquez ensuite `20261215000500_regenerate_match_composition.sql` pour la régénération. Le bouton « Régénérer » n'apparaît que pour un match complet programmé et lorsqu'une autre répartition optimale existe selon les notes actuelles. Une simple inversion des couleurs ne compte pas comme une autre composition. Après confirmation, un membre du club peut remplacer la composition enregistrée, y compris les échanges manuels. Les modifications concurrentes sont détectées pour ne pas écraser une composition qui vient de changer.

Lorsqu'un match devient complet, le serveur enregistre une seule composition optimale d'après les notes globales du club, invités compris (51 pour une fiche absente). Les équipes ont des tailles identiques, à un joueur près ; pour les effectifs impairs, l'écart de moyennes est minimisé. La recherche par moitiés couvre les capacités de 2 à 30 joueurs. Les égalités sont départagées de façon déterministe selon les identifiants des inscrits.

La composition réutilise le bloc existant (colonnes rouge/bleue et cartes joueurs), sans alternative ni vote. Les échanges manuels restent disponibles. La composition enregistrée est conservée malgré les changements de notes et utilisée au lancement, même si un navigateur affiche encore une ancienne version.

Un changement d'inscrits invalide la composition ; elle est recalculée lorsque le match redevient complet. Les votes et les liens invités des distinctions de fin de match restent inchangés.

Les scénarios SQL peuvent être exécutés sur une base locale à jour avec `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/balanced_match_proposals.sql -f supabase/tests/match_composition.sql -f supabase/tests/regenerate_match_composition.sql`. Ils annulent leurs données de test.

## Stats des joueurs

Chaque joueur possède une fiche distincte par organisation. Elle est créée automatiquement lorsque l’adhésion est marquée comme joueur. Les fiches existantes sont créées lors de l’application de la migration `20261023000700_create_players.sql`.

Le roster affiche la note globale (initialisée à 51) et les compteurs de matchs joués, victoires, nuls, défaites, homme du match, meilleur buteur, meilleur défenseur, meilleur gardien et buts. Les invités ajoutés à un match apparaissent aussi dans l’effectif avec le badge « Invité » ; un même nom dans le même club retrouve la même fiche aux matchs suivants. À la fin d’un match, les compteurs de matchs, résultats, buts et titres de meilleur buteur sont actualisés ; tous les meilleurs buteurs ex æquo obtiennent un titre, sauf si le match n’a aucun but.

Les participants, invités compris, peuvent voter séparément pour l’homme du match, le meilleur défenseur et le meilleur gardien, puis pour les distinctions humoristiques du plus gros boucher et du joueur ayant raté le plus d’occasions. Un sélecteur affiche un seul vote à la fois, sans modifier les choix précédents. Le joueur en tête est indiqué provisoirement ; les votes restent modifiables jusqu’à la clôture. Chaque vote se clôt lorsque tous les participants ont voté, dès que le premier ne peut plus être rejoint par les votes restants, ou après 48 heures si au moins trois votes sont enregistrés. Les votes sont alors figés. La clôture est évaluée lors de la consultation ou d’un vote. Les égalités sont récompensées. Seuls les titres de meilleur défenseur et de meilleur gardien alimentent les statistiques : chacun contribue jusqu’à 3 points à la note globale selon la proportion de matchs joués où le joueur a obtenu ce titre. Les deux catégories humoristiques n’affectent pas la note. Les statistiques des invités sont conservées dans le club et mises à jour comme celles des autres joueurs.

Pour ces distinctions et la clôture anticipée de l’homme du match, appliquez les migrations existantes jusqu’à [`20261116000400_fix_early_motm_completion.sql`](supabase/migrations/20261116000400_fix_early_motm_completion.sql) avant de déployer le client.

## Production

```sh
npm run build
npm run preview
```

Sur Vercel, [`vercel.json`](vercel.json) réécrit `/vote`, `/app/:path*` et `/oauth/:path*` vers `/index.html`. Le lien de vote invité `/vote?token=…` doit fonctionner dès la première visite, sans connexion ni service worker déjà installé. Toute nouvelle route accessible directement doit également être couverte par une réécriture. Redéployez l’application après une modification de cette configuration.

`vite-plugin-pwa` génère le manifeste et le service worker à la compilation. L’installation en production nécessite HTTPS.
