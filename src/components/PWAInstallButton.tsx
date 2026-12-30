import React, { useState } from 'react';
import { Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  showGuideFallback?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  showGuideFallback = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install Convx Music app"
        className={
          compact
            ? 'min-w-[40px] min-h-[40px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-semibold shadow-sm hover:opacity-95 transition'
            : 'w-full h-10 px-3.5 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-sm hover:opacity-95 transition'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        {!compact && <span>Install App</span>}
      </button>
    );
  }

  if (isIOS || showGuideFallback) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          title={isIOS ? 'Install on iOS' : 'How to install app'}
          className={
            compact
              ? 'min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10 transition'
              : 'w-full h-10 px-3.5 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-xs font-semibold flex items-center justify-center gap-2 hover:bg-black/10 dark:hover:bg-white/15 transition'
          }
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          {!compact && <span>{isIOS ? 'Install on iOS' : 'Install App'}</span>}
        </button>

        {showGuide && (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setShowGuide(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-[var(--convx-card)] border border-black/10 dark:border-white/12 p-6 shadow-2xl space-y-3"
            >
              <h3 className="text-lg font-bold tracking-tight">
                {isIOS ? 'Install on iPhone / iPad' : 'Install Convx Music'}
              </h3>
              {isIOS ? (
                <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
                  1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                  <br />
                  2. Scroll down and tap <strong>Add to Home Screen</strong>.
                  <br />
                  3. Open Convx from your Home Screen for uninterrupted lock-screen playback.
                </p>
              ) : (
                <p className="text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
                  Open your browser menu (<strong>⋮</strong> in Chrome or address bar install icon) and select{' '}
                  <strong>Install app</strong> / <strong>Add to Home screen</strong> for standalone background playback.
                </p>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full h-10 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-semibold"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[65] flex items-center gap-2 rounded-full bg-amber-500/95 backdrop-blur-md px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg whitespace-nowrap"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Sin conexión · Escuchando canciones guardadas en offline</span>
    </div>
  );
};
