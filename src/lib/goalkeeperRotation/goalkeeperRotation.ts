import type { GoalkeeperRotation, MatchSlot } from "../../types";

export const defaultGoalkeeperRotation: GoalkeeperRotation = {
  intervalSeconds: 300,
  anchorElapsedSeconds: 0,
  anchorTurn: 0,
};

export function getGoalkeeperRotation(
  rotation: GoalkeeperRotation = defaultGoalkeeperRotation,
  elapsedSeconds: number,
  teamSize: number,
) {
  const elapsed = Math.max(0, elapsedSeconds - rotation.anchorElapsedSeconds);
  const firstCycleTurns = rotation.shortFirstCycle !== false
    ? Math.max(0, teamSize - rotation.anchorTurn)
    : 0;
  const firstCycleSeconds = firstCycleTurns * 180;
  const inFirstCycle = elapsed < firstCycleSeconds;
  const intervalSeconds = inFirstCycle ? 180 : rotation.intervalSeconds;
  const phaseElapsed = inFirstCycle ? elapsed : elapsed - firstCycleSeconds;
  const phaseStart = rotation.anchorElapsedSeconds + (inFirstCycle ? 0 : firstCycleSeconds);
  const completedTurns = Math.floor(phaseElapsed / intervalSeconds);
  return {
    turn: rotation.anchorTurn + (inFirstCycle ? 0 : firstCycleTurns) + completedTurns,
    lastChangeSeconds: phaseStart + completedTurns * intervalSeconds,
    remainingSeconds: intervalSeconds - (phaseElapsed % intervalSeconds),
    intervalSeconds,
    inFirstCycle,
  };
}

export function changeGoalkeeperInterval(
  rotation: GoalkeeperRotation | undefined,
  elapsedSeconds: number,
  intervalSeconds: number,
  teamSize: number,
): GoalkeeperRotation {
  const current = getGoalkeeperRotation(rotation, elapsedSeconds, teamSize);
  return {
    intervalSeconds,
    anchorElapsedSeconds: current.lastChangeSeconds,
    anchorTurn: current.turn,
    shortFirstCycle: false,
    enabled: rotation?.enabled,
  };
}

export function getGoalkeeperIds(
  teams: [string[], string[]],
  turn: number,
): [string | undefined, string | undefined] {
  return [
    teams[0][turn % teams[0].length],
    teams[1][turn % teams[1].length],
  ];
}

export function getCurrentMatchSeconds(match: MatchSlot) {
  return (match.elapsedSeconds ?? 0) +
    (match.status === "in_progress" && match.startedAt
      ? Math.max(0, Math.floor((Date.now() - Date.parse(match.startedAt)) / 1000))
      : 0);
}
