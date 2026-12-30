import { EQProfile, ParametricEQBand } from '../types/music';

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

function makeBands(gains: number[], q = 1.41): ParametricEQBand[] {
  return EQ_FREQUENCIES.map((frequency, index) => ({
    frequency,
    gain: gains[index] ?? 0,
    q,
  }));
}

export const BUILTIN_EQ_PROFILES: EQProfile[] = [
  {
    id: 'flat',
    name: 'Flat',
    category: 'Acoustic',
    preamp: 0,
    bands: makeBands([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  },
  {
    id: 'convx-signature',
    name: 'Convx Signature',
    category: 'Convx',
    preamp: -2.0,
    bands: makeBands([2.8, 2.2, 1.0, -0.4, 0.2, 0.8, 1.6, 2.4, 3.0, 2.2]),
  },
  {
    id: 'spatial-stage',
    name: '3D Stage',
    category: 'Convx',
    preamp: -1.8,
    bands: makeBands([1.5, 1.2, 0.4, -0.8, 0.5, 1.4, 2.6, 3.2, 2.8, 2.0]),
  },
  {
    id: 'pure-clarity',
    name: 'Pure Clarity',
    category: 'Convx',
    preamp: -1.5,
    bands: makeBands([-0.5, 0.0, 0.2, -0.4, 0.8, 1.8, 2.8, 3.4, 3.2, 2.4]),
  },
  {
    id: 'dolby-open',
    name: 'Dolby Open',
    category: 'Dolby Atmos',
    preamp: -2.2,
    bands: makeBands([2.0, 1.8, 1.2, 0.4, 0.6, 1.2, 2.0, 2.8, 3.4, 3.0]),
  },
  {
    id: 'dolby-rich',
    name: 'Dolby Rich',
    category: 'Dolby Atmos',
    preamp: -2.8,
    bands: makeBands([4.2, 3.6, 2.4, 1.0, 0.0, 0.4, 1.2, 2.0, 2.4, 1.6]),
  },
  {
    id: 'dolby-focused',
    name: 'Dolby Focused',
    category: 'Dolby Atmos',
    preamp: -1.6,
    bands: makeBands([0.6, 0.8, 0.4, 0.0, 1.2, 2.4, 3.0, 2.6, 1.6, 1.0]),
  },
  {
    id: 'dirac-music',
    name: 'Dirac Music',
    category: 'Dirac Audio',
    preamp: -2.0,
    bands: makeBands([2.4, 2.0, 1.0, -0.2, 0.0, 0.6, 1.4, 2.2, 2.6, 2.0]),
  },
  {
    id: 'dirac-movie',
    name: 'Dirac Movie',
    category: 'Dirac Audio',
    preamp: -2.5,
    bands: makeBands([4.0, 3.4, 1.8, 0.2, 0.8, 2.0, 2.6, 2.4, 2.0, 1.4]),
  },
  {
    id: 'dirac-game',
    name: 'Dirac Game',
    category: 'Dirac Audio',
    preamp: -2.2,
    bands: makeBands([3.2, 2.4, 0.8, -0.6, 0.4, 1.8, 3.2, 3.8, 3.4, 2.2]),
  },
  {
    id: 'bass-boost',
    name: 'Bass Boost',
    category: 'Acoustic',
    preamp: -4.2,
    bands: makeBands([6.0, 5.2, 3.8, 1.6, 0.2, 0.0, 0.0, 0.4, 0.8, 0.4]),
  },
  {
    id: 'soft-bass',
    name: 'Soft Bass',
    category: 'Acoustic',
    preamp: -2.4,
    bands: makeBands([3.4, 2.8, 1.8, 0.6, 0.0, 0.0, 0.4, 0.8, 1.0, 0.6]),
  },
  {
    id: 'acoustic',
    name: 'Acoustic',
    category: 'Acoustic',
    preamp: -1.8,
    bands: makeBands([1.8, 1.4, 0.8, 0.4, 1.2, 1.6, 2.0, 2.4, 2.2, 1.4]),
  },
  {
    id: 'electronic',
    name: 'Electronic',
    category: 'Acoustic',
    preamp: -3.0,
    bands: makeBands([4.6, 3.8, 1.8, -0.6, -0.4, 0.8, 1.8, 2.8, 3.8, 3.2]),
  },
  {
    id: 'rock',
    name: 'Rock',
    category: 'Acoustic',
    preamp: -2.6,
    bands: makeBands([3.6, 2.8, 1.2, -0.8, -0.6, 1.0, 2.4, 3.2, 3.4, 2.6]),
  },
  {
    id: 'pop',
    name: 'Pop',
    category: 'Acoustic',
    preamp: -2.0,
    bands: makeBands([1.4, 1.8, 1.2, 0.2, 1.4, 2.2, 2.6, 2.0, 1.6, 1.2]),
  },
  {
    id: 'jazz',
    name: 'Jazz',
    category: 'Acoustic',
    preamp: -1.8,
    bands: makeBands([2.2, 1.8, 1.0, 0.6, -0.4, 0.6, 1.4, 2.0, 2.4, 1.8]),
  },
  {
    id: 'voice',
    name: 'Voice',
    category: 'Acoustic',
    preamp: -1.2,
    bands: makeBands([-2.4, -1.6, -0.4, 0.8, 2.4, 3.4, 3.2, 2.0, 0.4, -0.8]),
  },
];

/**
 * Port of EQProfileImport.kt — validates and parses ParametricEQ .txt files
 * (e.g. AutoEq / EqualizerAPO format), rejecting UTF-8 BOM safely, files > 64KB,
 * and non-finite or out-of-range filter values.
 */
export function parseParametricEqFile(rawText: string, fileName = 'Imported Profile'): EQProfile {
  if (rawText.length > 65536) {
    throw new Error('Preset file exceeds the 64 KB limit.');
  }

  const cleaned = rawText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/);

  let preamp = 0;
  const bands: ParametricEQBand[] = [];

  const preampRegex = /^Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB/i;
  const filterRegex =
    /^Filter\s+\d+:\s*(ON|OFF)\s+(?:PK|LS|HS|LSC|HSC)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz\s+Gain\s*([+-]?\d+(?:\.\d+)?)\s*dB(?:\s+Q\s+(\d+(?:\.\d+)?))?/i;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const pMatch = preampRegex.exec(trimmed);
    if (pMatch) {
      const val = parseFloat(pMatch[1]);
      if (!Number.isFinite(val) || val < -24 || val > 24) {
        throw new Error('Preamp gain is out of valid range (-24 to +24 dB).');
      }
      preamp = val;
      continue;
    }

    const fMatch = filterRegex.exec(trimmed);
    if (fMatch) {
      const state = fMatch[1].toUpperCase();
      const fc = parseFloat(fMatch[2]);
      const gain = parseFloat(fMatch[3]);
      const q = fMatch[4] ? parseFloat(fMatch[4]) : 1.41;

      if (!Number.isFinite(fc) || fc < 10 || fc > 24000) {
        throw new Error(`Invalid filter center frequency: ${fc} Hz`);
      }
      if (!Number.isFinite(gain) || gain < -24 || gain > 24) {
        throw new Error(`Invalid filter gain: ${gain} dB`);
      }
      if (!Number.isFinite(q) || q <= 0 || q > 20) {
        throw new Error(`Invalid filter Q factor: ${q}`);
      }

      if (state === 'ON') {
        bands.push({ frequency: fc, gain, q });
      }
    }
  }

  if (bands.length === 0) {
    throw new Error('No valid ParametricEQ filters found in file.');
  }

  return {
    id: `imported-${Date.now()}`,
    name: fileName.replace(/\.txt$/i, ''),
    category: 'Custom',
    preamp,
    bands,
  };
}
