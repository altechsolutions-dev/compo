import { X } from "lucide-react";
import type { MatchSlot } from "../../types";
import { PlayerCard } from "../PlayerCard/PlayerCard";

type MatchAttendeeListProps = {
  match: MatchSlot;
  playerNames: Record<string, string>;
  currentAttendeeId?: string;
  canManageAttendees: boolean;
  isRegistering: boolean;
  onRemoveAttendee?: (attendeeId: string) => void;
};

export function MatchAttendeeList({
  match,
  playerNames,
  currentAttendeeId,
  canManageAttendees,
  isRegistering,
  onRemoveAttendee,
}: MatchAttendeeListProps) {
  const isScheduled = !match.status || match.status === "scheduled";

  return (
    <ul
      aria-label="Joueurs inscrits"
      className="m-0 mt-3 flex list-none flex-wrap items-center gap-2 p-0"
    >
      {match.attendees.map((id) => {
        const name = match.attendeeNames?.[id] ?? playerNames[id] ?? "Joueur";
        const canRemove =
          isScheduled &&
          (canManageAttendees || id === currentAttendeeId);
        const removeLabel = canManageAttendees
          ? `Retirer ${name} du match`
          : "Me désister";
        return (
          <li key={id}>
            <PlayerCard
              playerId={id}
              name={name}
              action={canRemove && onRemoveAttendee ? (
                <button
                  aria-label={removeLabel}
                  className="grid h-9 w-6 cursor-pointer place-items-center rounded border-0 bg-transparent text-(--text-secondary) hover:bg-(--team-a-red)/10 hover:text-(--team-a-red) disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isRegistering}
                  onClick={() => onRemoveAttendee(id)}
                  title={removeLabel}
                  type="button"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : undefined}
            />
          </li>
        );
      })}
    </ul>
  );
}
