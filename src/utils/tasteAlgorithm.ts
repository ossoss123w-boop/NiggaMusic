import { Artist, ListenEvent, Playlist, Song } from '../types/music';

export type TrackLanguage = 'es' | 'en' | 'ar' | 'fr' | 'pt' | 'other';

export type TasteGenre =
  | 'rap'
  | 'reggaeton'
  | 'rock'
  | 'pop'
  | 'rnb'
  | 'electronic'
  | 'arabic'
  | 'flamenco'
  | 'regional';

export const LANGUAGE_LABELS: Record<TrackLanguage, string> = {
  es: 'Español',
  en: 'English',
  ar: 'العربية',
  fr: 'Français',
  pt: 'Português',
  other: 'Mix',
};

export const GENRE_LABELS: Record<TasteGenre, string> = {
  rap: 'Rap & Trap',
  reggaeton: 'Reggaeton & Urbano',
  rock: 'Rock & Alt',
  pop: 'Pop',
  rnb: 'R&B & Soul',
  electronic: 'Electronic',
  arabic: 'Árabe & Raï',
  flamenco: 'Flamenco & Rumba',
  regional: 'Regional & Global',
};

const SEED_LISTEN_IDS = new Set(['ev-1', 'ev-2', 'ev-3', 'ev-4']);
const SEED_LIKED_IDS = new Set(['song-1', 'song-5', 'song-9', 'song-11']);
const SEED_SEARCHES = new Set(['The Weeknd', 'Bad Bunny', 'Rosalía', 'Daft Punk']);
const SEED_PLAYLIST_IDS = new Set(['pl-midnight-glass', 'pl-dj-warm-to-peak', 'pl-focus-refraction']);
const SEED_CATALOG_IDS = new Set(Array.from({ length: 12 }, (_, i) => `song-${i + 1}`));

const BOILERPLATE_TERMS =
  /\b(youtube music|on this device|hi-quality audio|official video|official audio|official visualizer|visualizer|lyric video|lyrics|remix|live|single|ep|version|feat\.?|ft\.?)\b/gi;

// Arabic Unicode ranges
const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const SPANISH_DIACRITIC_RE = /[áéíóúüñ¿¡]/i;
const PORTUGUESE_DIACRITIC_RE = /[ãõ]/i;
const FRENCH_DIACRITIC_RE = /[àâçèêëîïôùûüÿœæ]/i;

const ARABIC_ARTISTS = [
  'elgrandetoto',
  'wegz',
  'marwan pablo',
  'marwan moussa',
  'abyusif',
  'amr diab',
  'sherine',
  'nancy ajram',
  'saad lamjarred',
  'tamer hosny',
  'elissa',
  'fairuz',
  'cheb khaled',
  'cheb hasni',
  'cheb bilal',
  'dystinct',
  'manal',
  'issam',
  'tagne',
  'draganov',
  'stormy',
  'lbenj',
  '7liwa',
  'dizzy dros',
  'balti',
  'mohamed ramadan',
  'cairokee',
  'sharmoofers',
  'soolking',
  'zahouania',
  'fadel shaker',
  'assala',
  'kadim al sahir',
  'hussain al jassmi',
  'tamer ashour',
  'ahmed saad',
  'afroto',
  'shabjdeed',
  'jadal',
  'mashrou leila',
];

const ARABIC_WORDS_RE =
  /\b(habibi|habibti|galbi|qalbi|albi|wallah|yalla|khouya|sahbi|zwin|zwina|bladi|omri|layali|leila|nour|salam|dunya|donia|maktoub|mawal|dabke|rai|raï|chaabi|gnawa|tarab|darija|mahraganat|arabic|árabe|arabe|aghani|ana|enta|enti|hobi)\b/i;

const SPANISH_ARTISTS = [
  'beny jr',
  'morad',
  'bad bunny',
  'rosalia',
  'rosalía',
  'quevedo',
  'feid',
  'rauw alejandro',
  'karol g',
  'myke towers',
  'eladio carrion',
  'eladio carrión',
  'duki',
  'bizarrap',
  'anuel',
  'jc reyes',
  'omar montes',
  'dellafuente',
  'c. tangana',
  'c tangana',
  'tangana',
  'nathy peluso',
  'nicki nicole',
  'tiago pzk',
  'trueno',
  'kidd keo',
  'yung beef',
  'kaydy cain',
  'c.r.o',
  'ysy a',
  'paulo londra',
  'milo j',
  'peso pluma',
  'natanael cano',
  'junior h',
  'fuerza regida',
  'ozuna',
  'daddy yankee',
  'nicky jam',
  'j balvin',
  'maluma',
  'arcangel',
  'arcángel',
  'mora',
  'tainy',
  'saiko',
  'rvfv',
  'maikel delacalle',
  'canelita',
  'camaron',
  'camarón',
  'estopa',
  'extremoduro',
  'marea',
  'la fuga',
  'platero',
  'fito',
  'heroes del silencio',
  'héroes del silencio',
  'soda stereo',
  'maná',
  'barricada',
  'los suaves',
  'melendi',
  'alejandro sanz',
  'pablo alboran',
  'aitana',
  'lola indigo',
  'sen senra',
  'rojuu',
  'la zowi',
  'bb trickz',
  'recycled j',
  'natos y waor',
  'sfdk',
  'kase.o',
  'ayax',
  'prok',
  'tote king',
  'nach',
  'foyone',
  'fernandocosta',
  'shotta',
  'don omar',
  'wisin',
  'yandel',
  'chencho',
  'sech',
  'romeo santos',
  'shakira',
  'sebastian yatra',
  'el barrio',
  'niña pastori',
  'fondo flamenco',
  'ketama',
  'los chichos',
];

const SPANISH_WORDS_RE =
  /\b(el|la|los|las|un|una|unos|unas|de|del|al|con|sin|para|por|que|qué|como|cómo|cuando|cuándo|donde|dónde|quien|todo|nada|siempre|nunca|solo|sola|noche|dia|día|vida|amor|corazon|corazón|fuego|loco|loca|calle|barrio|gente|mano|cielo|luna|tiempo|quiero|tengo|estoy|eres|soy|voy|dime|dame|mira|oye|baila|perreo|reggaeton|reggaetón|español|espanol|castellano|latino|flamenco|rumba|cumbia|bachata|salsa|urbano|corrido|corridos|tumbado|tumbados|malianteo|tiradera|mami|papi|bebe|bebé|chica|chico|beso|besos|te amo|mi|tu|su|nos|eso|esta|este|hoy|ayer|mañana|verdad|mentira|alma|sueño|sueno|musica|música|cancion|canción|canciones)\b/gi;

const FRENCH_ARTISTS = [
  'pnl',
  'ninho',
  'jul',
  'niska',
  'booba',
  'damso',
  'nekfeu',
  'stromae',
  'aya nakamura',
  'gims',
  'kaaris',
  'sch',
  'sdm',
  'tiakola',
  'werenoi',
  'freeze corleone',
  'ziak',
  'plk',
  'gazo',
  'hamza',
  'shay',
  'dadju',
];

const FRENCH_WORDS_RE =
  /\b(je|tu|il|elle|nous|vous|des|du|une|avec|sans|pour|dans|sur|sous|mon|ton|son|ma|ta|sa|mes|tes|ses|rien|tout|toujours|jamais|nuit|coeur|cœur|rue|frère|frere|moi|toi|français|francais|rap français)\b/gi;

const PORTUGUESE_ARTISTS = [
  'anitta',
  'matue',
  'matuê',
  'teto',
  'wiu',
  'orochi',
  'alok',
  'ludmilla',
  'mc ryan',
  'kevin o chris',
  'luisa sonza',
  'gusttavo lima',
];

const PORTUGUESE_WORDS_RE =
  /\b(não|nao|você|voce|meu|minha|seu|sua|teu|tua|coração|coracao|noite|tudo|baile|sertanejo|pagode|favela|português|portugues|brasil)\b/gi;

const ENGLISH_ARTISTS = [
  'the weeknd',
  'drake',
  'kendrick lamar',
  'eminem',
  'travis scott',
  'kanye west',
  'taylor swift',
  'billie eilish',
  'dua lipa',
  'ariana grande',
  'bruno mars',
  'ed sheeran',
  'post malone',
  'sza',
  'frank ocean',
  'arctic monkeys',
  'nirvana',
  'metallica',
  'ac/dc',
  'queen',
  'radiohead',
  'linkin park',
  'coldplay',
  'foo fighters',
  'red hot chili peppers',
  'green day',
  'blink-182',
  'central cee',
  'dave',
  'stormzy',
  'playboi carti',
  'future',
  '21 savage',
  'metro boomin',
  'daft punk',
  'fred again',
  'calvin harris',
  'kairo vance',
  'mira solis',
  'vesper tide',
  'monolith unit',
  'soren & the glass',
  'tala dunes',
];

const ENGLISH_WORDS_RE =
  /\b(the|and|you|your|with|for|from|this|that|what|when|where|why|how|all|out|about|into|over|under|love|heart|night|time|life|day|eyes|mind|soul|away|back|down|high|low|feel|know|want|need|never|always|forever|don't|dont|can't|cant|won't|wont|i'm|im|you're|my|our|their|english|hits|songs|music)\b/gi;

const GENRE_KEYWORDS: Record<TasteGenre, string[]> = {
  rap: [
    'rap',
    'hip hop',
    'hip-hop',
    'hiphop',
    'trap',
    'drill',
    'freestyle',
    'cypher',
    'boom bap',
    'boombap',
    'barras',
    'tiradera',
    'malianteo',
    'gangsta',
    'afrotrap',
    'arda',
    'asap rocky',
    'a$ap rocky',
    'beny jr',
    'morad',
    'kidd keo',
    'yung beef',
    'kaydy cain',
    'natos y waor',
    'natos',
    'waor',
    'sfdk',
    'kase.o',
    'ayax',
    'prok',
    'tote king',
    'nach',
    'foyone',
    'fernandocosta',
    'shotta',
    'jc reyes',
    'duki',
    'trueno',
    'c.r.o',
    'ysy a',
    'milo j',
    'eladio carrion',
    'eladio carrión',
    'anuel',
    'eminem',
    'kendrick',
    'drake',
    'travis scott',
    'kanye',
    'j cole',
    '50 cent',
    '2pac',
    'tupac',
    'biggie',
    'snoop',
    'nas',
    'jay-z',
    'future',
    'metro boomin',
    'playboi carti',
    'lil baby',
    '21 savage',
    'central cee',
    'dave',
    'stormzy',
    'skepta',
    'pnl',
    'ninho',
    'booba',
    'damso',
    'freeze corleone',
    'gazo',
    'elgrandetoto',
    'wegz',
    'marwan pablo',
    'abyusif',
    'shabjdeed',
    'dizzy dros',
  ],
  rock: [
    'rock',
    'rocky',
    'punk',
    'metal',
    'grunge',
    'hardcore',
    'heavy metal',
    'thrash',
    'indie rock',
    'alt rock',
    'alternative',
    'post-punk',
    'shoegaze',
    'nirvana',
    'metallica',
    'ac/dc',
    'acdc',
    'queen',
    'arctic monkeys',
    'the strokes',
    'foo fighters',
    'linkin park',
    'green day',
    'blink-182',
    'red hot chili',
    'radiohead',
    'oasis',
    'blur',
    'rolling stones',
    'the beatles',
    'led zeppelin',
    'pink floyd',
    'guns n roses',
    'iron maiden',
    'megadeth',
    'slipknot',
    'system of a down',
    'korn',
    'deftones',
    'rammstein',
    'extremoduro',
    'heroes del silencio',
    'héroes del silencio',
    'marea',
    'la fuga',
    'platero',
    'fito',
    'barricada',
    'los suaves',
    'soda stereo',
    'caifanes',
    'molotov',
    'babasonicos',
    'maná',
    'muse',
    'the killers',
    'paramore',
    'evanescence',
    'cairokee',
    'jadal',
    'mashrou leila',
  ],
  reggaeton: [
    'reggaeton',
    'reggaetón',
    'perreo',
    'dembow',
    'urbano',
    'bad bunny',
    'feid',
    'karol g',
    'rauw alejandro',
    'myke towers',
    'ozuna',
    'daddy yankee',
    'nicky jam',
    'j balvin',
    'maluma',
    'arcangel',
    'arcángel',
    'mora',
    'saiko',
    'quevedo',
    'rvfv',
    'omar montes',
    'sech',
    'chencho',
    'wisin',
    'yandel',
    'don omar',
    'tego calderon',
  ],
  pop: [
    'pop',
    'synth-pop',
    'ambient pop',
    'indie pop',
    'dance pop',
    'k-pop',
    'kpop',
    'taylor swift',
    'dua lipa',
    'billie eilish',
    'ariana grande',
    'ed sheeran',
    'harry styles',
    'olivia rodrigo',
    'sabrina carpenter',
    'coldplay',
    'aitana',
    'lola indigo',
    'rosalia',
    'rosalía',
    'shakira',
    'sebastian yatra',
    'stromae',
    'aya nakamura',
    'soren & the glass',
  ],
  rnb: [
    'r&b',
    'rnb',
    'alt r&b',
    'soul',
    'neo-soul',
    'the weeknd',
    'sza',
    'frank ocean',
    'brent faiyaz',
    'summer walker',
    'khalid',
    'daniel caesar',
    'giveon',
    'partynextdoor',
    'bryson tiller',
    'bruno mars',
    'usher',
    'alicia keys',
    'mira solis',
    'sen senra',
    'maikel delacalle',
    'recycled j',
  ],
  electronic: [
    'electronic',
    'electronica',
    'electrónica',
    'techno',
    'house',
    'organic house',
    'deep house',
    'tech house',
    'edm',
    'trance',
    'dubstep',
    'drum and bass',
    'dnb',
    'synthwave',
    'phonk',
    'downtempo',
    'ambient',
    'lo-fi',
    'lofi',
    'daft punk',
    'bizarrap',
    'fred again',
    'calvin harris',
    'david guetta',
    'tiesto',
    'martin garrix',
    'skrillex',
    'disclosure',
    'peggy gou',
    'kairo vance',
    'monolith unit',
    'vesper tide',
    'tala dunes',
  ],
  arabic: [
    'arabic',
    'árabe',
    'arabe',
    'rai',
    'raï',
    'chaabi',
    'gnawa',
    'dabke',
    'tarab',
    'oriental',
    'maghreb',
    'darija',
    'khaleeji',
    'mahraganat',
    'amr diab',
    'sherine',
    'nancy ajram',
    'saad lamjarred',
    'tamer hosny',
    'elissa',
    'fairuz',
    'cheb khaled',
    'cheb hasni',
    'cheb bilal',
    'dystinct',
    'manal',
    'issam',
    'soolking',
  ],
  flamenco: [
    'flamenco',
    'rumba',
    'buleria',
    'bulería',
    'estopa',
    'camaron',
    'camarón',
    'paco de lucia',
    'canelita',
    'los chichos',
    'ketama',
    'el barrio',
    'niña pastori',
    'fondo flamenco',
    'dellafuente',
    'c. tangana',
  ],
  regional: [
    'corrido',
    'corridos',
    'tumbado',
    'tumbados',
    'sierreño',
    'banda',
    'mariachi',
    'bachata',
    'salsa',
    'cumbia',
    'vallenato',
    'afrobeats',
    'dancehall',
    'reggae',
    'peso pluma',
    'natanael cano',
    'junior h',
    'fuerza regida',
    'romeo santos',
    'marc anthony',
    'burna boy',
    'wizkid',
    'rema',
    'bob marley',
  ],
};

function normalizeText(text: string): string {
  return text.toLowerCase().replace(BOILERPLATE_TERMS, ' ').replace(/\s+/g, ' ').trim();
}

function includesArtistOrPhrase(haystack: string, needle: string): boolean {
  if (needle.length <= 3) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu').test(haystack);
  }
  return haystack.includes(needle);
}

export function detectTextLanguage(rawText: string): {
  language: TrackLanguage;
  confidence: number;
  scores: Record<TrackLanguage, number>;
} {
  const scores: Record<TrackLanguage, number> = {
    es: 0,
    en: 0,
    ar: 0,
    fr: 0,
    pt: 0,
    other: 0,
  };

  if (!rawText || !rawText.trim()) {
    return { language: 'other', confidence: 0, scores };
  }

  const cleaned = normalizeText(rawText);

  if (ARABIC_SCRIPT_RE.test(rawText)) {
    scores.ar += 12;
  }
  for (const artist of ARABIC_ARTISTS) {
    if (includesArtistOrPhrase(cleaned, artist)) scores.ar += 6;
  }
  if (ARABIC_WORDS_RE.test(cleaned)) {
    scores.ar += 4;
  }

  if (SPANISH_DIACRITIC_RE.test(rawText) && !PORTUGUESE_DIACRITIC_RE.test(rawText)) {
    scores.es += 4;
  }
  for (const artist of SPANISH_ARTISTS) {
    if (includesArtistOrPhrase(cleaned, artist)) scores.es += 6;
  }
  const esMatches = cleaned.match(SPANISH_WORDS_RE);
  if (esMatches) {
    scores.es += Math.min(10, esMatches.length * 2.2);
  }

  if (PORTUGUESE_DIACRITIC_RE.test(rawText)) {
    scores.pt += 5;
  }
  for (const artist of PORTUGUESE_ARTISTS) {
    if (includesArtistOrPhrase(cleaned, artist)) scores.pt += 6;
  }
  const ptMatches = cleaned.match(PORTUGUESE_WORDS_RE);
  if (ptMatches) {
    scores.pt += Math.min(9, ptMatches.length * 2.5);
  }

  if (FRENCH_DIACRITIC_RE.test(rawText) && !SPANISH_DIACRITIC_RE.test(rawText)) {
    scores.fr += 3;
  }
  for (const artist of FRENCH_ARTISTS) {
    if (includesArtistOrPhrase(cleaned, artist)) scores.fr += 6;
  }
  const frMatches = cleaned.match(FRENCH_WORDS_RE);
  if (frMatches) {
    scores.fr += Math.min(9, frMatches.length * 2.2);
  }

  for (const artist of ENGLISH_ARTISTS) {
    if (includesArtistOrPhrase(cleaned, artist)) scores.en += 6;
  }
  const enMatches = cleaned.match(ENGLISH_WORDS_RE);
  if (enMatches) {
    scores.en += Math.min(9, enMatches.length * 2.1);
  }

  const ranked = (Object.entries(scores) as [TrackLanguage, number][])
    .filter(([lang]) => lang !== 'other')
    .sort((a, b) => b[1] - a[1]);

  const [bestLang, bestScore] = ranked[0];
  const secondScore = ranked[1]?.[1] ?? 0;

  if (bestScore < 2) {
    return { language: 'other', confidence: 0, scores };
  }

  const confidence = Math.min(1, bestScore / Math.max(4, bestScore + secondScore * 0.5));
  return { language: bestLang, confidence, scores };
}

export function detectTrackLanguage(song: Pick<Song, 'title' | 'artist' | 'album' | 'genre' | 'lyricsLrc'>): TrackLanguage {
  const safeAlbum =
    song.album && !/^(youtube music|on this device|single|ep)$/i.test(song.album) ? song.album : '';
  const safeGenre = song.genre && !/^(youtube music|local audio)$/i.test(song.genre) ? song.genre : '';
  const lyricsSample = song.lyricsLrc ? song.lyricsLrc.slice(0, 420) : '';
  const combined = `${song.artist} ${song.title} ${safeAlbum} ${safeGenre} ${lyricsSample}`;
  return detectTextLanguage(combined).language;
}

export function detectTextGenres(rawText: string): {
  primary: TasteGenre | null;
  scores: Partial<Record<TasteGenre, number>>;
} {
  const cleaned = rawText.toLowerCase();
  const scores: Partial<Record<TasteGenre, number>> = {};

  // Handle "A$AP Rocky" explicitly before generic "rocky" -> rock check
  const hasAsapRocky = /\ba\$?ap\s+rocky\b/i.test(cleaned);
  const textForGenre = hasAsapRocky ? cleaned.replace(/\ba\$?ap\s+rocky\b/gi, 'asap rocky') : cleaned;

  for (const [genre, keywords] of Object.entries(GENRE_KEYWORDS) as [TasteGenre, string[]][]) {
    let total = 0;
    for (const kw of keywords) {
      if (genre === 'rock' && kw === 'rocky' && hasAsapRocky) continue;
      if (includesArtistOrPhrase(textForGenre, kw)) {
        total += kw.length <= 4 ? 2.2 : 3.2;
      }
    }
    if (total > 0) {
      scores[genre] = total;
    }
  }

  if (ARABIC_SCRIPT_RE.test(rawText)) {
    scores.arabic = (scores.arabic ?? 0) + 2.5;
  }

  const ordered = (Object.entries(scores) as [TasteGenre, number][]).sort((a, b) => b[1] - a[1]);
  return {
    primary: ordered[0]?.[0] ?? null,
    scores,
  };
}

export function detectTrackGenres(song: Pick<Song, 'title' | 'artist' | 'album' | 'genre'>): Partial<Record<TasteGenre, number>> {
  const safeAlbum =
    song.album && !/^(youtube music|on this device|single|ep)$/i.test(song.album) ? song.album : '';
  const safeGenre = song.genre && !/^(youtube music|local audio)$/i.test(song.genre) ? song.genre : '';
  return detectTextGenres(`${song.artist} ${song.title} ${safeGenre} ${safeAlbum}`).scores;
}

export interface UserTasteProfile {
  hasPersonalSignals: boolean;
  signature: string;
  languageShares: Record<TrackLanguage, number>;
  dominantLanguages: TrackLanguage[];
  isStrictSingleLanguage: boolean;
  primaryLanguage: TrackLanguage | null;
  genreShares: Partial<Record<TasteGenre, number>>;
  topGenres: { genre: TasteGenre; label: string; weight: number }[];
  topArtists: { name: string; weight: number }[];
  skippedSongIds: Set<string>;
  likedSongIds: Set<string>;
  recentPlayedSongIds: Set<string>;
  bpmSweetSpot: number;
  summaryBadge: string;
  languageModeLabel: string;
}

interface BuildProfileInput {
  songs: Song[];
  artists: Artist[];
  playlists: Playlist[];
  likedSongIds: string[];
  subscribedArtistIds: string[];
  searchHistory: string[];
  listenHistory: ListenEvent[];
}

export function buildUserTasteProfile(input: BuildProfileInput): UserTasteProfile {
  const songById = new Map<string, Song>();
  for (const s of input.songs) songById.set(s.id, s);

  const realListenEvents = input.listenHistory.filter((ev) => !SEED_LISTEN_IDS.has(ev.id));
  const realSearches = input.searchHistory.filter((q) => !SEED_SEARCHES.has(q));
  const realPlaylists = input.playlists.filter((p) => !SEED_PLAYLIST_IDS.has(p.id));
  const realLikes = input.likedSongIds.filter((id) => !SEED_LIKED_IDS.has(id));
  const hasRealRemoteSongs = input.songs.some((s) => Boolean(s.videoId) && !SEED_CATALOG_IDS.has(s.id));

  const hasPersonalSignals =
    realListenEvents.length > 0 ||
    realSearches.length > 0 ||
    realPlaylists.length > 0 ||
    realLikes.length > 0 ||
    hasRealRemoteSongs;

  const activeListens = hasPersonalSignals ? realListenEvents : input.listenHistory;
  const activeSearches = hasPersonalSignals ? realSearches : input.searchHistory;
  const activePlaylists = hasPersonalSignals ? realPlaylists : input.playlists;
  const activeLikes = hasPersonalSignals
    ? input.likedSongIds.filter(
        (id) => !SEED_LIKED_IDS.has(id) || activeListens.some((ev) => ev.songId === id),
      )
    : input.likedSongIds;

  const likedSet = new Set(activeLikes);
  const skippedSongIds = new Set<string>();
  const recentPlayedSongIds = new Set(activeListens.slice(0, 4).map((ev) => ev.songId));

  const langWeights: Record<TrackLanguage, number> = {
    es: 0,
    en: 0,
    ar: 0,
    fr: 0,
    pt: 0,
    other: 0,
  };
  const genreWeights: Partial<Record<TasteGenre, number>> = {};
  const artistWeights = new Map<string, { name: string; weight: number }>();

  let bpmSum = 0;
  let bpmWeightSum = 0;

  const addArtistWeight = (rawName: string, w: number) => {
    const clean = rawName.split(',')[0]?.split('&')[0]?.trim() || rawName.trim();
    if (!clean || /^(youtube music|local file|unknown)$/i.test(clean)) return;
    const key = clean.toLowerCase();
    const prev = artistWeights.get(key);
    artistWeights.set(key, { name: prev?.name || clean, weight: (prev?.weight ?? 0) + w });
  };

  const applySongSignal = (song: Song, weight: number, includeArtist = true) => {
    if (weight <= 0) return;

    const lang = detectTrackLanguage(song);
    if (lang !== 'other') {
      langWeights[lang] += weight;
    }

    const gScores = detectTrackGenres(song);
    const entries = Object.entries(gScores) as [TasteGenre, number][];
    if (entries.length > 0) {
      const maxG = Math.max(...entries.map(([, v]) => v));
      for (const [g, val] of entries) {
        genreWeights[g] = (genreWeights[g] ?? 0) + weight * (val / Math.max(1, maxG));
      }
    }

    if (includeArtist) {
      addArtistWeight(song.artist, weight);
    }

    if (song.beatGrid?.bpm > 0) {
      bpmSum += song.beatGrid.bpm * weight;
      bpmWeightSum += weight;
    }
  };

  const now = Date.now();
  const playCountById = new Map<string, number>();
  for (const ev of activeListens) {
    playCountById.set(ev.songId, (playCountById.get(ev.songId) ?? 0) + 1);
  }

  // 1. Listening history (with recency decay and skip vs completion weighting)
  for (const ev of activeListens) {
    const song = songById.get(ev.songId);
    if (!song) continue;

    const ageHours = Math.max(0, (now - ev.playedAt) / (1000 * 60 * 60));
    const recency = Math.exp(-ageHours / 168); // ~1 week decay
    const isLiked = likedSet.has(song.id);
    const totalPlays = playCountById.get(song.id) ?? 1;

    // If user explicitly skipped under 12s (and didn't like/replay), treat as skip penalty
    if (ev.listenedSec > 0 && ev.listenedSec < 12 && !isLiked && totalPlays <= 1) {
      skippedSongIds.add(song.id);
      continue;
    }

    let engagement = 0.9; // immediate provisional weight at 0s
    if (ev.listenedSec >= 12) {
      const ratio = song.durationSec > 0 ? ev.listenedSec / song.durationSec : 0.5;
      engagement = ratio >= 0.6 || ev.listenedSec >= 75 ? 1.7 : 1.2;
    }
    const repeatBonus = Math.min(1.8, 1 + (totalPlays - 1) * 0.25);
    applySongSignal(song, recency * engagement * repeatBonus, true);
  }

  // 2. Liked songs
  for (const id of activeLikes) {
    const song = songById.get(id);
    if (song) applySongSignal(song, 2.4, true);
  }

  // 3. Playlists (capped per playlist so big imports inform taste without overpowering recent plays)
  for (const pl of activePlaylists) {
    const perTrackWeight = Math.min(1.1, 8 / Math.max(4, pl.songIds.length));
    for (const id of pl.songIds.slice(0, 40)) {
      const song = songById.get(id);
      if (song) applySongSignal(song, perTrackWeight, true);
    }
  }

  // 4. Subscribed catalog artists
  for (const artId of input.subscribedArtistIds) {
    if (hasPersonalSignals && (artId === 'art-kairo' || artId === 'art-mira')) continue;
    const art = input.artists.find((a) => a.id === artId);
    if (art) {
      addArtistWeight(art.name, 2.0);
      const artSong = input.songs.find((s) => s.artistId === art.id);
      if (artSong) applySongSignal(artSong, 1.4, false);
    }
  }

  // 5. Recent search history (immediate adaptation when searching "arda", "rock", "rap español", etc.)
  activeSearches.forEach((query, idx) => {
    const decay = Math.max(0.45, 1.5 - idx * 0.14);
    const langRes = detectTextLanguage(query);
    if (langRes.language !== 'other') {
      langWeights[langRes.language] += decay * 1.4;
    }
    const genreRes = detectTextGenres(query);
    const entries = Object.entries(genreRes.scores) as [TasteGenre, number][];
    if (entries.length > 0) {
      const maxG = Math.max(...entries.map(([, v]) => v));
      for (const [g, val] of entries) {
        genreWeights[g] = (genreWeights[g] ?? 0) + decay * 1.5 * (val / Math.max(1, maxG));
      }
    }
    // If query looks like an artist name (not pure generic genre words), boost artist affinity
    if (!/^(rap|rock|pop|hip hop|reggaeton|arabic|musica|music|hits)$/i.test(query.trim())) {
      addArtistWeight(query.trim(), decay * 1.1);
    }
  });

  // Normalize language shares
  const recognizedLangs: TrackLanguage[] = ['es', 'en', 'ar', 'fr', 'pt'];
  const totalLangWeight = recognizedLangs.reduce((sum, l) => sum + langWeights[l], 0);
  const languageShares: Record<TrackLanguage, number> = {
    es: 0,
    en: 0,
    ar: 0,
    fr: 0,
    pt: 0,
    other: 0,
  };

  if (totalLangWeight > 0) {
    for (const l of recognizedLangs) {
      languageShares[l] = langWeights[l] / totalLangWeight;
    }
  }

  const dominantLanguages = recognizedLangs
    .filter((l) => languageShares[l] >= 0.14)
    .sort((a, b) => languageShares[b] - languageShares[a]);

  const primaryLanguage = dominantLanguages[0] ?? null;
  const isStrictSingleLanguage =
    dominantLanguages.length === 1 || (primaryLanguage !== null && languageShares[primaryLanguage] >= 0.82);

  // Normalize genres
  const totalGenreWeight = Object.values(genreWeights).reduce((s, v) => s + (v ?? 0), 0);
  const genreShares: Partial<Record<TasteGenre, number>> = {};
  if (totalGenreWeight > 0) {
    for (const [g, val] of Object.entries(genreWeights) as [TasteGenre, number][]) {
      genreShares[g] = val / totalGenreWeight;
    }
  }

  const topGenres = (Object.entries(genreShares) as [TasteGenre, number][])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([genre, weight]) => ({
      genre,
      label: GENRE_LABELS[genre],
      weight,
    }));

  const topArtists = Array.from(artistWeights.values())
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 6);

  const bpmSweetSpot = bpmWeightSum > 0 ? Math.round(bpmSum / bpmWeightSum) : 112;

  const languageModeLabel =
    dominantLanguages.length === 0
      ? 'Global Mix'
      : isStrictSingleLanguage && primaryLanguage
        ? `Solo ${LANGUAGE_LABELS[primaryLanguage]}`
        : dominantLanguages.map((l) => LANGUAGE_LABELS[l]).join(' · ');

  const topGenreText = topGenres
    .slice(0, 2)
    .map((g) => g.label.split(' & ')[0])
    .join(' & ');

  const summaryBadge =
    topGenreText && dominantLanguages.length > 0
      ? `${topGenreText} · ${languageModeLabel}`
      : topGenreText || languageModeLabel;

  const sigParts = [
    hasPersonalSignals ? 'P' : 'S',
    dominantLanguages.map((l) => `${l}:${Math.round(languageShares[l] * 10)}`).join(','),
    topGenres.slice(0, 3).map((g) => `${g.genre}:${Math.round(g.weight * 10)}`).join(','),
    topArtists.slice(0, 3).map((a) => a.name.toLowerCase()).join(','),
  ];

  return {
    hasPersonalSignals,
    signature: sigParts.join('|'),
    languageShares,
    dominantLanguages,
    isStrictSingleLanguage,
    primaryLanguage,
    genreShares,
    topGenres,
    topArtists,
    skippedSongIds,
    likedSongIds: likedSet,
    recentPlayedSongIds,
    bpmSweetSpot,
    summaryBadge,
    languageModeLabel,
  };
}

export function scoreTrackForTaste(song: Song, profile: UserTasteProfile): number {
  let score = 0;

  // 1. Language fit
  const lang = detectTrackLanguage(song);
  if (profile.dominantLanguages.length > 0) {
    if (profile.isStrictSingleLanguage && profile.primaryLanguage) {
      if (lang === profile.primaryLanguage) {
        score += 42;
      } else if (lang === 'other') {
        score -= 6;
      } else {
        score -= 120;
      }
    } else {
      const share = profile.languageShares[lang] ?? 0;
      if (profile.dominantLanguages.includes(lang)) {
        score += 22 + share * 26;
      } else if (lang === 'other') {
        score -= 4;
      } else {
        score -= 65;
      }
    }
  }

  // 2. Genre fit
  const trackGenres = detectTrackGenres(song);
  const genreKeys = Object.keys(trackGenres) as TasteGenre[];
  if (genreKeys.length > 0) {
    let bestGenreScore = 0;
    for (const g of genreKeys) {
      const userShare = profile.genreShares[g] ?? 0;
      bestGenreScore += userShare * 34;
    }
    score += Math.min(40, bestGenreScore);
  }

  // 3. Artist affinity
  const artistLower = song.artist.toLowerCase();
  const titleLower = song.title.toLowerCase();
  profile.topArtists.forEach((top, idx) => {
    const needle = top.name.toLowerCase();
    if (artistLower.includes(needle) || titleLower.includes(needle)) {
      score += Math.max(10, 28 - idx * 4);
    }
  });

  // 4. BPM harmony
  if (song.beatGrid?.bpm > 0) {
    score += Math.max(0, 6 * (1 - Math.abs(song.beatGrid.bpm - profile.bpmSweetSpot) / 45));
  }

  // 5. Skips & recent repetition control
  if (profile.skippedSongIds.has(song.id)) {
    score -= 55;
  }
  if (profile.recentPlayedSongIds.has(song.id)) {
    score -= 10;
  }
  if (profile.likedSongIds.has(song.id)) {
    score += 4;
  }

  return score;
}

export function rankTracksByTaste(
  candidates: Song[],
  profile: UserTasteProfile,
  options: {
    limit?: number;
    maxPerArtist?: number;
    strictLanguageFilter?: boolean;
  } = {},
): Song[] {
  const { limit = 20, maxPerArtist = 3, strictLanguageFilter = true } = options;

  const deduped = new Map<string, Song>();
  for (const s of candidates) {
    if (!deduped.has(s.id)) deduped.set(s.id, s);
  }
  let pool = Array.from(deduped.values());

  // Enforce strict single-language filtering when user only listens to one language and pool has enough matches
  if (strictLanguageFilter && profile.isStrictSingleLanguage && profile.primaryLanguage) {
    const strictMatches = pool.filter((s) => detectTrackLanguage(s) === profile.primaryLanguage);
    if (strictMatches.length >= 4) {
      pool = strictMatches;
    } else {
      const relaxedMatches = pool.filter((s) => {
        const l = detectTrackLanguage(s);
        return l === profile.primaryLanguage || l === 'other';
      });
      if (relaxedMatches.length >= 4) pool = relaxedMatches;
    }
  } else if (strictLanguageFilter && profile.dominantLanguages.length > 0) {
    const allowedSet = new Set(profile.dominantLanguages);
    const inAllowed = pool.filter((s) => allowedSet.has(detectTrackLanguage(s)));
    if (inAllowed.length >= 6) {
      pool = inAllowed;
    }
  }

  const scored = pool
    .map((song) => ({
      song,
      lang: detectTrackLanguage(song),
      score: scoreTrackForTaste(song, profile),
    }))
    .sort((a, b) => b.score - a.score);

  // If multilingual listener (e.g. Spanish + English + Arabic), interleave languages proportionally
  if (!profile.isStrictSingleLanguage && profile.dominantLanguages.length > 1) {
    const buckets = new Map<TrackLanguage, typeof scored>();
    for (const lang of profile.dominantLanguages) {
      buckets.set(lang, []);
    }
    const rest: typeof scored = [];
    for (const item of scored) {
      const b = buckets.get(item.lang);
      if (b) b.push(item);
      else rest.push(item);
    }

    const activeLangs = profile.dominantLanguages.filter((l) => (buckets.get(l)?.length ?? 0) > 0);
    if (activeLangs.length > 1) {
      const result: Song[] = [];
      const artistCounts = new Map<string, number>();
      const cursors = new Map<TrackLanguage, number>();
      for (const l of activeLangs) cursors.set(l, 0);

      // Weighted round-robin schedule based on languageShares
      const schedule: TrackLanguage[] = [];
      for (const l of activeLangs) {
        const slots = Math.max(1, Math.round((profile.languageShares[l] || 0.2) * 5));
        for (let i = 0; i < slots; i++) schedule.push(l);
      }

      let safety = 0;
      let schedIdx = 0;
      while (result.length < limit && safety < scored.length * 3) {
        safety++;
        const lang = schedule[schedIdx % schedule.length];
        schedIdx++;
        const list = buckets.get(lang) ?? [];
        let c = cursors.get(lang) ?? 0;
        let picked = false;
        while (c < list.length) {
          const cand = list[c].song;
          c++;
          const artKey = cand.artist.split(',')[0].trim().toLowerCase();
          const cnt = artistCounts.get(artKey) ?? 0;
          if (cnt < maxPerArtist) {
            artistCounts.set(artKey, cnt + 1);
            result.push(cand);
            picked = true;
            break;
          }
        }
        cursors.set(lang, c);
        if (!picked && activeLangs.every((l) => (cursors.get(l) ?? 0) >= (buckets.get(l)?.length ?? 0))) {
          break;
        }
      }

      for (const item of [...scored, ...rest]) {
        if (result.length >= limit) break;
        if (result.some((r) => r.id === item.song.id)) continue;
        result.push(item.song);
      }
      return result.slice(0, limit);
    }
  }

  // Single-language or default diversity-capped top list
  const picked: Song[] = [];
  const artistCounts = new Map<string, number>();
  const overflow: Song[] = [];

  for (const item of scored) {
    if (picked.length >= limit) break;
    const artKey = item.song.artist.split(',')[0].trim().toLowerCase();
    const count = artistCounts.get(artKey) ?? 0;
    if (count < maxPerArtist) {
      artistCounts.set(artKey, count + 1);
      picked.push(item.song);
    } else {
      overflow.push(item.song);
    }
  }

  for (const s of overflow) {
    if (picked.length >= limit) break;
    picked.push(s);
  }

  return picked;
}

const LANG_QUERY_WORD: Record<TrackLanguage, string> = {
  es: 'español',
  en: 'english',
  ar: 'arabic',
  fr: 'français',
  pt: 'brasil',
  other: '',
};

const GENRE_LANG_QUERIES: Record<TasteGenre, Partial<Record<TrackLanguage, string>>> = {
  rap: {
    es: 'rap trap español urbano',
    en: 'hip hop rap hits',
    ar: 'arabic rap trap',
    fr: 'rap français',
    pt: 'trap rap brasil',
  },
  rock: {
    es: 'rock en español clásicos',
    en: 'rock alternative hits',
    ar: 'arabic rock band',
    fr: 'rock français',
    pt: 'rock nacional brasil',
  },
  reggaeton: {
    es: 'reggaeton urbano éxitos',
    en: 'latin reggaeton hits',
    ar: 'arabic reggaeton rai',
    fr: 'afrobeats reggaeton français',
    pt: 'funk reggaeton brasil',
  },
  pop: {
    es: 'pop en español éxitos',
    en: 'pop hits',
    ar: 'arabic pop hits',
    fr: 'pop française',
    pt: 'pop brasil',
  },
  rnb: {
    es: 'r&b soul en español',
    en: 'r&b soul hits',
    ar: 'arabic r&b chill',
    fr: 'r&b français',
    pt: 'r&b brasil',
  },
  electronic: {
    es: 'electrónica house español',
    en: 'electronic house techno',
    ar: 'arabic deep house',
    fr: 'french electro house',
    pt: 'eletrônica brasil',
  },
  arabic: {
    ar: 'أغاني عربية rai chaabi',
    es: 'música árabe fusión español',
    fr: 'rai maghreb français',
    en: 'arabic music hits',
  },
  flamenco: {
    es: 'flamenco urbano rumba española',
    en: 'flamenco fusion',
  },
  regional: {
    es: 'corridos tumbados salsa bachata',
    en: 'afrobeats global hits',
    ar: 'dabke khaleeji',
  },
};

export function buildTasteDiscoveryQueries(profile: UserTasteProfile): string[] {
  const queries: string[] = [];
  const pushUnique = (q: string) => {
    const clean = q.trim();
    if (!clean) return;
    if (!queries.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
      queries.push(clean);
    }
  };

  const primaryGenre = profile.topGenres[0]?.genre ?? null;
  const secondaryGenre = profile.topGenres[1]?.genre ?? null;
  const langs = profile.dominantLanguages.slice(0, 3);

  if (profile.isStrictSingleLanguage && profile.primaryLanguage) {
    const lang = profile.primaryLanguage;
    if (primaryGenre && GENRE_LANG_QUERIES[primaryGenre]?.[lang]) {
      pushUnique(GENRE_LANG_QUERIES[primaryGenre][lang]!);
    } else {
      pushUnique(`música en ${LANG_QUERY_WORD[lang] || 'español'} éxitos`);
    }

    if (profile.topArtists[0]) {
      pushUnique(`${profile.topArtists[0].name} ${LANG_QUERY_WORD[lang]}`.trim());
    }

    if (secondaryGenre && GENRE_LANG_QUERIES[secondaryGenre]?.[lang]) {
      pushUnique(GENRE_LANG_QUERIES[secondaryGenre][lang]!);
    } else if (profile.topArtists[1]) {
      pushUnique(`${profile.topArtists[1].name} canciones`);
    }
  } else if (langs.length > 1) {
    // Multilingual: generate 1 tailored query per active language so Spanish + English + Arabic all appear!
    langs.forEach((lang, idx) => {
      const targetGenre = idx === 0 ? primaryGenre : secondaryGenre || primaryGenre;
      if (targetGenre && GENRE_LANG_QUERIES[targetGenre]?.[lang]) {
        pushUnique(GENRE_LANG_QUERIES[targetGenre][lang]!);
      } else {
        pushUnique(`${LANG_QUERY_WORD[lang]} music hits`);
      }
    });
    if (profile.topArtists[0] && queries.length < 4) {
      pushUnique(`${profile.topArtists[0].name} mix`);
    }
  } else {
    // Genre-driven or cold-start discovery
    if (primaryGenre) {
      pushUnique(GENRE_LANG_QUERIES[primaryGenre]?.en || `${primaryGenre} music hits`);
    }
    if (profile.topArtists[0]) {
      pushUnique(`${profile.topArtists[0].name} mix`);
    }
    if (secondaryGenre) {
      pushUnique(GENRE_LANG_QUERIES[secondaryGenre]?.en || `${secondaryGenre} hits`);
    }
  }

  return queries.slice(0, 3);
}
