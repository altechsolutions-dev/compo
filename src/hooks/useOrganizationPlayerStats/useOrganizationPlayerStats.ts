import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase/supabase";
import type { OrganizationPlayerStats } from "../../types";

type StatsResult = {
  key: string;
  organizationId: string;
  stats: OrganizationPlayerStats[];
  notice: string;
};

const emptyStats: OrganizationPlayerStats[] = [];

export function useOrganizationPlayerStats(organizationId: string | null, refreshKey: string) {
  const [result, setResult] = useState<StatsResult | null>(null);
  const key = `${organizationId}:${refreshKey}`;
  useEffect(() => {
    const client = supabase;
    if (!client || !organizationId) return;
    let active = true;
    void client.from("players")
      .select("user_id, overall_rating, matches_played, wins, draws, losses, man_of_the_match_count, best_scorer_count, best_defender_count, best_goalkeeper_count, goals")
      .eq("organization_id", organizationId)
      .then(({ data, error }) => {
        if (!active) return;
        setResult({
          key,
          organizationId,
          stats: error ? [] : (data ?? []) as OrganizationPlayerStats[],
          notice: error ? `Impossible de charger les statistiques des joueurs : ${error.message}` : "",
        });
      });
    return () => { active = false; };
  }, [organizationId, key]);

  const current = result?.organizationId === organizationId ? result : null;
  return {
    playerStats: current?.stats ?? emptyStats,
    playerStatsNotice: current?.notice ?? "",
    isLoadingPlayerStats: Boolean(supabase && organizationId && result?.key !== key),
  };
}
