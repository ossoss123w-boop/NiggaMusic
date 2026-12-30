export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function joinByBullet(...parts: (string | undefined | null | false)[]): string {
  return parts.filter((p): p is string => Boolean(p && p.trim())).join(' · ');
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function generateWaveformPeaks(seedId: string, count = 44): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedId.length; i++) {
    hash ^= seedId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const peaks: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= i + 0x9e3779b9;
    hash = Math.imul(hash, 0x85ebca6b);
    const norm = ((hash >>> 0) % 1000) / 1000;
    const envelope = Math.sin((i / count) * Math.PI) * 0.35 + 0.65;
    peaks.push(Math.max(0.18, Math.min(1, norm * 0.72 * envelope + 0.2)));
  }
  return peaks;
}
