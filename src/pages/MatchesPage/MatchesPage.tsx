import { useEffect, useRef } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { DashboardHero } from "../../components/DashboardHero/DashboardHero";
import { FinishedMatchCard } from "../../components/MatchList/MatchList";
import { OrganizationRequired } from "../../components/OrganizationRequired/OrganizationRequired";
import type { WorkspaceRouteContext } from "../WorkspaceLayout/WorkspaceRouteContext";

export function MatchesPage() {
  const [params] = useSearchParams();
  const openedMatch = useRef("");
  const matchId = params.get("match");
  const c = useOutletContext<WorkspaceRouteContext>();
  const onOpenMatch = c.onOpenMatch;
  const linkedMatchExists = Boolean(matchId && c.allMatches.some((match) => match.id === matchId));
  useEffect(() => {
    if (!matchId || !linkedMatchExists || openedMatch.current === matchId) return;
    openedMatch.current = matchId;
    onOpenMatch(matchId);
  }, [matchId, linkedMatchExists, onOpenMatch]);

  if (c.isLoadingOrganizations) return <p role="status">Chargement de votre club…</p>;
  if (!c.organizationId && !c.organization.trim()) {
    return <OrganizationRequired onJoinWithCode={c.onJoinWithCode} />;
  }
  const matches = c.allMatches
    .filter((match) => match.status === "finished")
    .sort((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`));
  return (
    <>
      <DashboardHero organization={c.organization} matchCount={matches.length} activeView="history" onCreateMatch={c.onCreateMatch} />
      {c.isLoadingMatches ? <p role="status">Chargement des matchs…</p> : (
        <div className="py-6">
          {matchId && !linkedMatchExists && !c.matchNotice && <p role="alert">Ce match n’est pas disponible dans ce club.</p>}
          {c.matchNotice && <p role="alert" className="my-4 text-sm">{c.matchNotice}</p>}
          <section aria-label="Historique des matchs">
            {matches.length ? (
              <div className="grid grid-cols-3 gap-3.5 max-[900px]:grid-cols-2 max-[600px]:grid-cols-1">
                {matches.map((match) => (
                  <FinishedMatchCard key={match.id} match={match} onOpen={() => c.onOpenMatch(match.id)} />
                ))}
              </div>
            ) : (
              <p className="py-6 text-sm text-(--text-secondary)">Aucun match terminé pour le moment.</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}
