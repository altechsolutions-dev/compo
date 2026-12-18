import { useContext } from "react";
import { PlayerRatingsContext } from "./PlayerRatingsContext";
import "./PlayerCard.css";

export function PlayerCard({
  playerId,
  name,
  large = false,
  rating,
}: {
  playerId: string;
  name: string;
  large?: boolean;
  rating?: number;
}) {
  const ratings = useContext(PlayerRatingsContext);
  return (
    <span className={`player-card${large ? " player-card--large" : ""}`}>
      <span className="player-card__rating" aria-label={`Note globale : ${rating ?? ratings[playerId] ?? "indisponible"}`}>
        {rating ?? ratings[playerId] ?? "—"}
      </span>
      <span className="player-card__name" title={name}>{name}</span>
    </span>
  );
}
