import { useOutletContext } from "react-router-dom";
import { DashboardHero } from "../../components/DashboardHero/DashboardHero";
import { MatchCard } from "../../components/MatchCard/MatchCard";
import { FinishedMatchCard } from "../../components/MatchList/MatchList";
import { OrganizationRequired } from "../../components/OrganizationRequired/OrganizationRequired";
import { formatMatchDate } from "../../helpers/formatMatchDate/formatMatchDate";
import type { WorkspaceRouteContext } from "../WorkspaceLayout/WorkspaceRouteContext";
import { selectHomeMatches } from "../../lib/selectHomeMatches/selectHomeMatches";

export function HomePage() {
  const context = useOutletContext<WorkspaceRouteContext>();
  const { next, following, latest, active } = selectHomeMatches(context.allMatches);
  if (context.isLoadingOrganizations) return <p role="status">Chargement de votre club…</p>;
  if (!context.organizationId && !context.organization.trim()) {
    return <OrganizationRequired onJoinWithCode={context.onJoinWithCode} />;
  }
  return (
    <>
      <DashboardHero organization={context.organization} matchCount={context.matchCount} activeView="home" onCreateMatch={context.onCreateMatch} />
      {context.matchNotice && <p role="alert" className="my-4 text-sm">{context.matchNotice}</p>}
      {context.isLoadingMatches ? <p role="status">Chargement des matchs…</p> : (
        <div className="home-matches">
          {active.length > 0 && <section className="home-live" aria-label="Matchs en cours">
            {active.map((match) => <button key={match.id} type="button" onClick={() => context.onOpenMatch(match.id)}>
              <span>{match.status === "paused" ? "En pause" : "En direct"} · {match.venue}</span>
              <span>Rejoindre le match →</span>
            </button>)}
          </section>}
          <div className="home-featured">
            <section aria-labelledby="next-match-title">
              <h2 id="next-match-title">Prochain match</h2>
              {next ? <MatchCard
                match={next}
                showAttendeePreview={false}
                isSelected={false}
                currentAttendeeId={context.currentAttendeeId}
                canManageAttendees={context.isOrganizationOwner || next.createdBy === context.currentAttendeeId}
                matchRegistering={context.matchRegistering}
                playerNames={context.playerNames}
                members={context.members}
                onOpen={() => context.onOpenMatch(next.id)}
                onOpenDiscussion={() => context.onOpenDiscussion(next.id)}
                onRegister={() => context.onRegisterForMatch(next.id)}
                onAddPlayer={(id) => context.onAddPlayerToMatch(next.id, id)}
                onAddGuest={(name) => context.onAddGuestToMatch(next.id, name)}
                onEdit={() => context.onEditMatch(next)}
              /> : <p className="home-empty">Aucun prochain match prévu.</p>}
            </section>
            <section aria-labelledby="latest-match-title">
              <h2 id="latest-match-title">Dernier résultat</h2>
              {latest ? <FinishedMatchCard match={latest} onOpen={() => context.onOpenMatch(latest.id)} /> :
                <p className="home-empty">Aucun match terminé pour le moment.</p>}
            </section>
          </div>
          <section aria-labelledby="following-matches-title">
            <h2 id="following-matches-title">Les matchs suivants</h2>
            {following.length ? <ul className="home-following">
              {following.map((match) => <li key={match.id}>
                <button type="button" onClick={() => context.onOpenMatch(match.id)}>
                  <span><strong>{match.venue}</strong><span>{formatMatchDate(match.date)} · {match.time}</span></span>
                  <span>{match.attendees.length}/{match.maxPlayers} inscrits <span aria-hidden="true">→</span></span>
                </button>
              </li>)}
            </ul> : <p className="text-sm text-(--text-secondary)">Pas d’autre match à venir.</p>}
          </section>
        </div>
      )}
    </>
  );
}
