import { LyricLine, WordTimestamp } from '../types/music';

function parseTimestampToMs(minStr: string, secStr: string): number {
  const mins = parseInt(minStr, 10) || 0;
  const secs = parseFloat(secStr) || 0;
  return Math.round((mins * 60 + secs) * 1000);
}

const ROMANIZATION_MAP: Record<string, string> = {
  'Red horizon over concrete stone': 'R·e·d  ho·ri·zon  o·ver  con·crete  stone',
};

/**
 * Port of LyricsUtils.parseLyrics from Convx Android.
 * Supports:
 * 1) [mm:ss.xx]Rich <mm:ss.xx>word <mm:ss.xx>timings
 * 2) [mm:ss.xx]Plain text followed by <word:start:end> metadata lines
 */
export function parseLyrics(rawLrc?: string): LyricLine[] {
  if (!rawLrc || !rawLrc.trim()) return [];
  const rawLines = rawLrc.split(/\r?\n/);
  const parsed: LyricLine[] = [];

  const lineRegex = /^\[(\d{1,2}):(\d{2}(?:\.\d{1,3})?)\](.*)$/;
  const inlineWordRegex = /<(\d{1,2}):(\d{2}(?:\.\d{1,3})?)>([^<]*)/g;
  const trailingWordRegex = /<([^:>]+):([\d.]+):([\d.]+)>/g;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Check trailing word timings attached to previous lyric line
    if (trimmed.startsWith('<') && !trimmed.startsWith('[') && parsed.length > 0) {
      const words: WordTimestamp[] = [];
      let match: RegExpExecArray | null;
      while ((match = trailingWordRegex.exec(trimmed)) !== null) {
        words.push({
          word: match[1].trim(),
          startTime: parseFloat(match[2]),
          endTime: parseFloat(match[3]),
        });
      }
      if (words.length > 0) {
        const last = parsed[parsed.length - 1];
        last.words = [...(last.words ?? []), ...words];
        continue;
      }
    }

    const lineMatch = lineRegex.exec(trimmed);
    if (!lineMatch) continue;

    const timeMs = parseTimestampToMs(lineMatch[1], lineMatch[2]);
    const body = lineMatch[3].trim();

    const inlineWords: WordTimestamp[] = [];
    let wordMatch: RegExpExecArray | null;
    while ((wordMatch = inlineWordRegex.exec(body)) !== null) {
      const wordTimeSec = parseTimestampToMs(wordMatch[1], wordMatch[2]) / 1000;
      const wordText = wordMatch[3].trim();
      if (wordText) {
        inlineWords.push({
          word: wordText,
          startTime: wordTimeSec,
          endTime: wordTimeSec + 0.5,
        });
      }
    }

    for (let i = 0; i < inlineWords.length - 1; i++) {
      inlineWords[i].endTime = inlineWords[i + 1].startTime;
    }

    const cleanText =
      inlineWords.length > 0
        ? inlineWords.map((w) => w.word).join(' ')
        : body.replace(/<\d{1,2}:\d{2}(?:\.\d{1,3})?>/g, '').trim();

    parsed.push({
      timeMs,
      text: cleanText,
      romanized: ROMANIZATION_MAP[cleanText] ?? phoneticSyllables(cleanText),
      words: inlineWords.length > 0 ? inlineWords : undefined,
    });
  }

  return parsed.sort((a, b) => a.timeMs - b.timeMs);
}

function phoneticSyllables(text: string): string {
  return text
    .split(' ')
    .map((word) => word.toLowerCase())
    .join(' · ');
}

export function findActiveLyricIndex(lines: LyricLine[], currentTimeMs: number): number {
  if (lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].timeMs <= currentTimeMs) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}
