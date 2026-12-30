import React from 'react';
import { Home, Library, ListMusic, Mic2, Pause, Play, Radio, Search, SkipForward } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { ScreenRoute } from '../types/music';
import { Artwork } from './Artwork';

interface FloatingNavBarProps {
  currentRoute: ScreenRoute;
  onNavigate: (route: ScreenRoute) => void;
}

const MOBILE_TABS: { route: ScreenRoute; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { route: 'home', label: 'Home', icon: Home },
  { route: 'search', label: 'Search', icon: Search },
  { route: 'radio', label: 'Radio', icon: Radio },
  { route: 'library', label: 'Library', icon: Library },
];

export const FloatingNavBar: React.FC<FloatingNavBarProps> = ({ currentRoute, onNavigate }) => {
  const {
    currentSong,
    isPlaying,
    currentTimeSec,
    togglePlayPause,
    nextTrack,
    setPlayerExpanded,
    setPlayerTab,
    settings,
  } = usePlayer();

  const progressPct =
    currentSong && currentSong.durationSec > 0
      ? Math.min(100, (currentTimeSec / currentSong.durationSec) * 100)
      : 0;

  return (
    <>
      {/* Desktop Floating Mini Player Pill */}
      {currentSong && (
        <div
          className={`hidden md:flex fixed bottom-4 z-30 left-1/2 -translate-x-1/2 ${
            settings.sidebarCollapsed ? 'md:ml-[40px]' : 'md:ml-[128px]'
          } w-[min(560px,calc(100vw-300px))] h-[62px] rounded-full px-3 items-center gap-3 transition-all duration-300 ${
            settings.liquidGlass ? 'convx-glass' : 'bg-[var(--convx-bg-elevated)] border border-[var(--convx-border)] shadow-2xl'
          }`}
        >
          {/* Thin progress indicator along bottom inner edge */}
          <div className="absolute bottom-0 left-6 right-6 h-[2px] bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full transition-all duration-150 rounded-full"
              style={{ width: `${progressPct}%`, backgroundColor: settings.accentColor }}
            />
          </div>

          <button
            onClick={() => {
              setPlayerTab('cover');
              setPlayerExpanded(true);
            }}
            className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
          >
            <Artwork
              palette={currentSong.palette}
              seed={currentSong.artworkSvgSeed}
              thumbnailUrl={currentSong.thumbnailUrl}
              title={currentSong.title}
              className="w-10 h-10"
              rounded="full"
              isActive={isPlaying}
              isPlaying={isPlaying}
            />
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-semibold truncate">{currentSong.title}</div>
              <div className="text-[12px] text-[var(--convx-text-secondary)] truncate">
                {currentSong.artist}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => {
                setPlayerTab('lyrics');
                setPlayerExpanded(true);
              }}
              className="p-2 rounded-full hover:bg-white/10 text-[var(--convx-text-secondary)] hover:text-[var(--convx-text)] transition-colors cursor-pointer"
              title="Lyrics"
            >
              <Mic2 className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                setPlayerTab('queue');
                setPlayerExpanded(true);
              }}
              className="p-2 rounded-full hover:bg-white/10 text-[var(--convx-text-secondary)] hover:text-[var(--convx-text)] transition-colors cursor-pointer"
              title="Queue"
            >
              <ListMusic className="w-4 h-4" />
            </button>
            <button
              onClick={togglePlayPause}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-white/12 hover:bg-white/20 transition-colors cursor-pointer"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>
            <button
              onClick={nextTrack}
              className="p-2 rounded-full hover:bg-white/10 transition-colors cursor-pointer"
              title="Next"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Docked Mini Player + Floating Capsule Tab Bar */}
      <div className="md:hidden fixed bottom-3 left-3 right-3 z-30 flex flex-col gap-2">
        {currentSong && (
          <div
            className={`h-[56px] rounded-full px-2.5 flex items-center gap-2.5 relative overflow-hidden ${
              settings.liquidGlass ? 'convx-glass' : 'bg-[var(--convx-bg-elevated)] border border-[var(--convx-border)] shadow-xl'
            }`}
          >
            <div className="absolute bottom-0 left-5 right-5 h-[2px] bg-white/10">
              <div
                className="h-full"
                style={{ width: `${progressPct}%`, backgroundColor: settings.accentColor }}
              />
            </div>
            <button
              onClick={() => {
                setPlayerTab('cover');
                setPlayerExpanded(true);
              }}
              className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
            >
              <Artwork
                palette={currentSong.palette}
                seed={currentSong.artworkSvgSeed}
                thumbnailUrl={currentSong.thumbnailUrl}
                title={currentSong.title}
                className="w-9 h-9"
                rounded="full"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold truncate">{currentSong.title}</div>
                <div className="text-[11px] text-[var(--convx-text-secondary)] truncate">
                  {currentSong.artist}
                </div>
              </div>
            </button>
            <button
              onClick={togglePlayPause}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-white/10"
            >
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </button>
            <button onClick={nextTrack} className="p-2 rounded-full">
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
          </div>
        )}

        <nav
          className={`h-[60px] rounded-full px-2 flex items-center justify-around ${
            settings.liquidGlass ? 'convx-glass' : 'bg-[var(--convx-bg-elevated)] border border-[var(--convx-border)] shadow-xl'
          }`}
        >
          {MOBILE_TABS.map(({ route, label, icon: Icon }) => {
            const active = currentRoute === route;
            return (
              <button
                key={route}
                onClick={() => onNavigate(route)}
                className={`flex flex-col items-center justify-center px-4 py-1.5 rounded-full transition-all ${
                  active ? 'bg-white/12' : 'text-[var(--convx-text-secondary)]'
                }`}
                style={active ? { color: settings.accentColor } : undefined}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold mt-0.5">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
};
