import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderPlus,
  Link2,
  ListPlus,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import {
  extractPlaylistFromLink,
  matchPlaylistTracksBatch,
  RawImportedTrack,
  ytmTrackToSong,
} from '../services/ytmClient';
import { Song } from '../types/music';

export type PlaylistModalInitialTab = 'create' | 'import-link' | 'import-text';

interface PlaylistImportModalProps {
  open: boolean;
  initialTab?: PlaylistModalInitialTab;
  onClose: () => void;
}

function parsePlainTracklist(rawText: string): RawImportedTrack[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !l.startsWith('#'));

  return lines.slice(0, 1000).map((line, index) => {
    const clean = line.replace(/^\d+[\).\-\s]+/, '').trim();
    const parts = clean.split(/\s+[-–—]\s+/);
    if (parts.length >= 2) {
      return {
        index,
        artist: parts[0].trim(),
        title: parts.slice(1).join(' - ').trim(),
      };
    }
    return {
      index,
      artist: '',
      title: clean,
    };
  });
}

export const PlaylistImportModal: React.FC<PlaylistImportModalProps> = ({
  open,
  initialTab = 'create',
  onClose,
}) => {
  const { createPlaylist, importPlaylistWithSongs, setDetailRoute, showToast } = useMusic();

  const [tab, setTab] = useState<PlaylistModalInitialTab>(initialTab);
  const [emptyTitle, setEmptyTitle] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [textInput, setTextInput] = useState('');

  const [phase, setPhase] = useState<'idle' | 'extracting' | 'matching' | 'done' | 'error'>('idle');
  const [platformLabel, setPlatformLabel] = useState('');
  const [totalTracks, setTotalTracks] = useState(0);
  const [processedTracks, setProcessedTracks] = useState(0);
  const [matchedCount, setMatchedCount] = useState(0);
  const [unmatchedItems, setUnmatchedItems] = useState<RawImportedTrack[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cancelledRef = useRef(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setPhase('idle');
      setErrorMsg(null);
      setUnmatchedItems([]);
      cancelledRef.current = false;
    }
  }, [open, initialTab]);

  if (!open) return null;

  const isWorking = phase === 'extracting' || phase === 'matching';

  const handleClose = () => {
    cancelledRef.current = true;
    onClose();
  };

  const runBatchMatching = async (
    rawTracks: RawImportedTrack[],
    playlistTitle: string,
    playlistSubtitle: string,
    playlistArt: string,
  ) => {
    cancelledRef.current = false;
    setPhase('matching');
    setTotalTracks(rawTracks.length);

    const matchedMap = new Map<number, Song>();
    const pending: RawImportedTrack[] = [];

    for (const item of rawTracks) {
      if (item.matchedTrack) {
        matchedMap.set(item.index, ytmTrackToSong(item.matchedTrack));
      } else {
        pending.push(item);
      }
    }

    setProcessedTracks(matchedMap.size);
    setMatchedCount(matchedMap.size);

    const stillMissing: RawImportedTrack[] = [];
    const batchSize = 15;

    for (let i = 0; i < pending.length; i += batchSize) {
      if (cancelledRef.current) return;
      const chunk = pending.slice(i, i + batchSize);
      try {
        const res = await matchPlaylistTracksBatch(chunk);
        if (cancelledRef.current) return;

        for (const r of res) {
          if (r.matched && r.track) {
            matchedMap.set(r.index, ytmTrackToSong(r.track));
          } else {
            const orig = chunk.find((c) => c.index === r.index);
            if (orig) stillMissing.push(orig);
          }
        }
      } catch {
        stillMissing.push(...chunk);
      }

      const doneSoFar = Math.min(rawTracks.length, matchedMap.size + stillMissing.length);
      setProcessedTracks(doneSoFar);
      setMatchedCount(matchedMap.size);
    }

    // Automatic second retry pass on any unmatched tracks so nothing is missed due to transient glitches
    const finalUnmatched: RawImportedTrack[] = [];
    if (stillMissing.length > 0 && !cancelledRef.current) {
      for (let i = 0; i < stillMissing.length; i += 10) {
        if (cancelledRef.current) return;
        const retryChunk = stillMissing.slice(i, i + 10);
        try {
          const retryRes = await matchPlaylistTracksBatch(retryChunk);
          for (const r of retryRes) {
            if (r.matched && r.track) {
              matchedMap.set(r.index, ytmTrackToSong(r.track));
            } else {
              const orig = retryChunk.find((c) => c.index === r.index);
              if (orig) finalUnmatched.push(orig);
            }
          }
        } catch {
          finalUnmatched.push(...retryChunk);
        }
        setMatchedCount(matchedMap.size);
      }
    }

    if (cancelledRef.current) return;

    const orderedSongs: Song[] = [];
    for (const raw of rawTracks) {
      const s = matchedMap.get(raw.index);
      if (s) orderedSongs.push(s);
    }

    if (orderedSongs.length === 0) {
      setPhase('error');
      setErrorMsg('No se encontraron coincidencias reproducibles para esta lista.');
      return;
    }

    const created = importPlaylistWithSongs(
      customTitle.trim() || playlistTitle,
      playlistSubtitle,
      orderedSongs,
      playlistArt || orderedSongs[0]?.artworkUrl,
    );

    setUnmatchedItems(finalUnmatched);
    setProcessedTracks(rawTracks.length);
    setMatchedCount(orderedSongs.length);
    setPhase('done');

    if (finalUnmatched.length === 0) {
      setDetailRoute({ type: 'playlist', id: created.id });
      onClose();
    }
  };

  const handleImportLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;

    setPhase('extracting');
    setErrorMsg(null);
    setUnmatchedItems([]);
    setProcessedTracks(0);
    setMatchedCount(0);
    setTotalTracks(0);

    try {
      const extracted = await extractPlaylistFromLink(trimmed);
      if (cancelledRef.current) return;
      setPlatformLabel(extracted.sourcePlatform);
      await runBatchMatching(
        extracted.tracks,
        extracted.title,
        extracted.subtitle,
        extracted.artworkUrl,
      );
    } catch (err) {
      if (cancelledRef.current) return;
      setPhase('error');
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo importar desde este enlace.');
    }
  };

  const handleImportText = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parsePlainTracklist(textInput);
    if (parsed.length === 0) {
      setErrorMsg('Pega al menos una línea con el formato "Artista - Canción".');
      return;
    }
    setPlatformLabel('Lista de texto');
    setErrorMsg(null);
    await runBatchMatching(
      parsed,
      customTitle.trim() || 'Playlist Importada',
      `Importada (${parsed.length} temas)`,
      '',
    );
  };

  const handleCreateEmpty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!emptyTitle.trim()) return;
    const created = createPlaylist(emptyTitle.trim());
    setEmptyTitle('');
    setDetailRoute({ type: 'playlist', id: created.id });
    onClose();
  };

  const progressPct = totalTracks > 0 ? Math.min(100, Math.round((processedTracks / totalTracks) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
      onClick={() => !isWorking && handleClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Nueva playlist o importar enlace"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#16161b]/95 border border-white/15 p-5 sm:p-6 text-white shadow-2xl space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl glass-btn flex items-center justify-center text-[var(--convx-accent)]">
              {tab === 'create' ? <FolderPlus className="w-4.5 h-4.5" /> : <Link2 className="w-4.5 h-4.5" />}
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">Nueva Playlist e Importador</h2>
              <p className="text-xs text-white/60">
                Crea una playlist o transporta todas las canciones con cualquier enlace
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar"
            className="min-w-[40px] min-h-[40px] rounded-full glass-btn hover:bg-white/20 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-white/[0.06]">
          <button
            type="button"
            disabled={isWorking}
            onClick={() => setTab('import-link')}
            className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
              tab === 'import-link' ? 'bg-white text-black shadow' : 'text-white/75 hover:text-white'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            Desde enlace
          </button>
          <button
            type="button"
            disabled={isWorking}
            onClick={() => setTab('import-text')}
            className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
              tab === 'import-text' ? 'bg-white text-black shadow' : 'text-white/75 hover:text-white'
            }`}
          >
            <ListPlus className="w-3.5 h-3.5 shrink-0" />
            Texto / Lista
          </button>
          <button
            type="button"
            disabled={isWorking}
            onClick={() => setTab('create')}
            className={`h-9 px-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
              tab === 'create' ? 'bg-white text-black shadow' : 'text-white/75 hover:text-white'
            }`}
          >
            <FolderPlus className="w-3.5 h-3.5 shrink-0" />
            Crear vacía
          </button>
        </div>

        {/* Tab 1: Import from any platform link */}
        {tab === 'import-link' && (
          <form onSubmit={handleImportLink} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-white/85 block">
                Enlace de playlist o álbum (Spotify, YouTube, Apple Music, Deezer, SoundCloud, Tidal…)
              </label>
              <input
                type="text"
                required
                disabled={isWorking}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://open.spotify.com/playlist/... o https://youtube.com/playlist?list=..."
                className="w-full h-11 px-3.5 rounded-xl bg-white/[0.07] border border-white/15 text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-white/70 block">
                Nombre opcional en tu biblioteca (si lo dejas vacío se usa el original)
              </label>
              <input
                type="text"
                disabled={isWorking}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Ej. Mis Favoritas de Spotify"
                className="w-full h-10 px-3.5 rounded-xl bg-white/[0.05] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
              />
            </div>

            <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5 text-xs text-white/70 space-y-1">
              <p className="font-semibold text-white flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--convx-accent)]" />
                Transporte completo sin límite de 100 canciones
              </p>
              <p>
                Paginamos listas grandes automáticamente (130+, 300+ temas) y buscamos cada canción en 4 pasadas para
                que no falte ninguna. Asegúrate de que la playlist sea pública.
              </p>
            </div>

            {phase !== 'idle' && (
              <div className="rounded-2xl bg-black/40 border border-white/12 p-4 space-y-2.5">
                {phase === 'extracting' && (
                  <div className="flex items-center gap-2.5 text-xs font-medium">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--convx-accent)]" />
                    <span>Leyendo todas las canciones desde el enlace…</span>
                  </div>
                )}

                {phase === 'matching' && (
                  <>
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[var(--convx-accent)]" />
                        Transportando {platformLabel ? `desde ${platformLabel}` : ''}…
                      </span>
                      <span className="tabular-nums text-white/80">
                        {matchedCount} / {totalTracks} listas ({progressPct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-[var(--convx-accent)] transition-all duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </>
                )}

                {phase === 'done' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Transportadas {matchedCount} de {totalTracks} canciones en tu biblioteca.
                      </span>
                    </div>
                    {unmatchedItems.length > 0 && (
                      <div className="text-[11px] text-white/65 space-y-1">
                        <p>No se encontró coincidencia para {unmatchedItems.length} tema(s):</p>
                        <div className="max-h-24 overflow-y-auto space-y-0.5 text-white/50">
                          {unmatchedItems.map((u) => (
                            <p key={u.index} className="truncate">
                              • {u.artist ? `${u.artist} - ` : ''}{u.title}
                            </p>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {phase === 'error' && errorMsg && (
                  <div className="flex items-start gap-2 text-xs text-red-400">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="h-10 px-4 rounded-xl glass-btn hover:bg-white/20 text-xs font-semibold"
              >
                {isWorking ? 'Cancelar' : 'Cerrar'}
              </button>
              <button
                type="submit"
                disabled={isWorking || !urlInput.trim()}
                className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50 hover:brightness-110 transition"
              >
                {isWorking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Importando…
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5" />
                    Importar playlist completa
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Tab 2: Import from pasted text list */}
        {tab === 'import-text' && (
          <form onSubmit={handleImportText} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-white/85 block">
                Nombre de la playlist
              </label>
              <input
                type="text"
                disabled={isWorking}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Ej. Mi Mix Importado"
                className="w-full h-10 px-3.5 rounded-xl bg-white/[0.06] border border-white/12 text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-white/85 block">
                Pega tus canciones (una por línea: Artista - Título)
              </label>
              <textarea
                rows={6}
                disabled={isWorking}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={'Morad - Pelele\nBeny Jr - Combo La L\nThe Weeknd - Blinding Lights'}
                className="w-full p-3.5 rounded-xl bg-white/[0.06] border border-white/12 text-xs text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
              />
            </div>

            {phase === 'matching' && (
              <div className="rounded-2xl bg-black/40 border border-white/12 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--convx-accent)]" />
                    Buscando canciones…
                  </span>
                  <span className="tabular-nums">
                    {matchedCount} / {totalTracks} ({progressPct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[var(--convx-accent)] transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <p className="text-xs text-red-400 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="h-10 px-4 rounded-xl glass-btn hover:bg-white/20 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isWorking || !textInput.trim()}
                className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-bold disabled:opacity-50"
              >
                {isWorking ? 'Transportando…' : 'Crear e importar lista'}
              </button>
            </div>
          </form>
        )}

        {/* Tab 3: Create empty playlist */}
        {tab === 'create' && (
          <form onSubmit={handleCreateEmpty} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-white/85 block">
                Nombre de la nueva playlist
              </label>
              <input
                type="text"
                autoFocus
                required
                value={emptyTitle}
                onChange={(e) => setEmptyTitle(e.target.value)}
                placeholder="Ej. Noche de Vibra"
                className="w-full h-11 px-3.5 rounded-xl bg-white/[0.07] border border-white/15 text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  showToast('Pega cualquier enlace de Spotify, YouTube, Apple Music o SoundCloud');
                  setTab('import-link');
                }}
                className="text-xs font-semibold text-[var(--convx-accent)] hover:underline flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5" />
                ¿Tienes un enlace de otra app? Impórtalo aquí
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="h-10 px-4 rounded-xl glass-btn hover:bg-white/20 text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-bold"
                >
                  Crear playlist
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
