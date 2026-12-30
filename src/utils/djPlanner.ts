import { BeatGrid, DjMixPlan } from '../types/music';

/**
 * Port of DjMixPlanner.kt (validated against DjMixPlannerTest.kt):
 * - Missing grid or low confidence (< 0.15) falls back to PLAIN_CROSSFADE.
 * - Handles half-time / double-time octave ambiguity (e.g. 128 BPM vs 64 BPM -> 1.0x speed).
 * - Confident (>= 0.65) and within +/- 6% tempo gets FULL_DJ with incoming speed adjustment.
 * - Middling confidence (>= 0.25) and within +/- 6% gets SMART_CROSSFADE.
 * - Tempos too far apart (> 8%) fall back to PLAIN_CROSSFADE.
 */
export function planDjMix(
  outgoing: BeatGrid | null | undefined,
  incoming: BeatGrid | null | undefined,
  baseCrossfadeSec = 6,
): DjMixPlan {
  if (!outgoing || !incoming || outgoing.bpm <= 0 || incoming.bpm <= 0) {
    return {
      tier: 'PLAIN_CROSSFADE',
      incomingSpeedAdjustment: 1.0,
      crossfadeSec: baseCrossfadeSec,
      reason: 'Tempo grid unavailable — smooth crossfade',
    };
  }

  const minConfidence = Math.min(outgoing.confidence, incoming.confidence);
  if (minConfidence < 0.15) {
    return {
      tier: 'PLAIN_CROSSFADE',
      incomingSpeedAdjustment: 1.0,
      crossfadeSec: baseCrossfadeSec,
      reason: 'Low beat-grid confidence — plain crossfade',
    };
  }

  // Resolve octave ambiguity (0.5x, 1x, 2x)
  const candidates = [incoming.bpm, incoming.bpm * 2, incoming.bpm * 0.5];
  let bestRatio = outgoing.bpm / incoming.bpm;
  let bestDiff = Math.abs(1 - bestRatio);

  for (const candidateBpm of candidates) {
    const ratio = outgoing.bpm / candidateBpm;
    const diff = Math.abs(1 - ratio);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestRatio = ratio;
    }
  }

  if (bestDiff > 0.08) {
    return {
      tier: 'PLAIN_CROSSFADE',
      incomingSpeedAdjustment: 1.0,
      crossfadeSec: baseCrossfadeSec,
      reason: `Tempo delta too wide (${Math.round(outgoing.bpm)} vs ${Math.round(incoming.bpm)} BPM)`,
    };
  }

  if (minConfidence >= 0.65) {
    return {
      tier: 'FULL_DJ',
      incomingSpeedAdjustment: bestRatio,
      crossfadeSec: Math.max(4, Math.min(10, baseCrossfadeSec)),
      reason: `Beat-locked transition (${Math.round(outgoing.bpm)} BPM · ${(bestRatio * 100).toFixed(1)}% pitch)`,
    };
  }

  if (minConfidence >= 0.25) {
    return {
      tier: 'SMART_CROSSFADE',
      incomingSpeedAdjustment: bestRatio,
      crossfadeSec: baseCrossfadeSec,
      reason: `Tempo nudge (${Math.round(outgoing.bpm)} BPM)`,
    };
  }

  return {
    tier: 'PLAIN_CROSSFADE',
    incomingSpeedAdjustment: 1.0,
    crossfadeSec: baseCrossfadeSec,
    reason: 'Standard crossfade',
  };
}
