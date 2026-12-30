import React from 'react';
import {
  BarChart3,
  Clock,
  Compass,
  Disc3,
  Home,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Search,
  Settings,
  Sliders,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { ScreenRoute } from '../types/music';
import { Artwork } from './Artwork';

interface FloatingSideBarProps {
  currentRoute: ScreenRoute;
  onNavigate: (route: ScreenRoute) => void;
  onOpenPlaylist: (playlistId: string) => void;
}

const PRIMARY_TABS: { route: ScreenRoute; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { route: 'home', label: 'Home', icon: Home },
  { route: 'search', label: 'Search', icon: Search },
  { route: 'radio', label: 'Radio', icon: Radio },
  { route: 'library', label: 'Library', icon: Library },
];

const SECONDARY_LINKS: { route: ScreenRoute; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { route: 'explore', label: 'Explore', icon: Compass },
  { route: 'equalizer', label: 'Equalizer', icon: Sliders },
  { route: 'history', label: 'History', icon: Clock },
  { route: 'stats', label: 'Stats', icon: BarChart3 },
  { route: 'recognition', label: 'Recognize', icon: Disc3 },
];

export const FloatingSideBar: React.FC<FloatingSideBarProps> = ({
  currentRoute,
  onNavigate,
  onOpenPlaylist,
}) => {
  const { settings, updateSettings, playlists } = usePlayer();
  const collapsed = settings.sidebarCollapsed;
  const pinnedPlaylists = playlists.filter((p) => p.pinned);

  return (
    <aside
      className={`hidden md:flex flex-col fixed top-3 bottom-3 left-3 z-30 transition-all duration-300 ease-out rounded-[20px] ${
        settings.liquidGlass ? 'convx-glass' : 'bg-[var(--convx-bg-elevated)] border border-[var(--convx-border)]'
      } ${collapsed ? 'w-[68px]' : 'w-[244px]'}`}
    >
      {/* Header / Brand + Collapse Toggle */}
      <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} px-3.5 pt-4 pb-2`}>
        {!collapsed && (
          <div className="flex items-center gap-2.5">
            <div
              className="w-7 h-7 rounded-[9px] flex items-center justify-center text-white font-bold text-sm shadow-sm"
              style={{ backgroundColor: settings.accentColor }}
            >
              C
            </div>
            <span className="font-bold text-[17px] tracking-tight">Convx</span>
          </div>
        )}
        <button
          onClick={() => updateSettings({ sidebarCollapsed: !collapsed })}
          className="p-1.5 rounded-full hover:bg-white/10 text-[var(--convx-text-secondary)] hover:text-[var(--convx-text)] transition-colors cursor-pointer"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
      </div>

      {/* Scrollable Nav Items */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-5 no-scrollbar">
        {/* Main Tabs */}
        <nav className="space-y-1">
          {PRIMARY_TABS.map(({ route, label, icon: Icon }) => {
            const active = currentRoute === route;
            return (
              <button
                key={route}
                onClick={() => onNavigate(route)}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-0' : 'gap-3 px-3'
                } h-10 rounded-full text-[14px] font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-white/15 shadow-sm font-semibold'
                    : 'text-[var(--convx-text-secondary)] hover:bg-white/8 hover:text-[var(--convx-text)]'
                }`}
                style={active ? { color: settings.accentColor } : undefined}
                title={collapsed ? label : undefined}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                {!collapsed && <span className="truncate">{label}</span>}
              </button>
            );
          })}
        </nav>

        {/* Secondary Tools */}
        <div className="space-y-1">
          {!collapsed && (
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
              Discover & Audio
            </div>
          )}
          {SECONDARY_LINKS.map(({ route, label, icon: Icon }) => {
            const active = currentRoute === route;
            return (
              <button
                key={route}
                onClick={() => onNavigate(route)}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-0' : 'gap-3 px-3'
                } h-9 rounded-full text-[13.5px] font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-white/15 font-semibold'
                    : 'text-[var(--convx-text-secondary)] hover:bg-white/8 hover:text-[var(--convx-text)]'
                }`}
                style={active ? { color: settings.accentColor } : undefined}
                title={collapsed ? label : undefined}
              >
                <Icon className="w-[17px] h-[17px] shrink-0" />
                {!collapsed && <span className="truncate">{label}</span>}
              </button>
            );
          })}
        </div>

        {/* Pinned Playlists */}
        {pinnedPlaylists.length > 0 && (
          <div className="space-y-1.5">
            {!collapsed && (
              <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--convx-text-tertiary)]">
                Pinned Playlists
              </div>
            )}
            {pinnedPlaylists.map((pl) => (
              <button
                key={pl.id}
                onClick={() => onOpenPlaylist(pl.id)}
                className={`w-full flex items-center ${
                  collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
                } h-10 rounded-full hover:bg-white/8 transition-colors text-left cursor-pointer`}
                title={collapsed ? pl.name : undefined}
              >
                <Artwork palette={pl.palette} seed={pl.artworkSvgSeed} className="w-7 h-7" rounded="sm" />
                {!collapsed && (
                  <span className="text-[13px] font-medium truncate text-[var(--convx-text)]">
                    {pl.name}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Settings Row */}
      <div className="p-2 border-t border-[var(--convx-border)]">
        <button
          onClick={() => onNavigate('settings')}
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-0' : 'gap-3 px-3'
          } h-10 rounded-full text-[14px] font-medium transition-all cursor-pointer ${
            currentRoute === 'settings'
              ? 'bg-white/15 font-semibold'
              : 'text-[var(--convx-text-secondary)] hover:bg-white/8 hover:text-[var(--convx-text)]'
          }`}
          style={currentRoute === 'settings' ? { color: settings.accentColor } : undefined}
          title={collapsed ? 'Settings' : undefined}
        >
          <Settings className="w-[18px] h-[18px] shrink-0" />
          {!collapsed && <span>Settings</span>}
        </button>
      </div>
    </aside>
  );
};
