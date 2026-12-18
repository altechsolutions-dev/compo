import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MatchCard } from "./MatchCard";
import type { MatchSlot } from "../../types";

const baseMatch: MatchSlot = {
  id: "match-1",
  date: "2026-10-22",
  time: "19:30",
  venue: "Urban Soccer",
  maxPlayers: 10,
  attendees: ["alex", "sarah"],
};

function renderCard(
  match: MatchSlot = baseMatch,
  playerNames: Record<string, string> = {},
) {
  const onOpen = vi.fn();
  const onOpenDiscussion = vi.fn();
  const onRegister = vi.fn();
  const onAddGuest = vi.fn();
  const onEdit = vi.fn();
  render(
    <MatchCard
      match={match}
      isSelected={false}
      currentAttendeeId="current-player"
      matchRegistering={false}
      playerNames={playerNames}
      onOpen={onOpen}
      onOpenDiscussion={onOpenDiscussion}
      onRegister={onRegister}
      onAddGuest={onAddGuest}
      onEdit={onEdit}
    />,
  );
  return { onOpen, onOpenDiscussion, onRegister, onAddGuest, onEdit };
}

describe("MatchCard", () => {
  it("ouvre la discussion sans ouvrir les détails du match", () => {
    const { onOpen, onOpenDiscussion } = renderCard();

    fireEvent.click(
      screen.getByRole("button", { name: "Ouvrir la discussion du match" }),
    );

    expect(onOpenDiscussion).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("affiche directement les bulles des inscrits sans ouvrir le drawer", () => {
    const { onOpen } = renderCard(baseMatch, {
      alex: "Alex Martin",
      sarah: "Sarah Doe",
    });

    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "2",
    );
    expect(screen.getByText("Urban Soccer")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Afficher les inscrits du match/ }),
    ).toHaveClass("flex-col");
    expect(
      screen.queryByRole("button", { name: "Voir les détails du match" }),
    ).not.toBeInTheDocument();
    expect(screen.getByTitle("Alex Martin")).toHaveTextContent("Alex Martin");
    expect(screen.getByTitle("Sarah Doe")).toHaveTextContent("Sarah Doe");
    expect(
      screen.getByRole("button", { name: /Afficher les inscrits du match/ }),
    ).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(
      screen.getByRole("button", { name: /Afficher les inscrits du match/ }),
    );
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Match de foot à 5" }));
    expect(onOpen).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /Afficher les inscrits du match/ }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("signale un match complet et désactive l’inscription", () => {
    const fullMatch = {
      ...baseMatch,
      attendees: Array.from({ length: 10 }, (_, index) => `player-${index}`),
    };
    const { onOpen, onRegister } = renderCard(fullMatch);

    expect(screen.getByText("COMPLET · COMPO DISPONIBLE")).toBeInTheDocument();
    expect(screen.getByText("COMPLET · COMPO DISPONIBLE")).toHaveClass(
      "match-full-label",
    );
    const viewButton = screen.getByRole("button", {
      name: "Voir les détails du match",
    });
    expect(viewButton.querySelector("svg")).toHaveClass("lucide-eye");
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText("Places réservées")).not.toBeInTheDocument();
    expect(screen.queryByText("10/10")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Match complet" }),
    ).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Match complet" }));
    expect(onRegister).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: /Afficher les détails du match/ }),
    );
    expect(onOpen).toHaveBeenCalledOnce();

    fireEvent.click(viewButton);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("déclenche l’inscription sans ouvrir le drawer", () => {
    const { onOpen, onRegister } = renderCard();

    fireEvent.click(screen.getByRole("button", { name: /Rejoindre le match/ }));

    expect(onRegister).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("permet au créateur de modifier un créneau planifié", () => {
    const { onEdit } = renderCard({
      ...baseMatch,
      createdBy: "current-player",
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Modifier le créneau" }),
    );
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it("masque la modification pour un autre créateur", () => {
    renderCard({ ...baseMatch, createdBy: "another-player" });
    expect(
      screen.queryByRole("button", { name: "Modifier le créneau" }),
    ).not.toBeInTheDocument();
  });

  it("permet d’ajouter un invité depuis la carte tant que les places sont ouvertes", () => {
    const { onAddGuest, onOpen } = renderCard();
    expect(
      screen.queryByPlaceholderText("Pseudo du joueur"),
    ).not.toBeInTheDocument();
    const addGuestButton = screen.getByRole("button", {
      name: "Inscrire un ami",
    });
    expect(addGuestButton).toHaveAttribute("title", "Inscrire un ami");
    fireEvent.click(addGuestButton);
    fireEvent.change(screen.getByPlaceholderText("Pseudo du joueur"), {
      target: { value: "Pote de Sam" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));

    expect(onAddGuest).toHaveBeenCalledWith("Pote de Sam");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("propose les invités du club non inscrits et réutilise leur identifiant", async () => {
    const onAddPlayer = vi.fn().mockResolvedValue(true);
    render(
      <MatchCard
        match={baseMatch}
        isSelected={false}
        currentAttendeeId="current-player"
        matchRegistering={false}
        members={[
          { user_id: "alex", display_name: "Alex", role: "member", is_guest: true },
          { user_id: "guest-1", display_name: "Paul", role: "member", is_guest: true },
          { user_id: "member-1", display_name: "Sam", role: "member" },
        ]}
        onOpen={vi.fn()}
        onRegister={vi.fn()}
        onAddPlayer={onAddPlayer}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Inscrire un ami" }));
    expect(screen.getByRole("option", { name: "Paul (Invité)" })).toHaveValue("guest-1");
    expect(screen.getByRole("option", { name: "Sam" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Alex (Invité)" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Joueur du club"), {
      target: { value: "guest-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter le joueur du club" }));

    await waitFor(() => {
      expect(onAddPlayer).toHaveBeenCalledWith("guest-1");
      expect(screen.queryByLabelText("Joueur du club")).not.toBeInTheDocument();
    });
  });

  it("ouvre les détails du match pour le joueur inscrit", () => {
    const signedMatch = {
      ...baseMatch,
      attendees: [...baseMatch.attendees, "current-player"],
    };
    const { onOpen, onRegister } = renderCard(signedMatch);
    const signedButton = screen.getByRole("button", {
      name: "Vous êtes inscrit",
    });

    expect(signedButton).toBeEnabled();
    expect(signedButton).toHaveClass(
      "bg-(--team-b-blue)/15",
      "text-(--team-b-blue)",
      "disabled:opacity-100",
    );
    expect(signedButton.querySelector("svg")).toHaveClass("lucide-check");

    fireEvent.click(signedButton);
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onRegister).not.toHaveBeenCalled();
  });

  it("permet au propriétaire d’ouvrir les détails d’un match encore ouvert", () => {
    const { onOpen } = renderCard({
      ...baseMatch,
      createdBy: "current-player",
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Voir les détails du match" }),
    );

    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("affiche le score du direct et ouvre les détails du match en cours", () => {
    const liveMatch: MatchSlot = {
      ...baseMatch,
      attendees: Array.from({ length: 10 }, (_, index) => `player-${index}`),
      status: "in_progress",
      goals: [
        {
          id: "goal-1",
          scorerId: "alex",
          team: 0,
          elapsedSeconds: 125,
          createdAt: "2030-06-15T19:32:05.000Z",
        },
      ],
    };
    const { onOpen, onRegister } = renderCard(liveMatch);
    const liveButton = screen.getByRole("button", { name: "Voir le direct" });

    expect(screen.getByText("EN COURS · 0 - 1")).toBeInTheDocument();
    fireEvent.click(liveButton);

    expect(onOpen).toHaveBeenCalledOnce();
    expect(onRegister).not.toHaveBeenCalled();
  });
});
