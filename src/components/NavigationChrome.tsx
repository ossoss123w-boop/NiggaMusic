import React, { useMemo, useState } from 'react';
import {
  AudioWaveform,
  BarChart3,
  Compass,
  Disc3,
  Home,
  Library,
  ListMusic,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Users,
  Loader2,
} from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { NavTab } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { PWAInstallButton } from './PWAInstallButton';
import { formatTime, generateWaveformPeaks, joinByBullet } from '../utils/format';

export const Sidebar: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    setDetailRoute,
    sidebarCollapsed,
    setSidebarCollapsed,
    playlists,
    settings,
    setEqModalOpen,
    addSearchQuery,
    setPendingSearchQuery,
    room,
  } = useMusic();

  const [quickQuery, setQuickQuery] = useState('');

  const navItems: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'explore', label: 'Explore', icon: <Compass className="w-5 h-5" /> },
    { id: 'library', label: 'Library', icon: <Library className="w-5 h-5" /> },
    { id: 'radio', label: 'Radio', icon: <Radio className="w-5 h-5" /> },
    { id: 'together', label: 'Together', icon: <Users className="w-5 h-5" /> },
    { id: 'recognize', label: 'Recognize', icon: <Mic className="w-5 h-5" /> },
    { id: 'stats', label: 'Replay Stats', icon: <BarChart3 className="w-5 h-5" /> },
  ];

  const pinnedPlaylists = playlists.filter((p) => p.pinned);

  const glassClass = settings.glass.enabled ? 'liquid-glass' : 'liquid-glass-solid';

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickQuery.trim()) return;
    addSearchQuery(quickQuery.trim());
    setPendingSearchQuery(quickQuery.trim());
    setDetailRoute(null);
    setActiveTab('search');
  };

  return (
    <aside
      className={`relative z-10 hidden md:flex flex-col shrink-0 h-[calc(100vh-24px)] sticky top-3 ml-3 rounded-[20px] transition-all duration-200 ${glassClass} ${
        sidebarCollapsed ? 'w-[76px] px-2.5 py-4' : 'w-[272px] px-4 py-4'
      }`}
    >
      {/* Brand header */}
      <div className="flex items-center justify-between gap-2 mb-4 px-1">
        {!sidebarCollapsed && (
          <button
            type="button"
            onClick={() => {
              setDetailRoute(null);
              setActiveTab('home');
            }}
            className="flex items-center gap-2.5 text-left min-w-0"
          >
            <img
              src="/assets/aistudio/brand-mark_196433a4.png"
              alt="NGAF"
              className="w-8 h-5 object-contain shrink-0"
            />
            <span className="font-display-convx text-xl font-semibold tracking-tight text-neutral-900 dark:text-white whitespace-nowrap">
              NGAF
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors mx-auto md:mx-0"
        >
          {sidebarCollapsed ? <PanelLeftOpen className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
        </button>
      </div>

      {/* Inline Search Pill (per changelog: inline search bar in floating nav) */}
      {!sidebarCollapsed ? (
        <form onSubmit={handleQuickSearch} className="mb-4">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 absolute left-3 text-neutral-400 pointer-events-none" />
            <input
              type="text"
              value={quickQuery}
              onChange={(e) => {
                const val = e.target.value;
                setQuickQuery(val);
                setPendingSearchQuery(val);
                if (activeTab !== 'search') {
                  setDetailRoute(null);
                  setActiveTab('search');
                }
              }}
              onFocus={() => {
                if (activeTab !== 'search') {
                  setDetailRoute(null);
                  setActiveTab('search');
                }
                if (quickQuery.trim()) {
                  setPendingSearchQuery(quickQuery.trim());
                }
              }}
              placeholder="Search music…"
              aria-label="Search music"
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-sm text-neutral-900 dark:text-white placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]/60"
            />
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => {
            setDetailRoute(null);
            setActiveTab('search');
          }}
          aria-label="Search"
          className={`mb-3 min-h-[42px] w-full flex items-center justify-center rounded-xl transition-colors ${
            activeTab === 'search'
              ? 'bg-[var(--convx-accent)] text-white'
              : 'text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10'
          }`}
        >
          <Search className="w-5 h-5" />
        </button>
      )}

      {/* Primary Nav */}
      <nav className="flex flex-col gap-1 flex-1 overflow-y-auto pr-0.5">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setDetailRoute(null);
                setActiveTab(item.id);
              }}
              title={sidebarCollapsed ? item.label : undefined}
              className={`min-h-[42px] flex items-center gap-3 px-3 rounded-xl text-[15px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                sidebarCollapsed ? 'justify-center px-0' : ''
              } ${
                isActive
                  ? 'bg-[var(--convx-accent)]/12 text-[var(--convx-accent)]'
                  : 'text-neutral-700 dark:text-neutral-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <span className="shrink-0">{item.icon}</span>
              {!sidebarCollapsed && (
                <span className="truncate">
                  {item.label}
                  {item.id === 'together' && room.roomCode ? ` · ${room.roomCode}` : ''}
                </span>
              )}
            </button>
          );
        })}

        {/* Pinned Playlists */}
        {!sidebarCollapsed && pinnedPlaylists.length > 0 && (
          <div className="mt-5 pt-4 border-t border-black/[0.06] dark:border-white/[0.08]">
            <p className="px-3 mb-2 text-xs font-medium text-neutral-500 dark:text-neutral-400">
              Pinned Playlists
            </p>
            <div className="flex flex-col gap-0.5">
              {pinnedPlaylists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => setDetailRoute({ type: 'playlist', id: pl.id })}
                  className="min-h-[38px] flex items-center gap-2.5 px-3 rounded-xl text-sm text-neutral-700 dark:text-neutral-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors text-left"
                >
                  <ArtworkImage src={pl.artworkUrl} alt={pl.title} className="w-6 h-6 rounded shrink-0" />
                  <span className="truncate">{pl.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* Bottom Controls: Equalizer & Settings */}
      <div className="pt-3 mt-2 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-col gap-1">
        <button
          type="button"
          onClick={() => setEqModalOpen(true)}
          title={sidebarCollapsed ? 'Equalizer' : undefined}
          className={`min-h-[42px] flex items-center gap-3 px-3 rounded-xl text-[15px] font-medium text-neutral-700 dark:text-neutral-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap ${
            sidebarCollapsed ? 'justify-center px-0' : ''
          }`}
        >
          <SlidersHorizontal className="w-5 h-5 shrink-0" />
          {!sidebarCollapsed && <span>NGAF Equalizer</span>}
        </button>

        <button
          type="button"
          onClick={() => {
            setDetailRoute(null);
            setActiveTab('settings');
          }}
          title={sidebarCollapsed ? 'Settings' : undefined}
          className={`min-h-[42px] flex items-center gap-3 px-3 rounded-xl text-[15px] font-medium transition-colors whitespace-nowrap ${
            sidebarCollapsed ? 'justify-center px-0' : ''
          } ${
            activeTab === 'settings'
              ? 'bg-[var(--convx-accent)]/12 text-[var(--convx-accent)]'
              : 'text-neutral-700 dark:text-neutral-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
          }`}
        >
          <Settings className="w-5 h-5 shrink-0" />
          {!sidebarCollapsed && <span>Settings</span>}
        </button>

        {!sidebarCollapsed && (
          <div className="pt-1.5">
            <PWAInstallButton />
          </div>
        )}
      </div>
    </aside>
  );
};

export const MiniPlayer: React.FC = () => {
  const {
    currentSong,
    isPlaying,
    isBuffering,
    currentTimeSec,
    togglePlayPause,
    stopPlayback,
    nextTrack,
    prevTrack,
    seek,
    shuffle,
    toggleShuffle,
    repeat,
    cycleRepeat,
    setNowPlayingOpen,
    setNowPlayingMode,
    settings,
    activeDjPlan,
  } = useMusic();

  const peaks = useMemo(
    () => (currentSong ? generateWaveformPeaks(currentSong.id, 44) : []),
    [currentSong],
  );

  if (!currentSong) return null;

  const progressRatio = currentSong.durationSec > 0 ? Math.min(1, currentTimeSec / currentSong.durationSec) : 0;
  const glassClass = settings.glass.enabled ? 'liquid-glass' : 'liquid-glass-solid';

  const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seek(ratio * currentSong.durationSec);
  };

  return (
    <div
      onClick={() => {
        setNowPlayingMode('cover');
        setNowPlayingOpen(true);
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          setNowPlayingMode('cover');
          setNowPlayingOpen(true);
        }
      }}
      className={`fixed z-40 left-3 right-3 bottom-[76px] md:bottom-4 md:left-auto md:right-6 md:w-[min(620px,calc(100vw-320px))] rounded-2xl px-3.5 py-2.5 shadow-xl cursor-pointer transition-transform duration-150 ${glassClass}`}
    >
      <div className="flex items-center gap-3">
        {/* Artwork + Brand App Badge */}
        <div className="relative w-11 h-11 shrink-0">
          <div className="w-11 h-11 rounded-xl overflow-hidden bg-neutral-800 ring-1 ring-white/15">
            <ArtworkImage src={currentSong.artworkUrl} alt={currentSong.title} className="w-full h-full" />
          </div>
          <img
            src="/pwa-192x192.png"
            alt="NGAF"
            className="absolute -bottom-1 -right-1 w-4.5 h-4.5 rounded-md bg-[#09090B] p-[1px] ring-1 ring-[#FA2D48]/80 shadow-md pointer-events-none"
          />
        </div>

        {/* Title, Artist & Exact Minute/Second Time */}
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-semibold text-neutral-900 dark:text-white truncate">
            {currentSong.title}
          </p>
          <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
            <p className="text-[12px] text-neutral-500 dark:text-neutral-400 truncate">
              {joinByBullet(
                currentSong.artist,
                activeDjPlan && activeDjPlan.tier === 'FULL_DJ' ? `Auto-DJ ${Math.round(currentSong.beatGrid.bpm)} BPM` : undefined,
              )}
            </p>
            <span className="shrink-0 text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded-md bg-black/5 dark:bg-white/10 text-neutral-800 dark:text-neutral-100">
              {formatTime(currentTimeSec)} / {formatTime(currentSong.durationSec)}
            </span>
          </div>
        </div>

        {/* Waveform Seek Bar (Desktop / when enabled) */}
        {settings.miniPlayerWaveform && (
          <div
            onClick={handleWaveformClick}
            className="hidden sm:flex items-center gap-[2px] h-7 w-36 px-1 cursor-ew-resize shrink-0"
            title="Click to seek"
          >
            {peaks.map((amp, i) => {
              const filled = i / peaks.length <= progressRatio;
              return (
                <span
                  key={i}
                  style={{ height: `${Math.round(amp * 22)}px` }}
                  className={`w-[2px] rounded-full transition-colors ${
                    filled ? 'bg-[var(--convx-accent)]' : 'bg-neutral-400/35 dark:bg-white/25'
                  }`}
                />
              );
            })}
          </div>
        )}

        {/* Controls */}
        <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
          {settings.miniPlayerMultiIcon && (
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Shuffle"
              className={`hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg transition-colors ${
                shuffle ? 'text-[var(--convx-accent)]' : 'text-neutral-500 dark:text-neutral-400'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>
          )}

          {settings.miniPlayerMultiIcon && (
            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous track"
              className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <SkipBack className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-neutral-900 dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            {isBuffering ? (
              <Loader2 className="w-5 h-5 animate-spin text-[var(--convx-accent)]" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={() => nextTrack(false)}
            aria-label="Siguiente canción"
            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-neutral-900 dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <SkipForward className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={stopPlayback}
            aria-label="Detener reproducción"
            title="Detener por completo"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-neutral-600 dark:text-neutral-300 hover:text-[#FA2D48] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <Square className="w-4 h-4 fill-current" />
          </button>

          {settings.miniPlayerMultiIcon && (
            <>
              <button
                type="button"
                onClick={cycleRepeat}
                aria-label="Repeat mode"
                className={`hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg transition-colors ${
                  repeat !== 'off' ? 'text-[var(--convx-accent)]' : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {repeat === 'one' ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setNowPlayingMode('lyrics');
                  setNowPlayingOpen(true);
                }}
                aria-label="Open lyrics"
                className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <AudioWaveform className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setNowPlayingMode('queue');
                  setNowPlayingOpen(true);
                }}
                aria-label="Open queue"
                className="hidden sm:flex min-w-[36px] min-h-[36px] items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <ListMusic className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Subtle bottom progress hairline when waveform bar is off or on narrow mobile */}
      <div className="mt-1.5 h-[2px] w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden sm:hidden">
        <div
          className="h-full bg-[var(--convx-accent)] transition-all duration-150"
          style={{ width: `${progressRatio * 100}%` }}
        />
      </div>
    </div>
  );
};

export const MobileBottomNav: React.FC = () => {
  const { activeTab, setActiveTab, setDetailRoute, settings } = useMusic();
  const glassClass = settings.glass.enabled ? 'liquid-glass' : 'liquid-glass-solid';

  const tabs: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'explore', label: 'Explore', icon: <Compass className="w-5 h-5" /> },
    { id: 'library', label: 'Library', icon: <Library className="w-5 h-5" /> },
    { id: 'search', label: 'Search', icon: <Search className="w-5 h-5" /> },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className={`md:hidden fixed z-40 left-3 right-3 bottom-3 h-14 rounded-full grid grid-cols-4 items-center px-2 shadow-xl ${glassClass}`}
    >
      {tabs.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setDetailRoute(null);
              setActiveTab(tab.id);
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center rounded-full transition-colors ${
              active ? 'text-[var(--convx-accent)]' : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            {tab.icon}
            <span className="text-[10px] font-medium mt-0.5 leading-none">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
};

export const MobileTopBar: React.FC = () => {
  const { activeTab, setActiveTab, setDetailRoute, setEqModalOpen } = useMusic();

  const titles: Record<NavTab, string> = {
    home: 'NGAF',
    explore: 'Explore',
    library: 'Library',
    radio: 'Radio',
    together: 'Together',
    recognize: 'Recognize',
    search: 'Search',
    stats: 'Replay Stats',
    settings: 'Settings',
  };

  return (
    <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-13 bg-[var(--convx-glass-surface)] backdrop-blur-md border-b border-white/[0.08]">
      <button
        type="button"
        onClick={() => {
          setDetailRoute(null);
          setActiveTab('home');
        }}
        className="flex items-center gap-2 min-h-[44px]"
      >
        <img
          src="/assets/aistudio/brand-mark_196433a4.png"
          alt="NGAF"
          className="w-8 h-5 object-contain shrink-0"
        />
        <span className="font-display-convx text-lg font-semibold tracking-tight">{titles[activeTab]}</span>
      </button>

      <div className="flex items-center gap-1">
        <PWAInstallButton compact />
        <button
          type="button"
          onClick={() => setEqModalOpen(true)}
          aria-label="Equalizer"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-neutral-700 dark:text-neutral-200"
        >
          <SlidersHorizontal className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setDetailRoute(null);
            setActiveTab('recognize');
          }}
          aria-label="Recognize music"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-neutral-700 dark:text-neutral-200"
        >
          <Disc3 className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => {
            setDetailRoute(null);
            setActiveTab('settings');
          }}
          aria-label="Settings"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-neutral-700 dark:text-neutral-200"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>
    </header>
  );
};
