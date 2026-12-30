import React, { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { Song } from '../types/music';
import { Artwork } from './Artwork';

interface PlaylistModalProps {
  song: Song | null;
  onClose: () => void;
}

export const PlaylistModal: React.FC<PlaylistModalProps> = ({ song, onClose }) => {
  const { playlists, addSongToPlaylist, createPlaylist, settings } = usePlayer();
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  if (!song) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    createPlaylist(newName, 'Custom Convx Playlist', [song.id]);
    setNewName('');
    setCreating(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md convx-glass rounded-[24px] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[18px] font-bold">Add to Playlist</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-[var(--convx-text-secondary)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-white/5">
          <Artwork palette={song.palette} seed={song.artworkSvgSeed} className="w-11 h-11" rounded="sm" />
          <div className="min-w-0">
            <div className="text-[14px] font-semibold truncate">{song.title}</div>
            <div className="text-[12px] text-[var(--convx-text-secondary)] truncate">{song.artist}</div>
          </div>
        </div>

        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
          {playlists.map((pl) => {
            const added = pl.songIds.includes(song.id);
            return (
              <button
                key={pl.id}
                onClick={() => {
                  addSongToPlaylist(pl.id, song.id);
                  onClose();
                }}
                className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-white/10 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Artwork palette={pl.palette} seed={pl.artworkSvgSeed} className="w-10 h-10" rounded="sm" />
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium truncate">{pl.name}</div>
                    <div className="text-[12px] text-[var(--convx-text-secondary)]">
                      {pl.songIds.length} songs
                    </div>
                  </div>
                </div>
                {added && <Check className="w-4 h-4 shrink-0" style={{ color: settings.accentColor }} />}
              </button>
            );
          })}
        </div>

        {creating ? (
          <form onSubmit={handleCreate} className="flex gap-2">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Playlist name..."
              autoFocus
              className="flex-1 px-3.5 py-2 rounded-full bg-white/10 border border-[var(--convx-border)] text-[14px] outline-none focus:border-white/40"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-full text-[13px] font-semibold text-white cursor-pointer"
              style={{ backgroundColor: settings.accentColor }}
            >
              Create
            </button>
          </form>
        ) : (
          <button
            onClick={() => setCreating(true)}
            className="w-full py-2.5 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center gap-2 text-[14px] font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Playlist
          </button>
        )}
      </div>
    </div>
  );
};
