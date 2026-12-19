import { Drawer } from "../../components/Drawer/Drawer";
import { renderMatchDetailsContent } from "../../components/MatchDetails/matchDetailsContent";
import type {
  GuestMatchVoteLink,
  MatchManOfTheMatchPoll,
  MatchSlot,
} from "../../types";
import "./MatchDrawerContainer.css";

export type MatchDrawerContainerProps = {
  match?: MatchSlot;
  mounted: boolean;
  open: boolean;
  notice?: string;
  currentAttendeeId: string;
  isRegistering: boolean;
  playerNames: Record<string, string>;
  composeTeams: (attendeeIds: string[]) => [string[], string[]];
  onClose: () => void;
  onRegister: (matchId: string) => void;
  canManageAttendees?: boolean;
  onRemoveAttendee?: (matchId: string, attendeeId: string) => void;
  onCancelMatch?: (matchId: string) => void;
  onStartMatch: (matchId: string, teams: [string[], string[]]) => void;
  onSaveScheduledMatchTeams?: (
    matchId: string,
    teams: [string[], string[]],
  ) => Promise<boolean>;
  onRecordGoal: (matchId: string, scorerId: string) => void;
  manOfTheMatchPoll: MatchManOfTheMatchPoll | null;
  manOfTheMatchPollLoading: boolean;
  manOfTheMatchVoteSaving: boolean;
  manOfTheMatchVoteError: string;
  onVoteForManOfTheMatch: (candidateId: string) => void;
  guestVoteLinks: GuestMatchVoteLink[];
  guestVoteLinksError: string;
  canManageGuestVoteLinks: boolean;
  onGenerateGuestVoteLinks: (matchId: string) => void;
};

export function MatchDrawerContainer({
  match,
  mounted,
  open,
  notice,
  currentAttendeeId,
  isRegistering,
  playerNames,
  composeTeams,
  onClose,
  onRegister,
  canManageAttendees = false,
  onRemoveAttendee,
  onCancelMatch,
  onStartMatch,
  onSaveScheduledMatchTeams,
  onRecordGoal,
  manOfTheMatchPoll,
  manOfTheMatchPollLoading,
  manOfTheMatchVoteSaving,
  manOfTheMatchVoteError,
  onVoteForManOfTheMatch,
  guestVoteLinks,
  guestVoteLinksError,
  canManageGuestVoteLinks,
  onGenerateGuestVoteLinks,
}: MatchDrawerContainerProps) {
  if (!match) return null;

  const isFull = match.attendees.length >= match.maxPlayers;
  const teams =
    match.teams ?? (isFull ? composeTeams(match.attendees) : undefined);

  return (
    <div className="match-drawer-container">
      <Drawer
        mounted={mounted}
        open={open}
        onClose={onClose}
        labelledBy="match-drawer-title"
        panelClassName="h-full w-full max-w-320 overflow-y-auto border-l border-(--line) bg-(--bg-main) p-8 text-(--text-primary) shadow-[-18px_0_48px_#0005] max-[600px]:max-w-full max-[600px]:border-l-0 max-[600px]:p-5 [&>h2]:mb-2.25"
      >
        {notice && <p role="alert" className="mb-4 text-sm text-(--text-secondary)">{notice}</p>}
        {renderMatchDetailsContent({
          match,
          isFull,
          isRegistered: match.attendees.includes(currentAttendeeId),
          isRegistering,
          currentAttendeeId,
          teams,
          playerNames,
          onClose,
          onRegister: () => onRegister(match.id),
          canManageAttendees,
          onRemoveAttendee: onRemoveAttendee
            ? (attendeeId) => onRemoveAttendee(match.id, attendeeId)
            : undefined,
          canCancel: match.createdBy === currentAttendeeId,
          onCancelMatch: onCancelMatch
            ? () => onCancelMatch(match.id)
            : undefined,
          onSaveTeams: onSaveScheduledMatchTeams
            ? (nextTeams) => onSaveScheduledMatchTeams(match.id, nextTeams)
            : undefined,
          onStartMatch: (nextTeams) => onStartMatch(match.id, nextTeams),
          onRecordGoal: (scorerId) => onRecordGoal(match.id, scorerId),
          manOfTheMatchPoll,
          manOfTheMatchPollLoading,
          manOfTheMatchVoteSaving,
          manOfTheMatchVoteError,
          onVoteForManOfTheMatch,
          guestVoteLinks,
          guestVoteLinksError,
          canManageGuestVoteLinks,
          onGenerateGuestVoteLinks: () => onGenerateGuestVoteLinks(match.id),
        })}
      </Drawer>
    </div>
  );
}
