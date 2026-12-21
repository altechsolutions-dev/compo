import { useOutletContext } from "react-router-dom";
import { PlayerCard } from "../../components/PlayerCard/PlayerCard";
import { PlayerStatistics } from "../../components/PlayerCard/PlayerStatistics";
import { OrganizationRequired } from "../../components/OrganizationRequired/OrganizationRequired";
import type { WorkspaceRouteContext } from "../WorkspaceLayout/WorkspaceRouteContext";
import { playerOverallRating } from "../../lib/playerRating/playerOverallRating";

export function ProfilePage() {
  const context = useOutletContext<WorkspaceRouteContext>();
  const member = context.members.find((item) => item.user_id === context.currentAttendeeId);
  const stats = context.playerStats.find((item) => item.user_id === context.currentAttendeeId);
  if (context.isLoadingOrganizations) return <p role="status">Chargement de votre club…</p>;
  if (!context.organizationId && !context.organization.trim()) {
    return <OrganizationRequired onJoinWithCode={context.onJoinWithCode} />;
  }
  return (
    <section className="py-6 sm:py-10" aria-labelledby="profile-title">
      <header className="mb-6">
        <p className="text-sm text-(--text-secondary)">{context.organization}</p>
        <h1 className="text-2xl font-bold" id="profile-title">Mon profil</h1>
      </header>
      {context.playerStatsNotice && <p role="alert">{context.playerStatsNotice}</p>}
      {context.isLoadingPlayerStats ? <p role="status">Chargement de votre fiche…</p> : member ? (
        <>
          <PlayerCard playerId={member.user_id} name={member.display_name} rating={playerOverallRating(stats)} large />
          <h2 className="mt-8 text-lg font-semibold">Mes statistiques</h2>
          <PlayerStatistics stats={stats} />
          {!stats && context.isSynchronized && !context.playerStatsNotice && (
            <p className="text-sm text-(--text-secondary)">Votre fiche statistique n’est pas encore disponible dans ce club.</p>
          )}
        </>
      ) : <p className="text-sm text-(--text-secondary)">Vous n’avez pas de fiche joueur dans ce club.</p>}
    </section>
  );
}
