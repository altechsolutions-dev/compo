import type { OrganizationPlayerStats } from "../../types";
import "./PlayerCard.css";

export function PlayerStatistics({ stats }: { stats?: OrganizationPlayerStats }) {
  const values = [
    ["Matchs joués", stats?.matches_played],
    ["Victoires", stats?.wins],
    ["Nuls", stats?.draws],
    ["Défaites", stats?.losses],
    ["Buts", stats?.goals],
    ["Homme du match", stats?.man_of_the_match_count],
    ["Meilleur buteur", stats?.best_scorer_count],
    ["Meilleur défenseur", stats?.best_defender_count],
    ["Meilleur gardien", stats?.best_goalkeeper_count],
  ] as const;
  return (
    <dl className="player-statistics">
      {values.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
