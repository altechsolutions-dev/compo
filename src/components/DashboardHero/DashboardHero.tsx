import { Plus } from "lucide-react";
import "./DashboardHero.css";

export type DashboardView = "home" | "profile" | "matches" | "live" | "discussions" | "organization";

export type DashboardHeroProps = {
  organization: string;
  matchCount: number;
  activeView: DashboardView | "history";
  onCreateMatch: () => void;
};

export function DashboardHero({
  organization,
  matchCount,
  activeView,
  onCreateMatch,
}: DashboardHeroProps) {
  const title = activeView === "home" ? "Bienvenue au club."
    : activeView === "history" ? "L’historique du club"
    : activeView === "matches" ? "Les matchs du club"
    : activeView === "organization" ? "L’effectif du club" : "Le match. En direct.";
  return (
    <section className="dashboard-hero flex items-center justify-between border-b border-(--line)">
      <div>
        <p className="mb-4 flex items-center gap-2 text-[10px] font-bold tracking-[1.7px] text-(--muted) max-[680px]:text-[9px]">
          <span className="size-1.5 rounded-full bg-(--status-success)" />
          {organization.toUpperCase()} · {matchCount} MATCH
          {matchCount === 1 ? "" : "S"}
          {activeView === "history"
            ? ` TERMINÉ${matchCount === 1 ? "" : "S"}`
            : " AU PROGRAMME"}
        </p>
        <h1 className="m-0 font-sans font-bold">{title}</h1>
      </div>
      {(activeView === "matches" || activeView === "home") && (
        <button
          className="inline-flex min-h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border-0 bg-(--team-b-blue) px-5 text-sm font-bold text-(--bg-main) transition duration-150 hover:-translate-y-px hover:brightness-110 max-[680px]:size-11 max-[680px]:min-w-11 max-[680px]:self-end max-[680px]:p-0 [&>svg]:max-[680px]:shrink-0 [&>span]:max-[680px]:sr-only"
          onClick={onCreateMatch}
          type="button"
        >
          <Plus size={18} /> <span>Créer un match</span>
        </button>
      )}
    </section>
  );
}
