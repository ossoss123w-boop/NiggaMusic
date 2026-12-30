import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Link2, RotateCcw, Sparkles, Upload, X } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { WALLPAPER_PRESETS } from '../data/wallpapers';

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Selecciona una imagen válida (JPG, PNG, WebP).'));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error('La imagen supera los 12 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no compatible.'));
      img.onload = () => {
        const maxSide = 1400;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la imagen.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.72);
        if (compressed.length > 1_100_000) {
          resolve(canvas.toDataURL('image/jpeg', 0.52));
          return;
        }
        resolve(compressed);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function isValidImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export const WallpaperDialog: React.FC = () => {
  const {
    wallpaperDialogOpen,
    setWallpaperDialogOpen,
    settings,
    updateSettings,
    updateGlassSettings,
    updateWallpaperSettings,
    showToast,
  } = useMusic();

  const [urlInput, setUrlInput] = useState(
    settings.wallpaper.kind === 'url' ? settings.wallpaper.imageUrl : '',
  );
  const [urlError, setUrlError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (wallpaperDialogOpen && settings.wallpaper.kind === 'url') {
      setUrlInput(settings.wallpaper.imageUrl);
    }
  }, [wallpaperDialogOpen, settings.wallpaper.kind, settings.wallpaper.imageUrl]);

  if (!wallpaperDialogOpen) return null;

  const handleApplyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!isValidImageUrl(trimmed)) {
      setUrlError('Introduce una URL válida que empiece por https:// o http://');
      return;
    }
    setUrlError(null);
    updateWallpaperSettings({ kind: 'url', imageUrl: trimmed });
    showToast('Fondo por URL aplicado');
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      updateWallpaperSettings({ kind: 'upload', imageUrl: dataUrl });
      setUrlError(null);
      showToast('Fondo personalizado aplicado');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al subir la imagen');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
      onClick={() => setWallpaperDialogOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Fondo de pantalla y transparencia"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-3xl bg-[#16161b]/95 border border-white/15 p-5 sm:p-6 text-white shadow-2xl space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl glass-btn flex items-center justify-center text-[var(--convx-accent)]">
              <ImageIcon className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">Fondo y Transparencia</h2>
              <p className="text-xs text-white/60">Personaliza el fondo y la opacidad de los botones</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setWallpaperDialogOpen(false)}
            aria-label="Cerrar"
            className="min-w-[40px] min-h-[40px] rounded-full glass-btn flex items-center justify-center hover:bg-white/20 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Presets */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white/80">Estilos rápidos</span>
            <button
              type="button"
              onClick={() => {
                updateWallpaperSettings({ kind: 'none' });
                showToast('Fondo clásico oscuro');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition ${
                settings.wallpaper.kind === 'none'
                  ? 'bg-[var(--convx-accent)] text-white'
                  : 'glass-btn text-white/75 hover:text-white'
              }`}
            >
              Sin fondo (Oscuro)
            </button>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {WALLPAPER_PRESETS.map((preset) => {
              const active =
                settings.wallpaper.kind === 'preset' && settings.wallpaper.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updateWallpaperSettings({ kind: 'preset', presetId: preset.id })}
                  className={`group flex flex-col items-center gap-1.5 p-1.5 rounded-2xl border transition ${
                    active ? 'border-[var(--convx-accent)] bg-white/10' : 'border-white/10 hover:border-white/25'
                  }`}
                >
                  <span
                    className="w-full h-11 rounded-xl border border-white/15"
                    style={{ backgroundImage: preset.backgroundCss }}
                  />
                  <span className="text-[11px] font-medium text-white/85 truncate w-full text-center">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Upload or URL */}
        <div className="space-y-3 pt-2 border-t border-white/10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white/80">Imagen personalizada</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleUploadFile}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3.5 rounded-xl glass-btn hover:bg-white/20 text-xs font-semibold flex items-center gap-2 transition whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploading ? 'Procesando…' : 'Subir desde dispositivo'}
            </button>
          </div>

          <form onSubmit={handleApplyUrl} className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-white/45" />
              <input
                type="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="https://ejemplo.com/mi-fondo.jpg"
                className="w-full h-10 pl-8 pr-3 rounded-xl bg-white/[0.07] border border-white/12 text-xs text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
              />
            </div>
            <button
              type="submit"
              className="h-10 px-4 rounded-xl bg-[var(--convx-accent)] text-white text-xs font-semibold shrink-0 hover:brightness-110 transition"
            >
              Aplicar
            </button>
          </form>
          {urlError && <p className="text-[11px] text-red-400">{urlError}</p>}
        </div>

        {/* Sliders: Button transparency, Glass opacity, Blur, Dim */}
        <div className="space-y-3.5 pt-3 border-t border-white/10">
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--convx-accent)]" />
                Transparencia de botones
              </span>
              <span className="tabular-nums text-white/75">
                {Math.round(settings.buttonOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.04}
              max={0.55}
              step={0.02}
              value={settings.buttonOpacity}
              onChange={(e) => updateSettings({ buttonOpacity: parseFloat(e.target.value) })}
              className="w-full accent-[var(--convx-accent)]"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium">Opacidad del cristal y tarjetas</span>
              <span className="tabular-nums text-white/75">
                {Math.round(settings.glass.tintOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.18}
              max={0.95}
              step={0.02}
              value={settings.glass.tintOpacity}
              onChange={(e) => updateGlassSettings({ tintOpacity: parseFloat(e.target.value) })}
              className="w-full accent-[var(--convx-accent)]"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium">Desenfoque del fondo</span>
              <span className="tabular-nums text-white/75">{settings.wallpaper.blurPx}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={36}
              step={1}
              value={settings.wallpaper.blurPx}
              onChange={(e) => updateWallpaperSettings({ blurPx: parseInt(e.target.value, 10) })}
              className="w-full accent-[var(--convx-accent)]"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium">Oscurecimiento para lectura</span>
              <span className="tabular-nums text-white/75">
                {Math.round(settings.wallpaper.dimOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.15}
              max={0.85}
              step={0.05}
              value={settings.wallpaper.dimOpacity}
              onChange={(e) => updateWallpaperSettings({ dimOpacity: parseFloat(e.target.value) })}
              className="w-full accent-[var(--convx-accent)]"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={() => {
              updateWallpaperSettings({
                kind: 'none',
                presetId: 'nocturno',
                imageUrl: '',
                blurPx: 14,
                dimOpacity: 0.45,
              });
              updateSettings({ buttonOpacity: 0.14 });
              updateGlassSettings({ tintOpacity: 0.72 });
              showToast('Fondo y transparencia restablecidos');
            }}
            className="h-9 px-3 rounded-xl glass-btn hover:bg-white/20 text-xs font-medium flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restablecer
          </button>

          <button
            type="button"
            onClick={() => setWallpaperDialogOpen(false)}
            className="h-9 px-5 rounded-xl bg-white text-black text-xs font-bold hover:bg-white/90 transition"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
};
