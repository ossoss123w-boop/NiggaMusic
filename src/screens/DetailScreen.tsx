import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  Download,
  Loader2,
  Pin,
  Play,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from '../components/ArtworkImage';
import { SongRow } from '../components/SongRow';
import { formatTime, joinByBullet } from '../utils/format';
import {
  fetchYtmAlbum,
  fetchYtmArtist,
  fetchYtmPlaylist,
  YtmCardItem,
  ytmTrackToSong,
} from '../services/ytmClient';
import { Song } from '../types/music';

export const DetailScreen: React.FC = () => {
  const {
    detailRoute,
    setDetailRoute,
    albums,
    artists,
    playlists,
    songs,
    playSong,
    savedAlbumIds,
    toggleSaveAlbum,
    subscribedArtistIds,
    toggleSubscribeArtist,
    togglePinPlaylist,
    deletePlaylist,
    removeSongFromPlaylist,
    registerSongs,
    offlineSongIds,
    downloadingOfflineIds,
    saveBatchSongsOffline,
  } = useMusic();

  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteAlbum, setRemoteAlbum] = useState<{
    id: string;
    title: string;
    subtitle: string;
    description: string;
    artworkUrl: string;
    tracks: Song[];
  } | null>(null);
  const [remoteArtist, setRemoteArtist] = useState<{
    id: string;
    name: string;
    subscribers: string;
    bio: string;
    artworkUrl: string;
    topSongs: Song[];
    albums: YtmCardItem[];
  } | null>(null);
  const [remotePlaylist, setRemotePlaylist] = useState<{
    id: string;
    title: string;
    subtitle: string;
    artworkUrl: string;
    tracks: Song[];
  } | null>(null);

  const isLocalAlbum = detailRoute?.type === 'album' && albums.some((a) => a.id === detailRoute.id);
  const isLocalArtist = detailRoute?.type === 'artist' && artists.some((a) => a.id === detailRoute.id);
  const isLocalPlaylist = detailRoute?.type === 'playlist' && playlists.some((p) => p.id === detailRoute.id);

  const shouldFetchRemote =
    Boolean(detailRoute) &&
    (detailRoute?.remote === true ||
      (detailRoute?.type === 'album' && !isLocalAlbum) ||
      (detailRoute?.type === 'artist' && !isLocalArtist) ||
      (detailRoute?.type === 'playlist' && !isLocalPlaylist));

  useEffect(() => {
    if (!detailRoute || !shouldFetchRemote) {
      setRemoteAlbum(null);
      setRemoteArtist(null);
      setRemotePlaylist(null);
      return;
    }

    let cancelled = false;
    setRemoteLoading(true);
    setRemoteAlbum(null);
    setRemoteArtist(null);
    setRemotePlaylist(null);

    if (detailRoute.type === 'album') {
      fetchYtmAlbum(detailRoute.id)
        .then((res) => {
          if (cancelled) return;
          const tracks = res.tracks.map(ytmTrackToSong);
          registerSongs(tracks);
          setRemoteAlbum({ ...res, tracks });
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setRemoteLoading(false);
        });
    } else if (detailRoute.type === 'artist') {
      fetchYtmArtist(detailRoute.id)
        .then((res) => {
          if (cancelled) return;
          const topSongs = res.topSongs.map(ytmTrackToSong);
          registerSongs(topSongs);
          setRemoteArtist({ ...res, topSongs });
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setRemoteLoading(false);
        });
    } else if (detailRoute.type === 'playlist') {
      fetchYtmPlaylist(detailRoute.id)
        .then((res) => {
          if (cancelled) return;
          const tracks = res.tracks.map(ytmTrackToSong);
          registerSongs(tracks);
          setRemotePlaylist({ ...res, tracks });
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setRemoteLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [detailRoute, shouldFetchRemote, registerSongs]);

  const renderOfflineBatchButton = (trackList: Song[]) => {
    if (trackList.length === 0) return null;
    const savedCount = trackList.filter((s) => offlineSongIds.includes(s.id)).length;
    const anyDownloading = trackList.some((s) => downloadingOfflineIds.includes(s.id));
    const allSaved = savedCount === trackList.length;

    return (
      <button
        type="button"
        disabled={anyDownloading || allSaved}
        onClick={() => void saveBatchSongsOffline(trackList)}
        className={`h-10 px-4 rounded-xl text-sm font-medium flex items-center gap-2 border whitespace-nowrap transition disabled:opacity-75 ${
          allSaved
            ? 'border-emerald-400/40 text-emerald-400 bg-emerald-500/10'
            : 'border-black/10 dark:border-white/15 glass-btn hover:bg-white/20'
        }`}
      >
        {anyDownloading ? (
          <Loader2 className="w-4 h-4 animate-spin text-[var(--convx-accent)]" />
        ) : allSaved ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
        ) : (
          <Download className="w-4 h-4" />
        )}
        {anyDownloading
          ? `Guardando (${savedCount}/${trackList.length})`
          : allSaved
            ? 'Offline listo'
            : savedCount > 0
              ? `Offline (${savedCount}/${trackList.length})`
              : 'Guardar offline'}
      </button>
    );
  };

  if (!detailRoute) return null;

  if (shouldFetchRemote && remoteLoading) {
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => setDetailRoute(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--convx-accent)] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <div className="rounded-3xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-12 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2 className="w-7 h-7 animate-spin text-[var(--convx-accent)]" />
          <p className="text-sm text-neutral-500">
            Loading {detailRoute.title || detailRoute.type} from YouTube Music…
          </p>
        </div>
      </div>
    );
  }

  // Remote Album
  if (detailRoute.type === 'album' && remoteAlbum) {
    const totalSec = remoteAlbum.tracks.reduce((acc, s) => acc + s.durationSec, 0);
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => setDetailRoute(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--convx-accent)] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end">
          <ArtworkImage
            src={remoteAlbum.artworkUrl}
            alt={remoteAlbum.title}
            className="w-44 h-44 sm:w-52 sm:h-52 rounded-3xl shadow-xl shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              {remoteAlbum.subtitle || 'YouTube Music Album'}
            </p>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight mt-1">{remoteAlbum.title}</h1>
            <p className="text-xs text-neutral-400 mt-2 tabular-nums">
              {joinByBullet(`${remoteAlbum.tracks.length} songs`, formatTime(totalSec))}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 mt-4">
              <button
                type="button"
                onClick={() => remoteAlbum.tracks[0] && playSong(remoteAlbum.tracks[0], remoteAlbum.tracks)}
                className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => {
                  const shuffled = [...remoteAlbum.tracks].sort(() => Math.random() - 0.5);
                  if (shuffled[0]) playSong(shuffled[0], shuffled);
                }}
                className="h-10 px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-sm font-medium flex items-center gap-2"
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
              {renderOfflineBatchButton(remoteAlbum.tracks)}
            </div>
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
          {remoteAlbum.tracks.map((song, idx) => (
            <SongRow key={song.id} song={song} index={idx} queueContext={remoteAlbum.tracks} showArtwork={false} />
          ))}
        </div>
      </div>
    );
  }

  // Remote Artist
  if (detailRoute.type === 'artist' && remoteArtist) {
    return (
      <div className="space-y-8">
        <button
          type="button"
          onClick={() => setDetailRoute(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--convx-accent)] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <div className="relative overflow-hidden rounded-3xl bg-neutral-900 text-white min-h-[240px] flex flex-col justify-end p-6 sm:p-8">
          <ArtworkImage
            src={remoteArtist.artworkUrl}
            alt={remoteArtist.name}
            className="absolute inset-0 w-full h-full opacity-70"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-white/75">{remoteArtist.subscribers}</p>
              <h1 className="font-display-convx text-3xl sm:text-5xl font-bold tracking-tight mt-1">
                {remoteArtist.name}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => remoteArtist.topSongs[0] && playSong(remoteArtist.topSongs[0], remoteArtist.topSongs)}
              className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center gap-2 self-start sm:self-auto"
            >
              <Play className="w-4 h-4 fill-current" />
              Play Top Songs
            </button>
          </div>
        </div>

        {remoteArtist.topSongs.length > 0 && (
          <section>
            <h2 className="text-lg font-bold tracking-tight mb-3">Top Songs</h2>
            <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
              {remoteArtist.topSongs.map((song, idx) => (
                <SongRow key={song.id} song={song} index={idx} queueContext={remoteArtist.topSongs} />
              ))}
            </div>
          </section>
        )}

        {remoteArtist.albums.length > 0 && (
          <section>
            <h2 className="text-lg font-bold tracking-tight mb-3">Albums &amp; Singles</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {remoteArtist.albums.map((alb) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() =>
                    setDetailRoute({
                      type: 'album',
                      id: alb.browseId || alb.id,
                      remote: true,
                      title: alb.title,
                      artworkUrl: alb.artworkUrl,
                    })
                  }
                  className="text-left group"
                >
                  <ArtworkImage src={alb.artworkUrl} alt={alb.title} className="aspect-square rounded-2xl mb-2" />
                  <p className="text-sm font-semibold truncate">{alb.title}</p>
                  <p className="text-xs text-neutral-500 truncate">{alb.subtitle}</p>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  // Remote Playlist
  if (detailRoute.type === 'playlist' && remotePlaylist) {
    const totalSec = remotePlaylist.tracks.reduce((acc, s) => acc + s.durationSec, 0);
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => setDetailRoute(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--convx-accent)] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
        <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end">
          <ArtworkImage
            src={remotePlaylist.artworkUrl}
            alt={remotePlaylist.title}
            className="w-44 h-44 sm:w-52 sm:h-52 rounded-3xl shadow-xl shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">YouTube Music Playlist</p>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight mt-1">{remotePlaylist.title}</h1>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">{remotePlaylist.subtitle}</p>
            <p className="text-xs text-neutral-400 mt-2 tabular-nums">
              {joinByBullet(`${remotePlaylist.tracks.length} songs`, formatTime(totalSec))}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 mt-4">
              <button
                type="button"
                onClick={() => remotePlaylist.tracks[0] && playSong(remotePlaylist.tracks[0], remotePlaylist.tracks)}
                className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => {
                  const shuffled = [...remotePlaylist.tracks].sort(() => Math.random() - 0.5);
                  if (shuffled[0]) playSong(shuffled[0], shuffled);
                }}
                className="h-10 px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-sm font-medium flex items-center gap-2"
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
              {renderOfflineBatchButton(remotePlaylist.tracks)}
            </div>
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
          {remotePlaylist.tracks.map((song, idx) => (
            <SongRow key={song.id} song={song} index={idx} queueContext={remotePlaylist.tracks} />
          ))}
        </div>
      </div>
    );
  }

  // Local / Curated Album
  if (detailRoute.type === 'album') {
    const album = albums.find((a) => a.id === detailRoute.id);
    if (!album) return null;
    const albumSongs = songs.filter((s) => album.songIds.includes(s.id));
    const totalSec = albumSongs.reduce((acc, s) => acc + s.durationSec, 0);
    const isSaved = savedAlbumIds.includes(album.id);

    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => setDetailRoute(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--convx-accent)] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end">
          <ArtworkImage
            src={album.artworkUrl}
            alt={album.title}
            className="w-44 h-44 sm:w-52 sm:h-52 rounded-3xl shadow-xl shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              {joinByBullet('Album', album.genre, String(album.year), album.lossless ? 'Lossless' : undefined)}
            </p>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight mt-1">{album.title}</h1>
            <button
              type="button"
              onClick={() => setDetailRoute({ type: 'artist', id: album.artistId })}
              className="text-base font-semibold text-[var(--convx-accent)] hover:underline mt-1"
            >
              {album.artist}
            </button>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-2 max-w-2xl">
              {album.description}
            </p>
            <p className="text-xs text-neutral-400 mt-2 tabular-nums">
              {joinByBullet(`${albumSongs.length} songs`, formatTime(totalSec))}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 mt-4">
              <button
                type="button"
                onClick={() => albumSongs[0] && playSong(albumSongs[0], albumSongs)}
                className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => {
                  const shuffled = [...albumSongs].sort(() => Math.random() - 0.5);
                  if (shuffled[0]) playSong(shuffled[0], shuffled);
                }}
                className="h-10 px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-sm font-medium flex items-center gap-2"
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={() => toggleSaveAlbum(album.id)}
                className={`h-10 px-4 rounded-xl text-sm font-medium flex items-center gap-2 border ${
                  isSaved
                    ? 'border-[var(--convx-accent)] text-[var(--convx-accent)]'
                    : 'border-black/10 dark:border-white/15'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                {isSaved ? 'Saved' : 'Save'}
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
          {albumSongs.map((song, idx) => (
            <SongRow key={song.id} song={song} index={idx} queueContext={albumSongs} showArtwork={false} />
          ))}
        </div>
      </div>
    );
  }

  // Local / Curated Artist
  if (detailRoute.type === 'artist') {
    const artist = artists.find((a) => a.id === detailRoute.id);
    if (!artist) return null;
    const artistSongs = songs.filter((s) => s.artistId === artist.id);
    const artistAlbums = albums.filter((a) => a.artistId === artist.id);
    const isSub = subscribedArtistIds.includes(artist.id);

    return (
      <div className="space-y-8">
        <button
          type="button"
          onClick={() => setDetailRoute(null)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--convx-accent)] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <div className="relative overflow-hidden rounded-3xl bg-neutral-900 text-white min-h-[240px] flex flex-col justify-end p-6 sm:p-8">
          <ArtworkImage
            src={artist.artworkUrl}
            alt={artist.name}
            className="absolute inset-0 w-full h-full opacity-70"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-white/75">
                {joinByBullet(artist.monthlyListeners, artist.subscribers)}
              </p>
              <h1 className="font-display-convx text-3xl sm:text-5xl font-bold tracking-tight mt-1">
                {artist.name}
              </h1>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => artistSongs[0] && playSong(artistSongs[0], artistSongs)}
                className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                onClick={() => toggleSubscribeArtist(artist.id)}
                className="h-10 px-4 rounded-xl bg-white/15 backdrop-blur-md text-white text-sm font-medium hover:bg-white/25 transition"
              >
                {isSub ? 'Subscribed' : 'Subscribe'}
              </button>
            </div>
          </div>
        </div>

        <section>
          <h2 className="text-lg font-bold tracking-tight mb-3">Top Songs</h2>
          <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
            {artistSongs.map((song, idx) => (
              <SongRow key={song.id} song={song} index={idx} queueContext={artistSongs} />
            ))}
          </div>
        </section>

        <section>
          <h2 className="text-lg font-bold tracking-tight mb-3">Albums</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {artistAlbums.map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => setDetailRoute({ type: 'album', id: alb.id })}
                className="text-left group"
              >
                <ArtworkImage src={alb.artworkUrl} alt={alb.title} className="aspect-square rounded-2xl mb-2" />
                <p className="text-sm font-semibold truncate">{alb.title}</p>
                <p className="text-xs text-neutral-500">{alb.year}</p>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-5">
          <h2 className="text-base font-bold mb-1.5">About</h2>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">{artist.bio}</p>
        </section>
      </div>
    );
  }

  // Local / User Playlist Detail
  const playlist = playlists.find((p) => p.id === detailRoute.id);
  if (!playlist) return null;
  const plSongs = playlist.songIds
    .map((id) => songs.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));
  const totalSec = plSongs.reduce((acc, s) => acc + s.durationSec, 0);

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => setDetailRoute(null)}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--convx-accent)] hover:underline"
      >
        <ArrowLeft className="w-4 h-4" />
        Back
      </button>

      <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-end">
        <ArtworkImage
          src={playlist.artworkUrl}
          alt={playlist.title}
          className="w-44 h-44 sm:w-52 sm:h-52 rounded-3xl shadow-xl shrink-0"
        />
        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Playlist</p>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight mt-1">{playlist.title}</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">{playlist.subtitle}</p>
          <p className="text-xs text-neutral-400 mt-2 tabular-nums">
            {joinByBullet(`${plSongs.length} songs`, formatTime(totalSec))}
          </p>

          <div className="flex flex-wrap items-center gap-2.5 mt-4">
            <button
              type="button"
              onClick={() => plSongs[0] && playSong(plSongs[0], plSongs)}
              disabled={plSongs.length === 0}
              className="h-10 px-5 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50"
            >
              <Play className="w-4 h-4 fill-current" />
              Play
            </button>
            <button
              type="button"
              onClick={() => {
                const shuffled = [...plSongs].sort(() => Math.random() - 0.5);
                if (shuffled[0]) playSong(shuffled[0], shuffled);
              }}
              disabled={plSongs.length === 0}
              className="h-10 px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-sm font-medium flex items-center gap-2 disabled:opacity-50"
            >
              <Shuffle className="w-4 h-4" />
              Shuffle
            </button>
            <button
              type="button"
              onClick={() => togglePinPlaylist(playlist.id)}
              className={`h-10 px-4 rounded-xl text-sm font-medium flex items-center gap-2 border ${
                playlist.pinned
                  ? 'border-[var(--convx-accent)] text-[var(--convx-accent)]'
                  : 'border-black/10 dark:border-white/15'
              }`}
            >
              <Pin className="w-4 h-4" />
              {playlist.pinned ? 'Pinned' : 'Pin'}
            </button>
            {renderOfflineBatchButton(plSongs)}
            <button
              type="button"
              onClick={() => deletePlaylist(playlist.id)}
              className="h-10 px-4 rounded-xl text-sm font-medium flex items-center gap-2 text-red-500 hover:bg-red-500/10"
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </button>
          </div>
        </div>
      </div>

      {plSongs.length === 0 ? (
        <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-8 text-center">
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            This playlist doesn&apos;t contain any songs yet. Use the menu on any track to add it here.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-2">
          {plSongs.map((song, idx) => (
            <SongRow
              key={song.id}
              song={song}
              index={idx}
              queueContext={plSongs}
              trailingAction={
                <button
                  type="button"
                  onClick={() => removeSongFromPlaylist(playlist.id, song.id)}
                  aria-label="Remove from playlist"
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-red-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};
