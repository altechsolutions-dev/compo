import { useCallback, useEffect, useRef, useState } from "react";
import type { MatchSlot } from "../../types";
import {
  getGoalkeeperRotation,
  getCurrentMatchSeconds,
} from "../../lib/goalkeeperRotation/goalkeeperRotation";

function soundWhistle(context: AudioContext) {
  const gain = context.createGain();
  const oscillator = context.createOscillator();
  const trill = context.createOscillator();
  const trillDepth = context.createGain();
  const start = context.currentTime;
  const end = start + 1;
  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(2650, start);
  gain.gain.setValueAtTime(0.2, start);
  // Rapid amplitude modulation mimics the pea rattling inside a whistle.
  trill.type = "sine";
  trill.frequency.setValueAtTime(85, start);
  trillDepth.gain.setValueAtTime(0.3, start);
  trill.connect(trillDepth);
  trillDepth.connect(gain.gain);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
  trill.onended = () => {
    trill.disconnect();
    trillDepth.disconnect();
  };
  oscillator.start(start);
  oscillator.stop(end);
  trill.start(start);
  trill.stop(end);
}

export function GoalkeeperRotationPanel({
  match,
  elapsedSeconds,
  onSetInterval,
  onSetEnabled,
}: {
  match: MatchSlot;
  elapsedSeconds: number;
  onSetInterval: (matchId: string, minutes: number) => Promise<boolean>;
  onSetEnabled: (matchId: string, enabled: boolean) => Promise<boolean>;
}) {
  const enabled = match.goalkeeperRotation?.enabled !== false;
  const teamSize = match.teams?.[0].length ?? Math.ceil(match.attendees.length / 2);
  const rotation = getGoalkeeperRotation(
    match.goalkeeperRotation,
    elapsedSeconds,
    teamSize,
  );
  const intervalSeconds = rotation.intervalSeconds;
  const [minutes, setMinutes] = useState(String(intervalSeconds / 60));
  const [isSaving, setIsSaving] = useState(false);
  const [soundReady, setSoundReady] = useState(false);
  const [audioNotice, setAudioNotice] = useState("");
  const [changed, setChanged] = useState(false);
  const audioRef = useRef<AudioContext | null>(null);
  const mountedRef = useRef(false);
  const previousTurn = useRef({
    matchId: match.id,
    enabled,
    turn: getGoalkeeperRotation(
      match.goalkeeperRotation,
      getCurrentMatchSeconds(match),
      teamSize,
    ).turn,
  });

  useEffect(() => setMinutes(String(intervalSeconds / 60)), [intervalSeconds]);

  const activateSound = useCallback(async () => {
    try {
      if (!window.AudioContext)
        throw new Error("Ce navigateur ne prend pas en charge le sifflet.");
      const context = audioRef.current ?? new AudioContext();
      audioRef.current = context;
      context.onstatechange = () => {
        if (mountedRef.current) setSoundReady(context.state === "running");
      };
      await context.resume();
      if (!mountedRef.current || audioRef.current !== context) return;
      if (context.state !== "running")
        throw new Error(
          "Le navigateur a bloqué le son. Touchez la page pour réessayer.",
        );
      setSoundReady(true);
      setAudioNotice("");
    } catch (error) {
      if (mountedRef.current) {
        setAudioNotice(
          error instanceof Error
            ? error.message
            : "Impossible d’activer le sifflet.",
        );
      }
    }
  }, []);

  useEffect(() => {
    setSoundReady(false);
    setAudioNotice("");
    if (!enabled) return;
    mountedRef.current = true;
    const unlock = () => {
      if (audioRef.current?.state !== "running") void activateSound();
    };
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    return () => {
      mountedRef.current = false;
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
      const context = audioRef.current;
      audioRef.current = null;
      if (context) {
        context.onstatechange = null;
        void context
          .close()
          .catch((error: unknown) =>
            console.error("Impossible de fermer l’alarme sonore.", error),
          );
      }
    };
  }, [activateSound, enabled]);

  useEffect(() => {
    const previous = previousTurn.current;
    previousTurn.current = { matchId: match.id, turn: rotation.turn, enabled };
    if (previous.matchId !== match.id || !enabled || !previous.enabled) {
      setChanged(false);
      return;
    }
    if (rotation.turn <= previous.turn || match.status !== "in_progress")
      return;
    setChanged(true);
    const context = audioRef.current;
    if (!context || context.state !== "running") {
      setAudioNotice(
        "Changement de gardiens : le sifflet n’est pas actif. Touchez la page pour l’activer.",
      );
      return;
    }
    try {
      soundWhistle(context);
    } catch (error) {
      setAudioNotice(
        `Impossible de jouer le sifflet : ${error instanceof Error ? error.message : "erreur inconnue"}`,
      );
    }
  }, [match.id, match.status, rotation.turn, enabled]);

  const remaining = rotation.remainingSeconds;
  return (
    <section
      aria-label="Rotation des gardiens"
      className="live-match-goalkeeper-settings mt-3 rounded-xl border border-(--line) bg-(--bg-surface) p-4 text-xs"
    >
      <details>
        <summary className="cursor-pointer">
          <span className="font-bold">Réglages des gardiens</span>
          {!enabled && <span className="ml-2">Rotation désactivée</span>}
          {enabled && (
            <span className="ml-2 text-(--text-secondary)">
              {match.status === "paused" ? "En pause · " : ""}Prochain changement
              dans{" "}
              <span className="font-mono tabular-nums">
                {Math.floor(remaining / 60)}:
                {String(remaining % 60).padStart(2, "0")}
              </span>
            </span>
          )}
        </summary>
        <label className="mt-3 flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={enabled}
            disabled={isSaving}
            onChange={async (event) => {
              const nextEnabled = event.target.checked;
              setIsSaving(true);
              try {
                await onSetEnabled(match.id, nextEnabled);
              } finally {
                setIsSaving(false);
              }
            }}
          />
          Activer la rotation des gardiens
        </label>
        {!enabled && (
          <p className="mb-0 text-(--text-secondary)">
            Rotation, indications et sifflet désactivés. Une réactivation suit le chronomètre du match.
          </p>
        )}
        {enabled && match.goalkeeperRotation?.shortFirstCycle !== false && (
          <p className="mb-0 text-(--text-secondary)">
            Premier tour : 3 minutes par gardien, puis 5 minutes.
            Un réglage manuel remplace cette progression.
          </p>
        )}
        {enabled && (
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={async (event) => {
              event.preventDefault();
              if (isSaving) return;
              setIsSaving(true);
              try {
                await onSetInterval(match.id, Number(minutes));
              } finally {
                setIsSaving(false);
              }
            }}
          >
            <label htmlFor="goalkeeper-interval">Changer toutes les</label>
            <input
              id="goalkeeper-interval"
              type="number"
              min="1"
              step="1"
              required
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              className="min-h-10 w-18 rounded-md border border-(--line) bg-(--bg-elevated) px-2 text-(--text-primary)"
            />
            <span>minutes</span>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-10 cursor-pointer rounded-md border border-(--line) bg-(--bg-elevated) px-3 disabled:opacity-45"
            >
              {isSaving ? "Enregistrement…" : "Appliquer"}
            </button>
          </form>
        )}
        {enabled && !soundReady && !audioNotice && (
          <p className="mb-0 text-(--text-secondary)">
            Touchez la page pour activer le sifflet et gardez le direct ouvert
            pour entendre les prochains changements.
          </p>
        )}
      </details>
      <div aria-live="polite" aria-atomic="true" role="status">
        {enabled && changed && (
          <p className="mb-0 font-semibold">Changement de gardiens !</p>
        )}
      </div>
      {enabled && audioNotice && (
        <p className="mb-0 text-(--team-a-red)" role="alert">
          {audioNotice}
        </p>
      )}
    </section>
  );
}
