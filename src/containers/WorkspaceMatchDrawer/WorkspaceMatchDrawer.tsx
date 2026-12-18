import { MatchDrawerContainer } from "../MatchDrawerContainer/MatchDrawerContainer";
import type { WorkspaceRouteContext } from "../../pages/WorkspaceLayout/WorkspaceRouteContext";

export function WorkspaceMatchDrawer({ context: c }: { context: WorkspaceRouteContext }) {
  const canManage = c.isOrganizationOwner || c.drawerMatch?.createdBy === c.currentAttendeeId;
  return <MatchDrawerContainer
    match={c.drawerMatch}
    mounted={c.drawerMounted}
    open={c.drawerOpen}
    notice={c.matchNotice}
    currentAttendeeId={c.currentAttendeeId}
    isRegistering={c.matchRegistering}
    playerNames={c.playerNames}
    composeTeams={c.composeTeams}
    onClose={c.onCloseDrawer}
    onRegister={c.onRegisterForMatch}
    canManageAttendees={canManage}
    onRemoveAttendee={c.onRemoveAttendeeFromMatch}
    onCancelMatch={c.onCancelMatch}
    onStartMatch={c.onStartMatch}
    onSaveScheduledMatchTeams={c.onSaveScheduledMatchTeams}
    onRecordGoal={c.onRecordGoal}
    manOfTheMatchPoll={c.manOfTheMatchPoll}
    manOfTheMatchPollLoading={c.manOfTheMatchPollLoading}
    manOfTheMatchVoteSaving={c.manOfTheMatchVoteSaving}
    manOfTheMatchVoteError={c.manOfTheMatchVoteError}
    onVoteForManOfTheMatch={c.onVoteForManOfTheMatch}
    guestVoteLinks={c.guestVoteLinks}
    guestVoteLinksError={c.guestVoteLinksError}
    canManageGuestVoteLinks={canManage}
    onGenerateGuestVoteLinks={c.onGenerateGuestVoteLinks}
  />;
}
