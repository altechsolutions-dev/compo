import { useEffect, useRef } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { DashboardHero } from "../../components/DashboardHero/DashboardHero";
import { MatchList } from "../../components/MatchList/MatchList";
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
  const matches = [...c.matches].sort((a, b) => c.matchFilter === "finished"
    ? `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`)
    : `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
  return (
    <>
      <DashboardHero organization={c.organization} matchCount={c.matchCount} activeView="matches" onCreateMatch={c.onCreateMatch} />
      {c.isLoadingMatches ? <p role="status">Chargement des matchs…</p> : (
        <div className="py-6">
          {matchId && !linkedMatchExists && !c.matchNotice && <p role="alert">Ce match n’est pas disponible dans ce club.</p>}
          <MatchList
            matches={matches}
            totalMatchCount={c.matchFilter === "finished" ? c.allMatches.filter((match) => match.status === "finished").length : c.matchCount}
            selectedMatchId={c.selectedMatchId}
            currentAttendeeId={c.currentAttendeeId}
            canManageAttendees={c.isOrganizationOwner}
            matchRegistering={c.matchRegistering}
            playerNames={c.playerNames}
            members={c.members}
            filter={c.matchFilter}
            notice={c.matchNotice}
            onFilterChange={c.onFilterChange}
            onOpenMatch={c.onOpenMatch}
            onOpenDiscussion={c.onOpenDiscussion}
            onRegister={c.onRegisterForMatch}
            onAddPlayer={c.onAddPlayerToMatch}
            onAddGuest={c.onAddGuestToMatch}
            onEditMatch={c.onEditMatch}
          />
        </div>
      )}
    </>
  );
}
