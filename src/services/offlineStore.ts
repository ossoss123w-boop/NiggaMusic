import { buildSongStreamUrl } from '../audio/AudioEngine';
import { Song } from '../types/music';
import { fetchSyncedLyrics } from './ytmClient';

const DB_NAME = 'convx_offline_tracks_v1';
const STORE_NAME = 'tracks';
const DB_VERSION = 1;

export interface OfflineTrackRecord {
  id: string;
  song: Song;
  audioBlob: Blob;
  audioMime: string;
  artworkBlob?: Blob;
  sizeBytes: number;
  savedAt: number;
}

export interface HydratedOfflineTrack {
  id: string;
  song: Song;
  audioObjectUrl: string;
  artworkObjectUrl?: string;
  sizeBytes: number;
  savedAt: number;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible en este navegador'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error abriendo almacén offline'));
  });
}

function hydrateRecord(rec: OfflineTrackRecord): HydratedOfflineTrack {
  const audioObjectUrl = URL.createObjectURL(rec.audioBlob);
  const artworkObjectUrl = rec.artworkBlob ? URL.createObjectURL(rec.artworkBlob) : undefined;
  const hydratedSong: Song = {
    ...rec.song,
    localObjectUrl: audioObjectUrl,
    artworkUrl: artworkObjectUrl || rec.song.artworkUrl,
    isOfflineSaved: true,
    offlineSizeBytes: rec.sizeBytes,
  };
  return {
    id: rec.id,
    song: hydratedSong,
    audioObjectUrl,
    artworkObjectUrl,
    sizeBytes: rec.sizeBytes,
    savedAt: rec.savedAt,
  };
}

export async function loadAllOfflineTracks(): Promise<HydratedOfflineTrack[]> {
  try {
    const db = await openOfflineDb();
    const records: OfflineTrackRecord[] = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as OfflineTrackRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return records
      .filter((r) => r && r.audioBlob && r.audioBlob.size > 1024)
      .sort((a, b) => b.savedAt - a.savedAt)
      .map(hydrateRecord);
  } catch {
    return [];
  }
}

export async function saveSongOffline(song: Song): Promise<HydratedOfflineTrack> {
  const streamUrl = buildSongStreamUrl(song);
  if (!streamUrl) {
    throw new Error('Esta pista sintética ya funciona sin internet.');
  }

  const audioRes = await fetch(streamUrl);
  if (!audioRes.ok) {
    throw new Error(`No se pudo descargar el audio (${audioRes.status}).`);
  }

  const contentType = audioRes.headers.get('content-type') || 'audio/mp4';
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    throw new Error('El servidor no devolvió un flujo de audio válido.');
  }

  const audioBlob = await audioRes.blob();
  if (!audioBlob || audioBlob.size < 4096) {
    throw new Error('El archivo de audio descargado está vacío.');
  }

  let artworkBlob: Blob | undefined;
  if (song.artworkUrl && !song.artworkUrl.startsWith('blob:')) {
    try {
      const artRes = await fetch(song.artworkUrl, { mode: 'cors' });
      if (artRes.ok) {
        const ab = await artRes.blob();
        if (ab.size > 100 && ab.type.startsWith('image/')) {
          artworkBlob = ab;
        }
      }
    } catch {
      // ignore artwork CORS failures; song metadata retains URL
    }
  }

  let lyricsLrc = song.lyricsLrc;
  if (!lyricsLrc) {
    try {
      const lyr = await fetchSyncedLyrics(song);
      lyricsLrc = lyr.syncedLyrics || lyr.plainLyrics || undefined;
    } catch {
      // optional
    }
  }

  const sanitizedSong: Song = {
    ...song,
    localObjectUrl: undefined,
    lyricsLrc,
    isOfflineSaved: true,
    offlineSizeBytes: audioBlob.size,
  };

  const record: OfflineTrackRecord = {
    id: song.id,
    song: sanitizedSong,
    audioBlob,
    audioMime: audioBlob.type || contentType,
    artworkBlob,
    sizeBytes: audioBlob.size,
    savedAt: Date.now(),
  };

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Error guardando en memoria offline'));
  });
  db.close();

  // Request persistent storage so mobile Chrome won't evict saved songs
  try {
    await navigator.storage?.persist?.();
  } catch {
    // ignore unsupported browsers
  }

  return hydrateRecord(record);
}

export async function removeOfflineTrack(songId: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(songId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function clearAllOfflineTracks(): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
