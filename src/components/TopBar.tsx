import React from 'react';
import { Compass, Disc3, Settings, Sliders } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { ScreenRoute } from '../types/music';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  title: string;
  currentRoute: ScreenRoute;
  onNavigate: (route: ScreenRoute) => void;
}

export const TopBar: React.FC<TopBarProps> = ({ title, currentRoute, onNavigate }) => {
  const { settings } = usePlayer();

  return (
    <header className="sticky top-0 z-20 px-4 md:px-7 py-3.5 flex items-center justify-between backdrop-blur-xl bg-[var(--convx-bg)]/75 border-b border-[var(--convx-border)]/50">
      <div className="flex items-center gap-3">
        <h1 className="text-[24px] md:text-[28px] font-bold tracking-tight">{title}</h1>
      </div>

      <div className="flex items-center gap-2">
        <PWAInstallButton compact />
        <button
          onClick={() => onNavigate('explore')}
          className={`md:hidden p-2 rounded-full transition-colors ${
            currentRoute === 'explore' ? 'bg-white/15' : 'hover:bg-white/10 text-[var(--convx-text-secondary)]'
          }`}
          title="Explore"
        >
          <Compass className="w-5 h-5" />
        </button>
        <button
          onClick={() => onNavigate('equalizer')}
          className={`p-2 rounded-full transition-colors cursor-pointer ${
            currentRoute === 'equalizer'
              ? 'bg-white/15'
              : 'hover:bg-white/10 text-[var(--convx-text-secondary)] hover:text-[var(--convx-text)]'
          }`}
          style={currentRoute === 'equalizer' ? { color: settings.accentColor } : undefined}
          title="Equalizer"
        >
          <Sliders className="w-5 h-5" />
        </button>
        <button
          onClick={() => onNavigate('recognition')}
          className={`p-2 rounded-full transition-colors cursor-pointer ${
            currentRoute === 'recognition'
              ? 'bg-white/15'
              : 'hover:bg-white/10 text-[var(--convx-text-secondary)] hover:text-[var(--convx-text)]'
          }`}
          style={currentRoute === 'recognition' ? { color: settings.accentColor } : undefined}
          title="Song Recognition"
        >
          <Disc3 className="w-5 h-5" />
        </button>
        <button
          onClick={() => onNavigate('settings')}
          className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full convx-glass-subtle hover:bg-white/15 transition-colors cursor-pointer"
          title="Settings & Account"
        >
          <div
            className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold text-white"
            style={{ backgroundColor: settings.accentColor }}
          >
            C
          </div>
          <Settings className="w-3.5 h-3.5 text-[var(--convx-text-secondary)]" />
        </button>
      </div>
    </header>
  );
};
