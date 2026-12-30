import React, { useState } from 'react';
import { ExpandedPlayer } from './components/ExpandedPlayer';
import { FloatingNavBar } from './components/FloatingNavBar';
import { FloatingSideBar } from './components/FloatingSideBar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlaylistModal } from './components/PlaylistModal';
import { TopBar } from './components/TopBar';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { EqualizerScreen } from './screens/EqualizerScreen';
import { ExploreScreen } from './screens/ExploreScreen';
import { HistoryStatsScreen } from './screens/HistoryStatsScreen';
import { HomeScreen } from './screens/HomeScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { RadioScreen } from './screens/RadioScreen';
import { RecognitionScreen } from './screens/RecognitionScreen';
import { SearchScreen } from './screens/SearchScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { Album, Artist, LibrarySubView, Playlist, ScreenRoute, Song } from './types/music';

const ROUTE_TITLES: Record<ScreenRoute, string> = {
  home: 'Listen Now',
  search: 'Search',
  radio: 'Radio',
  library: 'Library',
  explore: 'Explore',
  equalizer: 'Equalizer',
  history: 'History',
  stats: 'Stats',
  recognition: 'Recognize',
  settings: 'Settings',
};

const ConvxShell: React.FC = () => {
  const { settings, playlists } = usePlayer();
  const [route, setRoute] = useState<ScreenRoute>('home');
  const [librarySubView, setLibrarySubView] = useState<LibrarySubView>('root');
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [selectedArtist, setSelectedArtist] = useState<Artist | null>(null);
  const [playlistModalSong, setPlaylistModalSong] = useState<Song | null>(null);

  const navigate = (nextRoute: ScreenRoute) => {
    setRoute(nextRoute);
    if (nextRoute === 'library') {
      setLibrarySubView('root');
    }
  };

  const handleOpenPlaylistById = (playlistId: string) => {
    const found = playlists.find((p) => p.id === playlistId);
    if (found) {
      setSelectedPlaylist(found);
      setLibrarySubView('playlist_detail');
      setRoute('library');
    }
  };

  const handleOpenPlaylist = (pl: Playlist) => {
    setSelectedPlaylist(pl);
    setLibrarySubView('playlist_detail');
    setRoute('library');
  };

  const handleOpenAlbum = (album: Album) => {
    setSelectedAlbum(album);
    setLibrarySubView('album_detail');
    setRoute('library');
  };

  const handleOpenArtist = (artist: Artist) => {
    setSelectedArtist(artist);
    setLibrarySubView('artist_detail');
    setRoute('library');
  };

  const sidebarOffsetClass = settings.sidebarCollapsed ? 'md:pl-[88px]' : 'md:pl-[264px]';

  return (
    <div className="min-h-screen bg-[var(--convx-bg)] text-[var(--convx-text)] transition-colors duration-300">
      <OfflineIndicator />
      <FloatingSideBar
        currentRoute={route}
        onNavigate={navigate}
        onOpenPlaylist={handleOpenPlaylistById}
      />

      <main className={`min-h-screen transition-all duration-300 ${sidebarOffsetClass}`}>
        <TopBar title={ROUTE_TITLES[route]} currentRoute={route} onNavigate={navigate} />

        {route === 'home' && (
          <HomeScreen
            onNavigate={navigate}
            onOpenAlbum={handleOpenAlbum}
            onAddToPlaylist={setPlaylistModalSong}
          />
        )}
        {route === 'search' && (
          <SearchScreen
            onOpenAlbum={handleOpenAlbum}
            onOpenArtist={handleOpenArtist}
            onAddToPlaylist={setPlaylistModalSong}
          />
        )}
        {route === 'explore' && (
          <ExploreScreen onOpenAlbum={handleOpenAlbum} onAddToPlaylist={setPlaylistModalSong} />
        )}
        {route === 'radio' && <RadioScreen onAddToPlaylist={setPlaylistModalSong} />}
        {route === 'library' && (
          <LibraryScreen
            subView={librarySubView}
            selectedPlaylist={selectedPlaylist}
            selectedAlbum={selectedAlbum}
            selectedArtist={selectedArtist}
            onChangeSubView={setLibrarySubView}
            onOpenPlaylist={handleOpenPlaylist}
            onOpenAlbum={handleOpenAlbum}
            onOpenArtist={handleOpenArtist}
            onAddToPlaylist={setPlaylistModalSong}
          />
        )}
        {route === 'equalizer' && <EqualizerScreen />}
        {route === 'history' && (
          <HistoryStatsScreen mode="history" onAddToPlaylist={setPlaylistModalSong} />
        )}
        {route === 'stats' && (
          <HistoryStatsScreen mode="stats" onAddToPlaylist={setPlaylistModalSong} />
        )}
        {route === 'recognition' && <RecognitionScreen />}
        {route === 'settings' && <SettingsScreen />}
      </main>

      <FloatingNavBar currentRoute={route} onNavigate={navigate} />
      <ExpandedPlayer onAddToPlaylist={setPlaylistModalSong} />
      <PlaylistModal song={playlistModalSong} onClose={() => setPlaylistModalSong(null)} />
    </div>
  );
};

export function App() {
  return (
    <PlayerProvider>
      <ConvxShell />
    </PlayerProvider>
  );
}

export default App;
