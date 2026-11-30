import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { MatchSlot } from "../../types";
import type { WorkspaceRouteContext } from "../WorkspaceLayout/WorkspaceRouteContext";
import { LiveMatchPage } from "./LiveMatchPage";
import { GoalkeeperRotationPanel } from "../../components/GoalkeeperRotationPanel/GoalkeeperRotationPanel";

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

function renderLivePage(
  match: MatchSlot = liveMatch,
  matches: MatchSlot[] = [match],
  matchNotice = "",
) {
  const context = {
    allMatches: matches,
    isLoadingOrganizations: false,
    organization: "Les Panthères",
    organizationId: "org-1",
    onJoinWithCode: vi.fn(),
    composeTeams: vi.fn(() => [["lucas"], ["theo"]]),
    playerNames: { lucas: "Lucas Martin", theo: "Théo Bernard", sam: "Sam", alex: "Alex" },
    matchNotice,
    onResetMatch: vi.fn().mockResolvedValue(true),
    onSetGoalkeeperInterval: vi.fn().mockResolvedValue(true),
    onSetGoalkeeperEnabled: vi.fn().mockResolvedValue(true),
    onRecordGoal: vi.fn(),
    onRemoveGoal: vi.fn(),
    onStartMatch: vi.fn(),
    onSaveScheduledMatchTeams: vi.fn().mockResolvedValue(true),
    onSetMatchState: vi.fn(),
    onSwapPlayers: vi.fn(),
  } as unknown as WorkspaceRouteContext;
  const view = render(
    <MemoryRouter initialEntries={["/app/live?match=match-live"]}>
      <Routes>
        <Route path="/app" element={<Outlet context={context} />}>
          <Route path="live" element={<LiveMatchPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  return { context, ...view };
}

describe("LiveMatchPage", () => {
  it("joue automatiquement le sifflet au changement sans bouton de test", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-15T19:32:59.000Z"));
    const oscillators: {
      frequency: {
        value: number;
        setValueAtTime: ReturnType<typeof vi.fn>;
        exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
      };
      type: string;
      connect: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
      onended: (() => void) | null;
    }[] = [];
    const gains: {
      gain: {
        setValueAtTime: ReturnType<typeof vi.fn>;
        linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      };
      connect: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];
    const audio = {
      currentTime: 10,
      state: "running",
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      createOscillator: () => {
        const oscillator = {
          frequency: {
            value: 0,
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          type: "sine", connect: vi.fn(),
          disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(),
          onended: null as (() => void) | null,
        };
        oscillators.push(oscillator);
        return oscillator;
      },
      createGain: () => {
        const gain = {
          gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
          connect: vi.fn(), disconnect: vi.fn(),
        };
        gains.push(gain);
        return gain;
      },
    };
    vi.stubGlobal("AudioContext", vi.fn(function () { return audio; }));
    const { unmount } = renderLivePage();
    try {
      expect(screen.queryByRole("button", { name: /sifflet/i, hidden: true })).not.toBeInTheDocument();
      await act(async () => { fireEvent.pointerDown(document); });
      expect(oscillators).toHaveLength(0);
      act(() => vi.advanceTimersByTime(1000));
      expect(oscillators).toHaveLength(2);
      expect(gains).toHaveLength(2);
      expect(gains[0].gain.setValueAtTime).toHaveBeenCalledExactlyOnceWith(
        0.2, 10,
      );
      expect(gains[0].gain.linearRampToValueAtTime).not.toHaveBeenCalled();
      const [whistle, trill] = oscillators;
      expect(whistle.type).toBe("triangle");
      expect(whistle.frequency.setValueAtTime).toHaveBeenCalledExactlyOnceWith(
        2650, 10,
      );
      expect(
        whistle.frequency.exponentialRampToValueAtTime,
      ).not.toHaveBeenCalled();
      expect(trill.type).toBe("sine");
      expect(trill.frequency.setValueAtTime).toHaveBeenCalledExactlyOnceWith(
        85, 10,
      );
      expect(gains[1].gain.setValueAtTime).toHaveBeenCalledExactlyOnceWith(
        0.3, 10,
      );
      expect(whistle.connect).toHaveBeenCalledWith(gains[0]);
      expect(trill.connect).toHaveBeenCalledWith(gains[1]);
      expect(gains[1].connect).toHaveBeenCalledWith(gains[0].gain);
      expect(gains[0].connect).toHaveBeenCalledWith(audio.destination);
      for (const oscillator of oscillators) {
        expect(oscillator.start).toHaveBeenCalledExactlyOnceWith(10);
        expect(oscillator.stop).toHaveBeenCalledExactlyOnceWith(11);
      }
      expect(gains[0].disconnect).not.toHaveBeenCalled();
      expect(gains[1].disconnect).not.toHaveBeenCalled();
      whistle.onended?.();
      trill.onended?.();
      expect(whistle.disconnect).toHaveBeenCalledOnce();
      expect(trill.disconnect).toHaveBeenCalledOnce();
      expect(gains[0].disconnect).toHaveBeenCalledOnce();
      expect(gains[1].disconnect).toHaveBeenCalledOnce();
    } finally {
      unmount();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
    expect(audio.close).toHaveBeenCalledOnce();
  });

  it("permet de désactiver la rotation depuis les réglages", async () => {
    const { context } = renderLivePage();
    fireEvent.click(screen.getByText("Réglages des gardiens"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Activer la rotation des gardiens" }));
    await waitFor(() =>
      expect(context.onSetGoalkeeperEnabled).toHaveBeenCalledWith("match-live", false),
    );
  });

  it("ferme le son à la désactivation et ne rejoue pas les changements manqués à la réactivation", async () => {
    const createOscillator = vi.fn(() => ({
      type: "sine",
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(),
      onended: null,
    }));
    const audio = {
      state: "running", currentTime: 0, destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      createOscillator,
      createGain: () => ({
        gain: { setValueAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn(),
      }),
    };
    vi.stubGlobal("AudioContext", vi.fn(function () { return audio; }));
    const panel = (elapsedSeconds: number, enabled: boolean) => (
      <GoalkeeperRotationPanel
        match={{
          ...liveMatch,
          goalkeeperRotation: {
            intervalSeconds: 300, anchorElapsedSeconds: 0, anchorTurn: 0, enabled,
          },
        }}
        elapsedSeconds={elapsedSeconds}
        onSetInterval={vi.fn()}
        onSetEnabled={vi.fn()}
      />
    );
    const { rerender, unmount } = render(panel(0, true));
    try {
      await act(async () => { fireEvent.pointerDown(document); });
      rerender(panel(180, true));
      expect(createOscillator).toHaveBeenCalledTimes(2);
      rerender(panel(181, false));
      expect(audio.close).toHaveBeenCalledOnce();
      rerender(panel(800, false));
      fireEvent.pointerDown(document);
      expect(audio.resume).toHaveBeenCalledOnce();
      rerender(panel(800, true));
      expect(createOscillator).toHaveBeenCalledTimes(2);
      expect(screen.queryByText("Changement de gardiens !")).not.toBeInTheDocument();
      await act(async () => { fireEvent.pointerDown(document); });
      rerender(panel(1080, true));
      expect(createOscillator).toHaveBeenCalledTimes(4);
    } finally {
      unmount();
      vi.unstubAllGlobals();
    }
  });

  it("masque les gardiens, le décompte et le sifflet lorsque la rotation est désactivée", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-15T19:32:59.000Z"));
    const createAudio = vi.fn();
    vi.stubGlobal("AudioContext", createAudio);
    const { context, unmount } = renderLivePage({
      ...liveMatch,
      goalkeeperRotation: {
        intervalSeconds: 300, anchorElapsedSeconds: 0, anchorTurn: 0, enabled: false,
      },
    });
    try {
      const score = within(screen.getByRole("region", { name: "Score du match" }));
      expect(score.queryByText("Lucas Martin")).not.toBeInTheDocument();
      expect(score.queryByText("Théo Bernard")).not.toBeInTheDocument();
      expect(screen.queryByText(/Prochain changement/)).not.toBeInTheDocument();
      fireEvent.pointerDown(document);
      act(() => vi.advanceTimersByTime(600_000));
      expect(createAudio).not.toHaveBeenCalled();
      expect(screen.queryByText("Changement de gardiens !")).not.toBeInTheDocument();
      fireEvent.click(screen.getByText("Réglages des gardiens"));
      expect(screen.queryByLabelText("Changer toutes les")).not.toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: "Activer la rotation des gardiens" })).not.toBeChecked();
      fireEvent.click(screen.getByRole("checkbox", { name: "Activer la rotation des gardiens" }));
      expect(context.onSetGoalkeeperEnabled).toHaveBeenCalledWith("match-live", true);
    } finally {
      unmount();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("garde les réglages repliés et permet de modifier le délai en les ouvrant", async () => {
    const { context } = renderLivePage();
    const settings = screen.getByRole("region", { name: "Rotation des gardiens" });
    const details = settings.querySelector("details");
    expect(details).not.toHaveAttribute("open");
    fireEvent.click(within(settings).getByText("Réglages des gardiens"));
    expect(details).toHaveAttribute("open");
    fireEvent.change(within(settings).getByLabelText("Changer toutes les"), {
      target: { value: "3" },
    });
    fireEvent.click(within(settings).getByRole("button", { name: "Appliquer" }));
    await waitFor(() =>
      expect(context.onSetGoalkeeperInterval).toHaveBeenCalledWith("match-live", 3),
    );
  });

  it("actualise les deux gardiens dans le score à chaque rotation", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-15T19:32:59.000Z"));
    const { unmount } = renderLivePage({
      ...liveMatch,
      attendees: ["lucas", "sam", "theo", "alex"],
      maxPlayers: 4,
      teams: [["lucas", "sam"], ["theo", "alex"]],
    });
    try {
      const score = within(screen.getByRole("region", { name: "Score du match" }));
      expect(score.getByText("Lucas Martin")).toBeInTheDocument();
      expect(score.getByText("Théo Bernard")).toBeInTheDocument();
      expect(screen.getByText("0:01")).toBeInTheDocument();
      expect(screen.getByLabelText("Changer toutes les")).toHaveValue(3);
      act(() => vi.advanceTimersByTime(1000));
      expect(score.getByText("Sam")).toBeInTheDocument();
      expect(score.getByText("Alex")).toBeInTheDocument();
      expect(score.queryByText("Lucas Martin")).not.toBeInTheDocument();
      expect(score.queryByText("Théo Bernard")).not.toBeInTheDocument();
      act(() => vi.advanceTimersByTime(180_000));
      expect(score.getByText("Lucas Martin")).toBeInTheDocument();
      expect(score.getByText("Théo Bernard")).toBeInTheDocument();
      expect(screen.getByText("5:00")).toBeInTheDocument();
      fireEvent.click(screen.getByText("Réglages des gardiens"));
      expect(screen.getByLabelText("Changer toutes les")).toHaveValue(5);
      act(() => vi.advanceTimersByTime(299_000));
      expect(score.getByText("Lucas Martin")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1000));
      expect(score.getByText("Sam")).toBeInTheDocument();
      expect(score.getByText("Alex")).toBeInTheDocument();
    } finally {
      unmount();
      vi.useRealTimers();
    }
  });

  it("adapte la disposition lorsque l’orientation change", () => {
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
      const { unmount } = renderLivePage();
      const livePage = document.querySelector(".live-match-page");
      const scoreboard = screen.getByRole("region", { name: "Score du match" });
      expect(livePage).not.toHaveClass("live-match-page--landscape");
      expect(scoreboard).toHaveClass("live-match-scoreboard--compact");

      act(() => {
        isLandscape = true;
        orientationQuery.dispatchEvent(new Event("change"));
      });
      expect(livePage).toHaveClass("live-match-page--landscape");
      expect(scoreboard).not.toHaveClass("live-match-scoreboard--compact");

      act(() => {
        isLandscape = false;
        orientationQuery.dispatchEvent(new Event("change"));
      });
      expect(livePage).not.toHaveClass("live-match-page--landscape");
      expect(scoreboard).toHaveClass("live-match-scoreboard--compact");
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
      within(scoreRegion).getByText("Lucas Martin"),
    ).toBeInTheDocument();
    expect(within(scorePanels[0] as HTMLElement).getByText("Théo Bernard")).toBeInTheDocument();
    expect(within(scorePanels[2] as HTMLElement).getByText("Lucas Martin")).toBeInTheDocument();
    expect(within(scoreRegion).getAllByRole("img", { name: "Gardien" })).toHaveLength(2);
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

  it("ne montre pas un match terminé dans l’onglet En direct, même demandé par son identifiant", () => {
    renderLivePage({
      ...liveMatch,
      status: "finished",
      startedAt: undefined,
      elapsedSeconds: 3600,
    });

    expect(
      screen.getByRole("heading", { name: "Matchs à lancer" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Aucun match complet à lancer pour le moment."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Résumé du match" }),
    ).not.toBeInTheDocument();
  });

  it("affiche la composition uniquement à la demande avant le coup d’envoi", async () => {
    const scheduledMatch: MatchSlot = {
      ...liveMatch,
      status: "scheduled",
      startedAt: undefined,
    };
    renderLivePage(scheduledMatch);

    expect(
      screen.queryByRole("dialog", { name: "Composition du match" }),
    ).not.toBeInTheDocument();
    const openComposition = screen.getByRole("button", {
      name: "Voir la compo",
    });
    const focusSpy = vi.spyOn(HTMLElement.prototype, "focus");
    fireEvent.click(openComposition);
    const composition = await screen.findByRole("dialog", {
      name: "Composition du match",
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Fermer la composition" }),
      ).toHaveFocus(),
    );
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    focusSpy.mockRestore();
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.getElementById("match-composition-drawer")).toHaveClass(
      "match-drawer-panel",
      "is-open",
    );
    expect(within(composition).getByText("Lucas Martin")).toBeInTheDocument();
    expect(within(composition).getByText("Théo Bernard")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Fermer la composition" }),
    );
    expect(
      screen.queryByRole("dialog", { name: "Composition du match" }),
    ).not.toBeInTheDocument();
    expect(openComposition).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.getElementById("match-composition-drawer")).not.toHaveClass(
      "is-open",
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Composition du match",
          hidden: true,
        }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(document.querySelectorAll(".match-drawer-backdrop")).toHaveLength(
        0,
      ),
    );
    expect(document.body.style.overflow).toBe("");
    expect(document.getElementById("match-composition-drawer")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Voir la compo" }));
    await screen.findByRole("dialog", { name: "Composition du match" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Composition du match" }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Composition du match",
          hidden: true,
        }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(document.querySelectorAll(".match-drawer-backdrop")).toHaveLength(
        0,
      ),
    );
    expect(document.body.style.overflow).toBe("");
  });

  it("masque score, actions et événements avant le coup d’envoi", () => {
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
    expect(
      screen.getByRole("button", {
        name: "Lancer le match de Five du dimanche · Terrain 3",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("2 joueurs confirmés")).not.toBeInTheDocument();
  });

  it("liste les matchs complets et lance celui choisi avec sa composition", () => {
    const firstScheduledMatch: MatchSlot = {
      ...liveMatch,
      id: "match-first",
      venue: "Terrain du parc",
      status: "scheduled",
      startedAt: undefined,
      goals: [],
    };
    const secondScheduledMatch: MatchSlot = {
      ...firstScheduledMatch,
      id: "match-second",
      venue: "Terrain couvert",
    };
    const { context } = renderLivePage(firstScheduledMatch, [
      firstScheduledMatch,
      secondScheduledMatch,
    ]);

    expect(
      screen.getByRole("heading", { name: "Terrain du parc" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Terrain couvert" }),
    ).toBeInTheDocument();
    const launchButton = screen.getByRole("button", {
      name: "Lancer le match de Terrain couvert",
    });
    expect(launchButton).toHaveClass("bg-(--team-b-blue)");
    fireEvent.click(launchButton);
    expect(context.onStartMatch).toHaveBeenCalledWith("match-second", [
      ["lucas"],
      ["theo"],
    ]);
  });

  it("affiche les erreurs d’action dans la liste des matchs à lancer", () => {
    const scheduledMatch: MatchSlot = {
      ...liveMatch,
      status: "scheduled",
      startedAt: undefined,
    };
    renderLivePage(
      scheduledMatch,
      [scheduledMatch],
      "Impossible de lancer le match.",
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Impossible de lancer le match.",
    );
  });

  it("affiche les erreurs d’enregistrement dans le drawer de composition", async () => {
    const scheduledMatch: MatchSlot = {
      ...liveMatch,
      status: "scheduled",
      startedAt: undefined,
    };
    renderLivePage(
      scheduledMatch,
      [scheduledMatch],
      "Impossible d’enregistrer la composition.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Voir la compo" }));
    const composition = await screen.findByRole("dialog", {
      name: "Composition du match",
    });

    expect(within(composition).getByRole("alert")).toHaveTextContent(
      "Impossible d’enregistrer la composition.",
    );
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("propose les créneaux complets historiques sans statut", () => {
    const legacyMatch: MatchSlot = {
      ...liveMatch,
      status: undefined,
      startedAt: undefined,
    };
    renderLivePage(legacyMatch);

    expect(
      screen.getByRole("button", {
        name: "Lancer le match de Five du dimanche · Terrain 3",
      }),
    ).toBeInTheDocument();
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

  it("permet de modifier la composition depuis le drawer Voir la compo", async () => {
    const scheduledMatch: MatchSlot = {
      ...liveMatch,
      status: "scheduled",
      startedAt: undefined,
    };
    const { context } = renderLivePage(scheduledMatch);

    expect(
      screen.queryByRole("button", {
        name: "Ajouter un but pour Lucas Martin",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Échanger deux joueurs" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voir la compo" }));
    const composition = await screen.findByRole("dialog", {
      name: "Composition du match",
    });
    fireEvent.click(
      within(composition).getByRole("button", {
        name: "Modifier la composition",
      }),
    );
    fireEvent.click(
      within(composition).getByRole("button", {
        name: "Sélectionner Lucas Martin dans l'équipe rouge",
      }),
    );
    fireEvent.click(
      within(composition).getByRole("button", {
        name: "Sélectionner Théo Bernard dans l'équipe bleue",
      }),
    );
    fireEvent.click(
      within(composition).getByRole("button", {
        name: "Échanger les joueurs sélectionnés",
      }),
    );

    await waitFor(() =>
      expect(context.onSaveScheduledMatchTeams).toHaveBeenCalledWith(
        "match-live",
        [["theo"], ["lucas"]],
      ),
    );
    expect(context.onSwapPlayers).not.toHaveBeenCalled();
    fireEvent.click(
      within(composition).getByRole("button", {
        name: "Fermer la composition",
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", {
          name: "Composition du match",
          hidden: true,
        }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(document.querySelectorAll(".match-drawer-backdrop")).toHaveLength(
        0,
      ),
    );
    expect(document.body.style.overflow).toBe("");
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
    expect(document.body.style.overflow).toBe("");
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
