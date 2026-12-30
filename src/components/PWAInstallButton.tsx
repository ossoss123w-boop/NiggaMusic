import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { settings } = usePlayer();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`flex items-center gap-1.5 rounded-full font-semibold transition-all cursor-pointer ${
          compact
            ? 'px-3 py-1.5 text-[12px] convx-glass-subtle hover:bg-white/15'
            : 'px-4 py-2 text-[13px] text-white shadow-md hover:opacity-90'
        }`}
        style={compact ? { color: settings.accentColor } : { backgroundColor: settings.accentColor }}
        title="Instalar App (PWA) para reproducción en segundo plano"
      >
        {isIOS ? <Smartphone className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
        <span>{compact ? 'Instalar' : 'Instalar App'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-[24px] convx-glass p-6 space-y-4 border border-white/15 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-[17px] font-bold">Instalar Convx Music</h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="text-[13.5px] text-[var(--convx-text-secondary)] space-y-2.5 leading-relaxed">
                <p>Instálala en tu iPhone o iPad para escuchar con la pantalla bloqueada:</p>
                <p className="flex items-center gap-2 text-[var(--convx-text)] font-medium">
                  <Share className="w-4 h-4 shrink-0" style={{ color: settings.accentColor }} />
                  1. Pulsa el botón <strong>Compartir</strong> en Safari.
                </p>
                <p className="text-[var(--convx-text)] font-medium">
                  2. Desliza y pulsa <strong>Añadir a pantalla de inicio</strong>.
                </p>
              </div>
            ) : (
              <div className="text-[13.5px] text-[var(--convx-text-secondary)] space-y-2.5 leading-relaxed">
                <p>
                  Abre el menú de tu navegador (⋮ o icono de instalar en la barra de direcciones) y selecciona{' '}
                  <strong className="text-[var(--convx-text)]">Instalar Convx Music</strong>.
                </p>
                <p className="text-[12px]">
                  Al abrirla como app instalada tendrás controles en pantalla de bloqueo y paso automático de canciones en segundo plano.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 rounded-full font-semibold text-[13.5px] text-white cursor-pointer"
              style={{ backgroundColor: settings.accentColor }}
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};
