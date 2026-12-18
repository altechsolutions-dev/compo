import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase/supabase";

type RatingsResult = { token: string; ratings: Record<string, number>; error: string };
const emptyRatings: Record<string, number> = {};

export function useGuestPlayerRatings(token: string) {
  const [result, setResult] = useState<RatingsResult | null>(null);
  useEffect(() => {
    if (!supabase || !token) return;
    let active = true;
    void supabase.rpc("get_guest_match_player_ratings", { p_token: token }).then(({ data, error }) => {
      if (!active) return;
      const rows = (data ?? []) as { user_id: string; overall_rating: number | null }[];
      setResult({
        token,
        ratings: error ? {} : Object.fromEntries(rows.flatMap((row) =>
          typeof row.overall_rating === "number" ? [[row.user_id, row.overall_rating]] : [],
        )),
        error: error ? `Impossible de charger les notes des joueurs : ${error.message}` : "",
      });
    });
    return () => { active = false; };
  }, [token]);
  return {
    playerRatings: result?.token === token ? result.ratings : emptyRatings,
    ratingsError: result?.token === token ? result.error : "",
  };
}
