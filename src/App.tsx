import React from 'react';
import { MusicProvider, useMusic } from './state/MusicContext';
import {
  MiniPlayer,
  MobileBottomNav,
  MobileTopBar,
  Sidebar,
} from './components/NavigationChrome';
import { HomeScreen } from './screens/HomeScreen';
import { ExploreScreen } from './screens/ExploreScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { RadioScreen } from './screens/RadioScreen';
import { TogetherScreen } from './screens/TogetherScreen';
import { RecognizeScreen } from './screens/RecognizeScreen';
import { SearchScreen } from './screens/SearchScreen';
import { StatsScreen } from './screens/StatsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { DetailScreen } from './screens/DetailScreen';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { EqualizerModal } from './components/EqualizerModal';
import { SongContextSheet } from './components/SongContextSheet';
import { WrappedModal } from './components/WrappedModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { WallpaperLayer } from './components/WallpaperLayer';
import { WallpaperDialog } from './components/WallpaperDialog';

const AppShell: React.FC = () => {
  const { activeTab, detailRoute, toastMessage } = useMusic();

  const renderMainContent = () => {
    if (detailRoute) return <DetailScreen />;

    switch (activeTab) {
      case 'home':
        return <HomeScreen />;
      case 'explore':
        return <ExploreScreen />;
      case 'library':
        return <LibraryScreen />;
      case 'radio':
        return <RadioScreen />;
      case 'together':
        return <TogetherScreen />;
      case 'recognize':
        return <RecognizeScreen />;
      case 'search':
        return <SearchScreen />;
      case 'stats':
        return <StatsScreen />;
      case 'settings':
        return <SettingsScreen />;
      default:
        return <HomeScreen />;
    }
  };

  return (
    <div className="relative min-h-screen bg-[var(--convx-bg)] text-[var(--convx-text)] flex flex-col md:flex-row">
      <WallpaperLayer />
      <Sidebar />
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        <MobileTopBar />
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-10 pt-6 pb-40 md:pb-28">
          {renderMainContent()}
        </main>
      </div>

      <MiniPlayer />
      <MobileBottomNav />

      <NowPlayingSheet />
      <EqualizerModal />
      <WallpaperDialog />
      <SongContextSheet />
      <WrappedModal />
      <OfflineIndicator />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-5 right-5 z-[80] px-4 py-2.5 rounded-2xl bg-neutral-900/95 dark:bg-white/95 text-white dark:text-black text-xs font-semibold shadow-xl border border-white/10 dark:border-black/10"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
};

export function App() {
  return (
    <MusicProvider>
      <AppShell />
    </MusicProvider>
  );
}

export default App;
