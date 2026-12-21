import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OrganizationRoster } from "./OrganizationRoster";
import type { OrganizationMember, OrganizationPlayerStats } from "../../types";

const members: OrganizationMember[] = [
  { user_id: "player-1", display_name: "Alex Martin", role: "owner" },
  { user_id: "player-2", display_name: "Sam Lee", role: "member" },
];

const playerStats: OrganizationPlayerStats[] = [
  {
    user_id: "player-1",
    overall_rating: 82,
    matches_played: 12,
    wins: 8,
    draws: 2,
    losses: 2,
    man_of_the_match_count: 3,
    best_scorer_count: 2,
    best_defender_count: 1,
    best_goalkeeper_count: 0,
    goals: 5,
  },
];

describe("OrganizationRoster", () => {
  it("affiche un tiret pour un joueur sans match joué", () => {
    render(
      <OrganizationRoster
        organization="Les Panthères"
        members={members}
        playerStats={[
          playerStats[0],
          {
            ...playerStats[0],
            user_id: "player-2",
            overall_rating: 51,
            matches_played: 0,
          },
        ]}
        playerStatsNotice=""
        currentUserId="player-1"
        canInvite
        canLeave={false}
        isCurrentUserOwner
        isLeaving={false}
        leaveNotice=""
        canManageMembers={false}
        removingMemberId={null}
        removeMemberNotice=""
        onInvite={vi.fn()}
        onLeave={vi.fn().mockResolvedValue(true)}
        onRemoveMember={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getByLabelText("Note globale : indisponible")).toHaveTextContent("-");
  });

  it("affiche la note des joueurs et révèle leurs statistiques dans le drawer", async () => {
    render(
      <OrganizationRoster
        organization="Les Panthères"
        members={members}
        playerStats={playerStats}
        playerStatsNotice=""
        currentUserId="player-1"
        canInvite
        canLeave={false}
        isCurrentUserOwner
        isLeaving={false}
        leaveNotice=""
        canManageMembers={false}
        removingMemberId={null}
        removeMemberNotice=""
        onInvite={vi.fn()}
        onLeave={vi.fn().mockResolvedValue(true)}
        onRemoveMember={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getByLabelText("Effectif du club")).toBeInTheDocument();
    expect(screen.getByText("Alex Martin")).toBeInTheDocument();
    expect(screen.getByText("Vous")).toBeInTheDocument();
    expect(screen.getByText("82")).toBeInTheDocument();
    expect(screen.queryByText("Matchs joués")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Alex Martin/ }));

    expect(
      await screen.findByRole("dialog", { name: "Alex Martin" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("82")).toHaveLength(2);
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("8")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Meilleur buteur")).toBeInTheDocument();
    expect(screen.getByText("Buts")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
  });

  it("affiche le badge invité et conserve ses statistiques dans sa fiche", async () => {
    const guest = {
      user_id: "guest-1",
      display_name: "Invité Paul",
      role: "member" as const,
      is_guest: true,
    };
    render(
      <OrganizationRoster
        organization="Les Panthères"
        members={[...members, guest]}
        playerStats={[
          ...playerStats,
          {
            user_id: guest.user_id,
            overall_rating: 57,
            matches_played: 2,
            wins: 1,
            draws: 0,
            losses: 1,
            man_of_the_match_count: 0,
            best_scorer_count: 0,
            best_defender_count: 0,
            best_goalkeeper_count: 0,
            goals: 3,
          },
        ]}
        playerStatsNotice=""
        canInvite
        canLeave={false}
        isCurrentUserOwner
        isLeaving={false}
        leaveNotice=""
        canManageMembers
        removingMemberId={null}
        removeMemberNotice=""
        onInvite={vi.fn()}
        onLeave={vi.fn().mockResolvedValue(true)}
        onRemoveMember={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(
      screen.getByRole("button", { name: /Invité Paul.*Invité/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Invité Paul/ }));

    expect(
      await screen.findByRole("dialog", { name: "Invité Paul" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Invité").length).toBeGreaterThan(0);
    expect(screen.getAllByText("57")).toHaveLength(2);
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Retirer ce membre" }),
    ).not.toBeInTheDocument();
  });

  it("signale un effectif vide et permet de déclencher une invitation", () => {
    const onInvite = vi.fn();
    render(
      <OrganizationRoster
        organization="Les Panthères"
        members={[]}
        playerStats={[]}
        playerStatsNotice=""
        canInvite
        canLeave={false}
        isCurrentUserOwner={false}
        isLeaving={false}
        leaveNotice=""
        canManageMembers={false}
        removingMemberId={null}
        removeMemberNotice=""
        onInvite={onInvite}
        onLeave={vi.fn().mockResolvedValue(true)}
        onRemoveMember={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(
      screen.getByText("Aucun joueur dans ce club pour le moment."),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Inviter des joueurs" }),
    );
    expect(onInvite).toHaveBeenCalledOnce();
  });

  it("affiche le départ dans la fiche et demande une confirmation", async () => {
    const onLeave = vi.fn().mockResolvedValue(true);
    render(
      <OrganizationRoster
        organization="Les Panthères"
        members={members}
        playerStats={playerStats}
        playerStatsNotice=""
        currentUserId="player-1"
        canInvite
        canLeave
        isCurrentUserOwner
        isLeaving={false}
        leaveNotice=""
        canManageMembers
        removingMemberId={null}
        removeMemberNotice=""
        onInvite={vi.fn()}
        onLeave={onLeave}
        onRemoveMember={vi.fn().mockResolvedValue(true)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Alex Martin/ }));
    await screen.findByRole("dialog", { name: "Alex Martin" });
    fireEvent.click(screen.getByRole("button", { name: "Quitter le club" }));
    expect(
      screen.getByText(/ton rôle sera transmis à un autre membre/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmer le départ" }),
    );
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("permet à l’admin de confirmer le retrait depuis la fiche du membre", async () => {
    const onRemoveMember = vi.fn().mockResolvedValue(true);
    render(
      <OrganizationRoster
        organization="Les Panthères"
        members={members}
        playerStats={playerStats}
        playerStatsNotice=""
        currentUserId="player-1"
        canInvite
        canLeave={false}
        isCurrentUserOwner
        isLeaving={false}
        leaveNotice=""
        canManageMembers
        removingMemberId={null}
        removeMemberNotice=""
        onInvite={vi.fn()}
        onLeave={vi.fn().mockResolvedValue(true)}
        onRemoveMember={onRemoveMember}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Sam Lee/ }));
    await screen.findByRole("dialog", { name: "Sam Lee" });
    fireEvent.click(screen.getByRole("button", { name: "Retirer ce membre" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Confirmer le retrait" }),
    );
    expect(onRemoveMember).toHaveBeenCalledWith("player-2");
  });
});
