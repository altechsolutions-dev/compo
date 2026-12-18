import { Link, useSearchParams, useOutletContext } from "react-router-dom";
import { MatchesPage } from "../MatchesPage/MatchesPage";
import { OrganizationPage } from "../OrganizationPage/OrganizationPage";
import type { WorkspaceRouteContext } from "../WorkspaceLayout/WorkspaceRouteContext";

export function ClubPage() {
  const [params, setParams] = useSearchParams();
  const context = useOutletContext<WorkspaceRouteContext>();
  const roster = params.get("section") === "players" && !params.has("match");
  return (
    <>
      <div className="club-toolbar">
        <div role="group" aria-label="Espace club" className="flex gap-2">
          <button type="button" aria-pressed={!roster} onClick={() => setParams((previous) => {
            const next = new URLSearchParams(previous);
            next.delete("section");
            return next;
          })}>Matchs</button>
          <button type="button" aria-pressed={roster} onClick={() => setParams((previous) => {
            const next = new URLSearchParams(previous);
            next.set("section", "players");
            next.delete("match");
            return next;
          })}>Effectif</button>
        </div>
        <Link to="/app/discussions">
          Discussions{context.unreadDiscussionCount ? ` (${context.unreadDiscussionCount} non lus)` : ""}
        </Link>
      </div>
      {!roster && context.playerStatsNotice && <p role="alert" className="my-4 text-sm">{context.playerStatsNotice}</p>}
      {roster ? <OrganizationPage /> : <MatchesPage />}
    </>
  );
}
