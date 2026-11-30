import { describe, expect, it } from "vitest";
import {
  changeGoalkeeperInterval,
  getGoalkeeperIds,
  getGoalkeeperRotation,
} from "./goalkeeperRotation";

describe("goalkeeper rotation", () => {
  it.each([
    [0, 0, 180, 0, true],
    [179, 0, 1, 0, true],
    [180, 1, 180, 180, true],
    [899, 4, 1, 720, true],
    [900, 5, 300, 900, false],
    [1199, 5, 1, 900, false],
    [1200, 6, 300, 1200, false],
    [2400, 10, 300, 2400, false],
  ])("à %i secondes, calcule le tour et le délai pour cinq joueurs", (
    elapsed, turn, remainingSeconds, lastChangeSeconds, inFirstCycle,
  ) => {
    expect(getGoalkeeperRotation(undefined, elapsed, 5)).toMatchObject({
      turn, remainingSeconds, lastChangeSeconds, inFirstCycle,
      intervalSeconds: inFirstCycle ? 180 : 300,
    });
  });

  it("fait passer chaque joueur avant de rallonger le délai, même seul par équipe", () => {
    const teams: [string[], string[]] = [["a"], ["b"]];
    const rotation = getGoalkeeperRotation(undefined, 180, 1);
    expect(rotation).toMatchObject({ turn: 1, intervalSeconds: 300 });
    expect(getGoalkeeperIds(teams, rotation.turn)).toEqual(["a", "b"]);
  });

  it("conserve un réglage manuel pendant et après le premier tour", () => {
    const rotation = changeGoalkeeperInterval(undefined, 400, 240, 5);
    expect(rotation).toEqual({
      intervalSeconds: 240,
      anchorElapsedSeconds: 360,
      anchorTurn: 2,
      shortFirstCycle: false,
    });
    expect(getGoalkeeperRotation(rotation, 600, 5)).toMatchObject({
      turn: 3, remainingSeconds: 240, lastChangeSeconds: 600,
    });
    expect(getGoalkeeperRotation(rotation, 1560, 5)).toMatchObject({
      turn: 7, remainingSeconds: 240,
    });
  });

  it("ancre un réglage manuel sur le dernier changement après la transition", () => {
    expect(changeGoalkeeperInterval(undefined, 1250, 60, 5)).toEqual({
      intervalSeconds: 60,
      anchorElapsedSeconds: 1200,
      anchorTurn: 6,
      shortFirstCycle: false,
    });
  });

  it("préserve le rythme des matchs sans premier tour court", () => {
    expect(getGoalkeeperRotation({
      intervalSeconds: 300, anchorElapsedSeconds: 0, anchorTurn: 0,
      shortFirstCycle: false,
    }, 599, 5)).toMatchObject({
      turn: 1, remainingSeconds: 1, lastChangeSeconds: 300,
    });
  });
});
