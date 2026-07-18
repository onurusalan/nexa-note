import { useEffect, useState } from "react";
import { useRecoveryRepository } from "../app/RepositoryContext";
import { logDevError } from "../lib/errorMessages";
import { computeVersionHash } from "../lib/versionHash";
import { isRecoveryDraftMeaningfullyDifferent, type RecoveryDraft } from "../domain/version";

export type RecoveryDetectionState =
  | { status: "checking" }
  | { status: "none" }
  | { status: "found"; draft: RecoveryDraft };

/**
 * Checks for a recovery draft once per page load and compares its content
 * hash against the just-loaded canonical content — an identical draft
 * (the common case: the previous session's last autosave landed safely
 * and the draft simply hadn't been cleaned up yet, or already was) is
 * silently ignored rather than shown as "recoverable". See
 * docs/BACKUP_AND_RECOVERY.md "Recovery Detection".
 *
 * Never throws into the render tree — a failure here (including "no real
 * recovery repository is available", e.g. in a test harness) degrades to
 * `"none"` rather than breaking the page.
 */
export function useRecoveryDetection(
  pageId: string,
  canonicalTitle: string,
  canonicalContentJson: string,
  canonicalSchemaVersion: number,
): RecoveryDetectionState {
  const recoveryRepository = useRecoveryRepository();
  const [state, setState] = useState<RecoveryDetectionState>({ status: "checking" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "checking" });

    (async () => {
      try {
        const draft = await recoveryRepository.getDraft(pageId);
        if (cancelled) return;
        if (!draft) {
          setState({ status: "none" });
          return;
        }
        const canonicalHash = await computeVersionHash(
          canonicalTitle,
          canonicalContentJson,
          canonicalSchemaVersion,
        );
        if (cancelled) return;
        if (isRecoveryDraftMeaningfullyDifferent(draft, canonicalHash)) {
          setState({ status: "found", draft });
        } else {
          setState({ status: "none" });
        }
      } catch (error) {
        if (cancelled) return;
        logDevError("useRecoveryDetection", error);
        setState({ status: "none" });
      }
    })();

    return () => {
      cancelled = true;
    };
    // Runs once per page load against the just-loaded canonical snapshot,
    // not on every subsequent live edit — the point is to compare against
    // what was *already saved* before this session began.
  }, [recoveryRepository, pageId, canonicalTitle, canonicalContentJson, canonicalSchemaVersion]);

  return state;
}
