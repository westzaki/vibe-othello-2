import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { playMoveFeedbackSounds } from "../../../audio/gameAudio";
import type { BoardSnapshot } from "../../../workers/protocol";
import {
  collapseBoardMoveFeedbackDelays,
  createBoardMoveFeedback,
  type BoardMoveFeedback,
} from "./boardMoveFeedback";

interface ActiveMoveFeedback {
  snapshot: BoardSnapshot;
  feedback: BoardMoveFeedback;
}

export function useBoardMoveFeedback(
  snapshot: BoardSnapshot | null,
  soundEnabled: boolean,
  reducedMotion: boolean,
): BoardMoveFeedback | null {
  const previousSnapshot = useRef<BoardSnapshot | null>(null);
  const [active, setActive] = useState<ActiveMoveFeedback | null>(null);
  const activeFeedback = active?.snapshot === snapshot ? active.feedback : null;
  const feedback = useMemo(
    () =>
      activeFeedback !== null && reducedMotion
        ? collapseBoardMoveFeedbackDelays(activeFeedback)
        : activeFeedback,
    [activeFeedback, reducedMotion],
  );

  useLayoutEffect(() => {
    if (snapshot === null) {
      previousSnapshot.current = null;
      setActive(null);
      return;
    }

    const nextFeedback = createBoardMoveFeedback(
      previousSnapshot.current,
      snapshot,
    );
    previousSnapshot.current = snapshot;
    setActive(
      nextFeedback === null ? null : { snapshot, feedback: nextFeedback },
    );
  }, [snapshot]);

  useEffect(() => {
    if (feedback !== null && soundEnabled) {
      playMoveFeedbackSounds(feedback.colorChanges.map((disc) => disc.delayMs));
    }
  }, [feedback, soundEnabled]);

  return feedback;
}
