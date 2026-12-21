import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { MatchSlot } from "../../types";
import type { WorkspaceRouteContext } from "../WorkspaceLayout/WorkspaceRouteContext";
import { LiveMatchPage } from "./LiveMatchPage";

const liveMatch: MatchSlot = {
  id: "match-live",
  date: "2030-06-15",
  time: "19:30",
  venue: "Five du dimanche · Terrain 3",
  maxPlayers: 2,
  attendees: ["lucas", "theo"],
  status: "in_progress",
  startedAt: "2030-06-15T19:30:00.000Z",
  teams: [["lucas"], ["theo"]],
  goals: [
    {
      id: "goal-1",
      scorerId: "lucas",
      team: 0,
      elapsedSeconds: 84,
      createdAt: "2030-06-15T19:31:24.000Z",
    },
  ],
};

function ClubDestination() {
  const location = useLocation();
  return <output data-testid="destination">{location.pathname}{location.search}</output>;
}

function renderLivePage(
  match: MatchSlot = liveMatch,
  matches: MatchSlot[] = [match],
  matchNotice = "",
  options: { route?: string; loading?: boolean } = {},
) {
  const context = {
    allMatches: matches,
    isLoadingOrganizations: false,
    isLoadingMatches: options.loading ?? false,
    organization: "Les Panthères",
    organizationId: "org-1",
    onJoinWithCode: vi.fn(),
    composeTeams: vi.fn(() => [["lucas"], ["theo"]]),
    playerNames: { lucas: "Lucas Martin", theo: "Théo Bernard" },
    matchNotice,
    onResetMatch: vi.fn().mockResolvedValue(true),
    onRecordGoal: vi.fn(),
    onRemoveGoal: vi.fn(),
    onStartMatch: vi.fn(),
    onSaveScheduledMatchTeams: vi.fn().mockResolvedValue(true),
    onSetMatchState: vi.fn().mockResolvedValue(true),
    onSwapPlayers: vi.fn(),
  } as unknown as WorkspaceRouteContext;
  const view = render(
    <MemoryRouter initialEntries={[options.route ?? "/app/live?match=match-live"]}>
      <Routes>
        <Route path="/app" element={<Outlet context={context} />}>
          <Route path="live" element={<LiveMatchPage />} />
          <Route path="matches/:matchId/live" element={<LiveMatchPage />} />
          <Route path="club" element={<ClubDestination />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  return { context, ...view };
}

describe("LiveMatchPage", () => {
  it("ouvre un lien direct vers un match en pause et propose sa reprise", () => {
    renderLivePage({ ...liveMatch, status: "paused" }, undefined, "", { route: "/app/matches/match-live/live" });
    expect(screen.getByRole("button", { name: "Reprendre" })).toBeInTheDocument();
    expect(screen.getByRole("timer", { name: "Temps de jeu" })).toBeInTheDocument();
  });

  it("attend le chargement avant de rejeter l’identifiant d’un match", () => {
    renderLivePage(liveMatch, [], "", { loading: true });
    expect(screen.getByRole("status")).toHaveTextContent("Chargement de votre club");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("rend l’ajout de but explicite en paysage et conserve le choix du buteur", async () => {
    let isLandscape = false;
    const orientationQuery = new EventTarget();
    Object.defineProperty(orientationQuery, "matches", {
      get: () => isLandscape,
    });
    const previousMatchMedia = Object.getOwnPropertyDescriptor(
      window,
      "matchMedia",
    );
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn(() => orientationQuery as MediaQueryList),
    });

    try {
      const { context, unmount } = renderLivePage();
      const livePage = document.querySelector(".live-match-page");
      const scoreboard = screen.getByRole("region", { name: "Score du match" });
      expect(livePage).not.toHaveClass("live-match-page--landscape");
      expect(scoreboard).toHaveClass("live-match-scoreboard--compact");
      expect(within(scoreboard).queryByText("Ajouter un but")).not.toBeInTheDocument();

      act(() => {
        isLandscape = true;
        orientationQuery.dispatchEvent(new Event("change"));
      });
      expect(livePage).toHaveClass("live-match-page--landscape");
      expect(scoreboard).not.toHaveClass("live-match-scoreboard--compact");
      const blueScore = within(scoreboard).getByRole("button", {
        name: "Ajouter un but à l’équipe bleue",
      });
      const redScore = within(scoreboard).getByRole("button", {
        name: "Ajouter un but à l’équipe rouge",
      });
      expect(within(redScore).getByText("Ajouter un but")).toBeInTheDocument();
      fireEvent.click(within(blueScore).getByText("Ajouter un but"));
      const picker = await screen.findByRole("dialog", {
        name: "Qui a marqué pour l’équipe bleue ?",
      });
      const scorerCard = within(picker).getByRole("button", { name: "But de Théo Bernard" });
      expect(scorerCard.querySelector(".player-card--square")).toHaveTextContent("Théo Bernard");
      expect(scorerCard.querySelector("button")).toBeNull();
      expect(context.onRecordGoal).not.toHaveBeenCalled();
      fireEvent.click(
        within(picker).getByRole("button", { name: "But de Théo Bernard" }),
      );
      expect(context.onRecordGoal).toHaveBeenCalledWith("match-live", "theo");

      act(() => {
        isLandscape = false;
        orientationQuery.dispatchEvent(new Event("change"));
      });
      expect(livePage).not.toHaveClass("live-match-page--landscape");
      expect(scoreboard).toHaveClass("live-match-scoreboard--compact");
      expect(within(scoreboard).queryByText("Ajouter un but")).not.toBeInTheDocument();
      unmount();
    } finally {
      if (previousMatchMedia) {
        Object.defineProperty(window, "matchMedia", previousMatchMedia);
      } else {
        Reflect.deleteProperty(window, "matchMedia");
      }
    }
  });

  it("maintient l’écran éveillé pendant le match et libère le verrou en quittant", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const request = vi.fn().mockResolvedValue({ released: false, release });
    const previousWakeLock = Object.getOwnPropertyDescriptor(
      navigator,
      "wakeLock",
    );
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request },
    });

    try {
      const { unmount } = renderLivePage();
      await waitFor(() => expect(request).toHaveBeenCalledWith("screen"));

      unmount();
      await waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    } finally {
      if (previousWakeLock) {
        Object.defineProperty(navigator, "wakeLock", previousWakeLock);
      } else {
        Reflect.deleteProperty(navigator, "wakeLock");
      }
    }
  });

  it("allège l’en-tête du match actif et affiche score et historique", () => {
    const { context } = renderLivePage();

    expect(document.querySelector(".live-match-page")).toHaveClass(
      "live-match-page--started",
    );

    expect(
      screen.queryByRole("heading", { name: "Five du samedi" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("MATCH EN COURS")).not.toBeInTheDocument();
    expect(screen.queryByText("Match affiché")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Five du dimanche · Terrain 3"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("timer", { name: "Temps de jeu" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Mettre en pause" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Actions du match" }),
    ).toBeInTheDocument();
    const actionNavigation = screen.getByRole("navigation", {
      name: "Actions du match",
    });
    expect(actionNavigation).toHaveClass("live-match-actions-toolbar");
    const actionButtons = within(actionNavigation).getAllByRole("button");
    expect(actionButtons[0]).toHaveAccessibleName("Ajouter un but");
    expect(actionButtons[0]).toHaveClass("live-match-toolbar-button--primary");
    expect(actionButtons[1]).toHaveClass("live-match-toolbar-button");
    expect(actionButtons[2]).toHaveClass("live-match-toolbar-button");
    expect(actionButtons[3]).toHaveClass("live-match-toolbar-button");
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    const scoreRegion = screen.getByRole("region", { name: "Score du match" });
    const scorePanels = Array.from(scoreRegion.children);
    expect(scorePanels[0]).toHaveTextContent("ÉQUIPE BLEUE");
    expect(scorePanels[2]).toHaveTextContent("ÉQUIPE ROUGE");
    expect(
      within(scoreRegion).queryByText("Lucas Martin"),
    ).not.toBeInTheDocument();
    expect(
      within(
        screen.getByRole("list", { name: "Événements du match" }),
      ).getByText("Lucas Martin"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Supprimer le but de Lucas Martin" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "But !" }),
    ).not.toBeInTheDocument();
    const addGoalButton = screen.getByRole("button", {
      name: "Ajouter un but pour Lucas Martin",
    });
    expect(addGoalButton).toBeEnabled();
    expect(addGoalButton).toHaveClass("min-h-11", "flex-1");
    expect(
      screen.getByRole("button", {
        name: "Annuler le dernier but de Lucas Martin",
      }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", {
        name: "Annuler le dernier but de Lucas Martin",
      }),
    ).toHaveAttribute("title", expect.stringContaining("s"));
    fireEvent.click(
      screen.getByRole("button", { name: "Supprimer le but de Lucas Martin" }),
    );
    expect(context.onRemoveGoal).toHaveBeenCalledWith("match-live", "goal-1");
    fireEvent.click(
      screen.getByRole("button", { name: "Ajouter un but pour Théo Bernard" }),
    );
    expect(context.onRecordGoal).toHaveBeenCalledWith("match-live", "theo");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Annuler le dernier but de Lucas Martin",
      }),
    );
    expect(context.onRemoveGoal).toHaveBeenCalledWith("match-live", "goal-1");
  });

  it("ouvre les buteurs de la bonne équipe lorsqu’on touche son score", async () => {
    const { context } = renderLivePage();

    fireEvent.click(
      screen.getByRole("button", { name: "Ajouter un but à l’équipe bleue" }),
    );
    const picker = await screen.findByRole("dialog", {
      name: "Qui a marqué pour l’équipe bleue ?",
    });
    expect(
      within(picker).getByRole("button", { name: "But de Théo Bernard" }),
    ).toBeInTheDocument();
    expect(
      within(picker).queryByRole("button", { name: "But de Lucas Martin" }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      within(picker).getByRole("button", { name: "But de Théo Bernard" }),
    );
    expect(context.onRecordGoal).toHaveBeenCalledWith("match-live", "theo");
  });

  it("affiche la vue compacte par défaut et permet de marquer depuis le score", async () => {
    const { context } = renderLivePage();
    expect(document.querySelector(".live-match-page")).toHaveClass(
      "live-match-page--adaptive",
    );
    expect(
      screen.getByRole("heading", { name: "Buts & événements" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("group", { name: "Disposition de l’écran live" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Score du match" })).toHaveClass(
      "live-match-scoreboard--compact",
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Ajouter un but à l’équipe bleue" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "But de Théo Bernard" }),
    );
    expect(context.onRecordGoal).toHaveBeenCalledWith("match-live", "theo");
  });

  it("compte immédiatement un but en attente sans proposer son annulation prématurée", () => {
    renderLivePage({
      ...liveMatch,
      goals: [{ ...liveMatch.goals![0], pending: true }],
    });
    const score = screen.getByRole("button", { name: "Ajouter un but à l’équipe rouge" });
    expect(within(score).getByText("1", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("Enregistrement…")).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "Supprimer le but de Lucas Martin" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Annuler le dernier but de Lucas Martin" })).not.toBeInTheDocument();
  });

  it("permet de noter un but depuis la barre fixe du match", async () => {
    const { context } = renderLivePage();

    fireEvent.click(screen.getByRole("button", { name: "Ajouter un but" }));
    const picker = await screen.findByRole("dialog", {
      name: "Qui a marqué ?",
    });
    fireEvent.click(
      within(picker).getByRole("button", { name: "But de Théo Bernard" }),
    );

    expect(context.onRecordGoal).toHaveBeenCalledWith("match-live", "theo");
  });

  it("permet de supprimer un but depuis la liste même après le délai du slider", () => {
    const { context } = renderLivePage({
      ...liveMatch,
      goals: [
        {
          ...liveMatch.goals![0],
          createdAt: new Date(Date.now() - 11000).toISOString(),
        },
      ],
    });

    const removeGoalButton = screen.getByRole("button", {
      name: "Supprimer le but de Lucas Martin",
    });
    expect(
      screen.queryByRole("button", {
        name: "Annuler le dernier but de Lucas Martin",
      }),
    ).not.toBeInTheDocument();
    fireEvent.click(removeGoalButton);
    expect(context.onRemoveGoal).toHaveBeenCalledWith("match-live", "goal-1");
  });

  it("réinitialise le slider d’annulation au but suivant du même joueur", () => {
    const previousGoal = {
      ...liveMatch.goals![0],
      createdAt: new Date(Date.now() - 7000).toISOString(),
    };
    const { context, rerender } = renderLivePage({
      ...liveMatch,
      goals: [previousGoal],
    });
    const undoButton = screen.getByRole("button", {
      name: "Annuler le dernier but de Lucas Martin",
    });
    const slider = undoButton.querySelector("span[aria-hidden='true']");
    expect(
      Number.parseInt((slider as HTMLElement).style.animationDelay, 10),
    ).toBeLessThan(-6000);

    const nextGoal = {
      ...previousGoal,
      id: "goal-2",
      createdAt: new Date(Date.now() + 60_000).toISOString(),
    };
    context.allMatches = [{ ...liveMatch, goals: [previousGoal, nextGoal] }];
    rerender(
      <MemoryRouter initialEntries={["/app/live?match=match-live"]}>
        <Routes>
          <Route path="/app" element={<Outlet context={context} />}>
            <Route path="live" element={<LiveMatchPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen
        .getByRole("button", {
          name: "Annuler le dernier but de Lucas Martin",
        })
        .querySelector("span[aria-hidden='true']"),
    ).toHaveStyle({ animationDelay: "-0ms" });
  });

  it("confirme le but précédent lorsqu’un autre joueur marque", () => {
    const previousGoal = {
      ...liveMatch.goals![0],
      createdAt: new Date(Date.now() - 3000).toISOString(),
    };
    const { context, rerender } = renderLivePage({
      ...liveMatch,
      goals: [previousGoal],
    });

    expect(
      screen.getByRole("button", {
        name: "Annuler le dernier but de Lucas Martin",
      }),
    ).toBeInTheDocument();

    const nextGoal = {
      ...previousGoal,
      id: "goal-2",
      scorerId: "theo",
      team: 1 as const,
      createdAt: new Date().toISOString(),
    };
    context.allMatches = [{ ...liveMatch, goals: [previousGoal, nextGoal] }];
    rerender(
      <MemoryRouter initialEntries={["/app/live?match=match-live"]}>
        <Routes>
          <Route path="/app" element={<Outlet context={context} />}>
            <Route path="live" element={<LiveMatchPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", {
        name: "Annuler le dernier but de Lucas Martin",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Annuler le dernier but de Théo Bernard",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Supprimer le but de Lucas Martin" }),
    ).toBeInTheDocument();
  });

  it("ne réactive pas l’annulation du but précédent après avoir annulé le suivant", () => {
    const firstGoal = {
      ...liveMatch.goals![0],
      id: "goal-first",
      scorerId: "theo",
      team: 1 as const,
      undoable: false,
      createdAt: new Date(Date.now() - 3000).toISOString(),
    };
    const secondGoal = {
      ...firstGoal,
      id: "goal-second",
      undoable: true,
      createdAt: new Date().toISOString(),
    };
    const { context, rerender } = renderLivePage({
      ...liveMatch,
      goals: [firstGoal, secondGoal],
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: "Annuler le dernier but de Théo Bernard",
      }),
    );
    expect(context.onRemoveGoal).toHaveBeenCalledWith(
      "match-live",
      "goal-second",
    );

    context.allMatches = [{ ...liveMatch, goals: [firstGoal] }];
    rerender(
      <MemoryRouter initialEntries={["/app/live?match=match-live"]}>
        <Routes>
          <Route path="/app" element={<Outlet context={context} />}>
            <Route path="live" element={<LiveMatchPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", {
        name: "Annuler le dernier but de Théo Bernard",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Supprimer le but de Théo Bernard" }),
    ).toBeInTheDocument();
  });

  it("renvoie un match terminé vers son résumé", () => {
    renderLivePage({
      ...liveMatch,
      status: "finished",
      startedAt: undefined,
      elapsedSeconds: 3600,
    });

    expect(screen.getByTestId("destination")).toHaveTextContent("/app/club?match=match-live");
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
  });

  it("renvoie un match programmé vers sa préparation sans commandes de direct", () => {
    renderLivePage({
      ...liveMatch,
      status: "scheduled",
      startedAt: undefined,
      goals: [],
    });

    expect(
      screen.queryByRole("heading", { name: "Actions rapides" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Buts & événements" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Score du match" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    expect(screen.queryByText("0 buts")).not.toBeInTheDocument();
    expect(screen.getByTestId("destination")).toHaveTextContent("/app/club?match=match-live");
    expect(screen.queryByRole("button", { name: /Lancer le match/ })).not.toBeInTheDocument();
    expect(screen.queryByText("2 joueurs confirmés")).not.toBeInTheDocument();
  });

  it("renvoie les créneaux historiques sans statut vers leur préparation", () => {
    const legacyMatch: MatchSlot = {
      ...liveMatch,
      status: undefined,
      startedAt: undefined,
    };
    renderLivePage(legacyMatch);

    expect(screen.getByTestId("destination")).toHaveTextContent("/app/club?match=match-live");
  });

  it("n’affiche que le match actif même si d’autres matchs sont prêts", () => {
    const scheduledMatch: MatchSlot = {
      ...liveMatch,
      id: "match-scheduled",
      venue: "Terrain en attente",
      status: "scheduled",
      startedAt: undefined,
      goals: [],
    };
    renderLivePage(liveMatch, [scheduledMatch, liveMatch]);

    expect(
      screen.getByRole("timer", { name: "Temps de jeu" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Terrain en attente")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Matchs à lancer" }),
    ).not.toBeInTheDocument();
  });

  it("ne remplace jamais un identifiant inconnu par un autre match actif", () => {
    renderLivePage(liveMatch, [{ ...liveMatch, id: "another-live-match" }]);
    expect(screen.getByRole("alert")).toHaveTextContent("Ce match en direct n’est pas disponible.");
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Retour au club" })).toHaveAttribute("href", "/app/club");
  });

  it("permet d’échanger deux joueurs d’équipes opposées", async () => {
    const match: MatchSlot = {
      ...liveMatch,
      teams: [["lucas"], ["theo"]],
    };
    const { context } = renderLivePage(match);
    vi.mocked(context.onSwapPlayers).mockImplementation(() => {
      match.teams = [["theo"], ["lucas"]];
    });

    const openSwapPicker = screen.getByRole("button", {
      name: "Échanger deux joueurs",
    });
    fireEvent.click(openSwapPicker);
    const swapDialog = await screen.findByRole("dialog", {
      name: "Quels joueurs échanger ?",
    });
    const cancelSwap = screen.getByRole("button", {
      name: "Annuler l’échange des joueurs",
    });
    await waitFor(() => expect(cancelSwap).toHaveFocus());
    expect(document.body.style.overflow).toBe("hidden");
    expect(
      within(swapDialog).queryByRole("button", {
        name: "Échanger les joueurs",
      }),
    ).not.toBeInTheDocument();
    const redPlayer = within(swapDialog).getByRole("button", {
      name: "Sélectionner Lucas Martin dans l'équipe rouge",
    });
    expect(redPlayer.querySelector("span[aria-hidden='true']")).toHaveClass(
      "size-4.5",
      "border-current/60",
    );
    fireEvent.click(redPlayer);
    expect(redPlayer).toHaveAttribute("aria-pressed", "true");
    expect(redPlayer.querySelector("span[aria-hidden='true']")).toHaveClass(
      "bg-current/15",
    );
    expect(
      redPlayer.querySelector("span[aria-hidden='true'] svg"),
    ).toBeInTheDocument();
    fireEvent.click(
      within(swapDialog).getByRole("button", {
        name: "Sélectionner Théo Bernard dans l'équipe bleue",
      }),
    );
    expect(context.onSwapPlayers).toHaveBeenCalledWith(
      "match-live",
      "lucas",
      "theo",
    );
    await waitFor(() => {
      expect(swapDialog).toHaveFocus();
      expect(
        within(
          within(swapDialog).getByRole("region", { name: "Équipe rouge" }),
        ).getByRole("button", {
          name: "Sélectionner Théo Bernard dans l'équipe rouge",
        }),
      ).toBeInTheDocument();
      expect(
        within(
          within(swapDialog).getByRole("region", { name: "Équipe bleue" }),
        ).getByRole("button", {
          name: "Sélectionner Lucas Martin dans l'équipe bleue",
        }),
      ).toBeInTheDocument();
    });
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Quels joueurs échanger ?",
          hidden: true,
        }),
      ).not.toBeInTheDocument(),
    );
    expect(openSwapPicker).toHaveFocus();
    await waitFor(() => expect(document.body.style.overflow).toBe(""));
  });

  it("propose la pause et la fin pendant le match", async () => {
    const { context } = renderLivePage();

    fireEvent.click(screen.getByRole("button", { name: "Mettre en pause" }));
    const openFinishDialog = screen.getByRole("button", {
      name: "Siffler la fin",
    });
    fireEvent.click(openFinishDialog);
    await screen.findByRole("alertdialog", {
      name: "Siffler la fin du match ?",
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Fermer" })).toHaveFocus(),
    );
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("alertdialog", {
          name: "Siffler la fin du match ?",
          hidden: true,
        }),
      ).not.toBeInTheDocument(),
    );
    expect(openFinishDialog).toHaveFocus();
    await waitFor(() => expect(document.body.style.overflow).toBe(""));
    expect(document.body.style.overflow).toBe("");
    fireEvent.click(openFinishDialog);
    await screen.findByRole("alertdialog", {
      name: "Siffler la fin du match ?",
    });

    expect(context.onSetMatchState).toHaveBeenCalledWith("match-live", "pause");
    expect(context.onSetMatchState).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la fin" }));
    expect(context.onSetMatchState).toHaveBeenCalledWith(
      "match-live",
      "finish",
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("alertdialog", {
          name: "Siffler la fin du match ?",
          hidden: true,
        }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(document.body.style.overflow).toBe(""));
  });

  it("demande confirmation avant de réinitialiser le match sélectionné", async () => {
    const { context } = renderLivePage();

    fireEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
    const resetDialog = await screen.findByRole("alertdialog", {
      name: "Réinitialiser ce match ?",
    });

    expect(resetDialog).toHaveTextContent("tous les buts seront effacés");
    expect(resetDialog).toHaveTextContent("statistiques joueurs");

    fireEvent.click(
      within(resetDialog).getByRole("button", {
        name: "Confirmer le reset",
      }),
    );

    await waitFor(() =>
      expect(context.onResetMatch).toHaveBeenCalledWith("match-live"),
    );
  });

  it("maintient la confirmation ouverte pendant l’enregistrement et en cas d’échec", async () => {
    const { context } = renderLivePage();
    let resolve!: (success: boolean) => void;
    vi.mocked(context.onSetMatchState).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
    fireEvent.click(screen.getByRole("button", { name: "Siffler la fin" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Siffler la fin du match ?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmer la fin" }));
    expect(within(dialog).getByRole("button", { name: "Enregistrement…" })).toBeDisabled();
    await act(async () => resolve(false));
    expect(within(dialog).getByRole("button", { name: "Confirmer la fin" })).toBeEnabled();
    expect(dialog).toBeInTheDocument();
  });

  it("garde les actions de saisie disponibles pendant la pause", async () => {
    const pausedMatch: MatchSlot = {
      ...liveMatch,
      status: "paused",
      startedAt: undefined,
      elapsedSeconds: 84,
    };
    const { context } = renderLivePage(pausedMatch);

    expect(document.querySelector(".live-match-page")).toHaveClass(
      "live-match-page--started",
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Ajouter un but pour Théo Bernard" }),
    );
    expect(context.onRecordGoal).toHaveBeenCalledWith("match-live", "theo");

    fireEvent.click(
      screen.getByRole("button", { name: "Échanger deux joueurs" }),
    );
    const swapDialog = await screen.findByRole("dialog", {
      name: "Quels joueurs échanger ?",
    });
    expect(
      screen.getByRole("dialog", { name: "Quels joueurs échanger ?" }),
    ).toBeInTheDocument();
    fireEvent.click(
      within(swapDialog).getByRole("button", {
        name: "Sélectionner Lucas Martin dans l'équipe rouge",
      }),
    );
    fireEvent.click(
      within(swapDialog).getByRole("button", {
        name: "Sélectionner Théo Bernard dans l'équipe bleue",
      }),
    );
    expect(context.onSwapPlayers).toHaveBeenCalledWith(
      "match-live",
      "lucas",
      "theo",
    );
    expect(swapDialog).toBeInTheDocument();
    fireEvent.click(
      within(swapDialog).getByRole("button", {
        name: "Annuler l’échange des joueurs",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Quels joueurs échanger ?",
          hidden: true,
        }),
      ).not.toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Ajouter un but pour Théo Bernard" }),
    );
    expect(context.onRecordGoal).toHaveBeenCalledWith("match-live", "theo");
  });
});
