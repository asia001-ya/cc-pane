import type { CreateSessionOutcome } from "@/types";

export function unknownCreateSessionOutcome(sessionId: string): CreateSessionOutcome {
  return { sessionId, providerResolutionKnown: false };
}

export function normalizeCreateSessionOutcome(
  outcome: CreateSessionOutcome | string,
): CreateSessionOutcome {
  return typeof outcome === "string"
    ? unknownCreateSessionOutcome(outcome)
    : { ...outcome, providerResolutionKnown: outcome.providerResolutionKnown ?? false };
}
