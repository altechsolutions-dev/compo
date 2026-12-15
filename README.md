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

## Compositions et vote avant le match

Appliquez les migrations `20261215000200_match_composition_votes.sql` puis `20261215000300_club_player_composition_votes.sql` après les migrations existantes, avant de déployer le client.
Lorsqu'un match devient complet, le serveur enregistre une ou deux compositions optimales d'après les notes globales du club, invités compris (51 pour une fiche absente). Les équipes ont des tailles identiques, à un joueur près ; pour les effectifs impairs, l'écart de moyennes est minimisé. Les notes sont figées pour ce scrutin.

La recherche par moitiés couvre les capacités de 2 à 30 joueurs. La première solution est déterministe selon les identifiants des inscrits. La seconde, si elle existe, conserve le même équilibre optimal et maximise les changements de coéquipiers, sans compter une simple inversion des couleurs comme une autre proposition.

Les propositions remplacent le bloc de composition et réutilisent son design (colonnes rouge/bleue et cartes joueurs), sans dupliquer la composition retenue en dessous. La première composition est retenue par défaut, sans vote automatique. Seuls les joueurs du club disposant d'un compte et inscrits au match votent ; leurs votes sont modifiables jusqu'au lancement. La seconde n'est retenue qu'avec strictement plus de la moitié de ces joueurs, abstentions comprises dans le dénominateur (par exemple 5 voix pour 9 joueurs du club inscrits et un invité). Les invités participent aux compositions mais pas au scrutin ni au calcul de cette majorité. Le serveur impose la composition retenue au lancement, même si le navigateur n'a pas encore reçu le dernier vote.

Aucun lien invité n'est proposé pour ce vote ; la migration supprime les anciens liens de composition et leurs accès serveur. Les liens invités des distinctions de fin de match restent inchangés. Un changement d'inscrits supprime les propositions et les votes ; une nouvelle génération a lieu lorsque le match redevient complet. Un échange manuel conserve la composition choisie et clôture le vote. Les compositions manuelles déjà enregistrées avant la migration sont conservées.

Les scénarios SQL peuvent être exécutés sur une base locale à jour avec `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/balanced_match_proposals.sql -f supabase/tests/match_composition_votes.sql`. Ils annulent leurs données de test.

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
