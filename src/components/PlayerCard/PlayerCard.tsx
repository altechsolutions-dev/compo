import { useContext, type ReactNode } from "react";
import { PlayerRatingsContext } from "./PlayerRatingsContext";
import "./PlayerCard.css";

export function PlayerCard({
  playerId,
  name,
  large = false,
  square = false,
  rating,
  action,
}: {
  playerId: string;
  name: string;
  large?: boolean;
  square?: boolean;
  rating?: number | null;
  action?: ReactNode;
}) {
  const ratings = useContext(PlayerRatingsContext);
  const resolvedRating = rating !== undefined
    ? rating
    : ratings[playerId];
  return (
    <span className={`player-card${large ? " player-card--large" : square ? " player-card--square" : ""}${action ? " player-card--actionable" : ""}`}>
      <span className="player-card__rating" aria-label={`Note globale : ${typeof resolvedRating === "number" ? resolvedRating : "indisponible"}`}>
        {typeof resolvedRating === "number" ? resolvedRating : "-"}
      </span>
      <span className="player-card__name" title={name}>{name}</span>
      {action && <span className="player-card__action">{action}</span>}
    </span>
  );
}
