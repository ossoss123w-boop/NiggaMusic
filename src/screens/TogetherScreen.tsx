import React, { useState } from 'react';
import { Check, Copy, LogOut, Plus, Users, X } from 'lucide-react';
import { useMusic } from '../state/MusicContext';
import { ArtworkImage } from '../components/ArtworkImage';
import { joinByBullet } from '../utils/format';

export const TogetherScreen: React.FC = () => {
  const {
    room,
    setRoomUsername,
    createRoom,
    joinRoom,
    leaveRoom,
    setRoomControlMode,
    toggleCollaborativeQueue,
    suggestSongToRoom,
    approveRoomSuggestion,
    rejectRoomSuggestion,
    songs,
    showToast,
  } = useMusic();

  const [joinCodeInput, setJoinCodeInput] = useState('');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl sm:text-[34px] font-extrabold tracking-tight">Listen Together</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          Synchronized listening rooms across browser tabs with collaborative queue controls
        </p>
      </div>

      {!room.roomCode ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-3xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-6 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[var(--convx-accent)]/12 text-[var(--convx-accent)] flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold">Start a Room</h2>
                <p className="text-xs text-neutral-500">Host a synchronized session and share the room code</p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1.5">Your name</label>
              <input
                type="text"
                value={room.username}
                onChange={(e) => setRoomUsername(e.target.value)}
                placeholder="Enter display name"
                className="w-full h-10 px-3.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
              />
            </div>

            <button
              type="button"
              onClick={createRoom}
              className="w-full h-11 rounded-xl bg-[var(--convx-accent)] text-white text-sm font-semibold hover:brightness-110 transition"
            >
              Create Room
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              joinRoom(joinCodeInput);
            }}
            className="rounded-3xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-6 space-y-5 flex flex-col justify-between"
          >
            <div>
              <h2 className="text-lg font-bold">Join Existing Room</h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Open another tab of Convx Music and enter the 6-character code to sync playback
              </p>

              <div className="mt-5">
                <label className="block text-xs font-medium text-neutral-500 mb-1.5">Room code</label>
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="e.g. K8M4P2"
                  maxLength={8}
                  className="w-full h-10 px-3.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-sm font-mono tracking-widest uppercase focus:outline-none focus:ring-2 focus:ring-[var(--convx-accent)]"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full h-11 rounded-xl bg-black/[0.07] dark:bg-white/[0.1] text-sm font-semibold hover:bg-black/12 dark:hover:bg-white/15 transition"
            >
              Join Room
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Active Room Banner */}
          <div className="rounded-3xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-neutral-500">
                {room.role === 'host' ? 'You are the host' : 'You are a guest'} · {room.participants.length} in room
              </p>
              <div className="flex items-center gap-3 mt-1">
                <span className="font-mono text-2xl font-bold tracking-widest">{room.roomCode}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(room.roomCode || '');
                    showToast('Room code copied');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] text-xs font-medium flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Code
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={leaveRoom}
              className="h-10 px-4 rounded-xl bg-red-500/12 text-red-500 text-sm font-semibold flex items-center gap-2 self-start sm:self-auto"
            >
              <LogOut className="w-4 h-4" />
              Leave Room
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Room Settings & Suggestions */}
            <div className="lg:col-span-5 space-y-5">
              {room.role === 'host' && (
                <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-4">
                  <h3 className="text-base font-bold">Playback Control</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRoomControlMode('owner')}
                      className={`p-3 rounded-xl border text-left text-xs ${
                        room.controlMode === 'owner'
                          ? 'border-[var(--convx-accent)] bg-[var(--convx-accent)]/10 font-semibold'
                          : 'border-black/[0.08] dark:border-white/[0.1]'
                      }`}
                    >
                      Only You
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoomControlMode('everyone')}
                      className={`p-3 rounded-xl border text-left text-xs ${
                        room.controlMode === 'everyone'
                          ? 'border-[var(--convx-accent)] bg-[var(--convx-accent)]/10 font-semibold'
                          : 'border-black/[0.08] dark:border-white/[0.1]'
                      }`}
                    >
                      Everyone
                    </button>
                  </div>

                  <label className="flex items-center justify-between gap-3 pt-2 border-t border-black/[0.05] dark:border-white/[0.06] cursor-pointer">
                    <div>
                      <p className="text-sm font-medium">Collaborative queue</p>
                      <p className="text-xs text-neutral-500">Guests can add tracks without approval</p>
                    </div>
                    <input
                      type="checkbox"
                      checked={room.collaborativeQueue}
                      onChange={toggleCollaborativeQueue}
                      className="accent-[var(--convx-accent)] w-4 h-4"
                    />
                  </label>
                </div>
              )}

              {room.pendingSuggestions.length > 0 && (
                <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-3">
                  <h3 className="text-base font-bold">Pending Suggestions</h3>
                  {room.pendingSuggestions.map((sug) => {
                    const song = songs.find((s) => s.id === sug.songId);
                    if (!song) return null;
                    return (
                      <div key={sug.id} className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{song.title}</p>
                          <p className="text-xs text-neutral-500">Suggested by {sug.by}</p>
                        </div>
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => approveRoomSuggestion(sug.id)}
                            className="p-2 rounded-lg bg-emerald-500/15 text-emerald-500"
                            aria-label="Approve"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => rejectRoomSuggestion(sug.id)}
                            className="p-2 rounded-lg bg-red-500/15 text-red-500"
                            aria-label="Reject"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-5 space-y-2">
                <h3 className="text-sm font-bold">Room Activity</h3>
                {room.logs.map((log, i) => (
                  <p key={i} className="text-xs text-neutral-500 dark:text-neutral-400">
                    {log}
                  </p>
                ))}
              </div>
            </div>

            {/* Suggest / Queue tracks */}
            <div className="lg:col-span-7 rounded-2xl bg-[var(--convx-card)] border border-black/[0.06] dark:border-white/[0.08] p-5">
              <h3 className="text-base font-bold mb-3">Queue a Track for the Room</h3>
              <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06] max-h-[420px] overflow-y-auto">
                {songs.slice(0, 8).map((song) => (
                  <div key={song.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <ArtworkImage src={song.artworkUrl} alt={song.title} className="w-10 h-10 rounded-lg shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{song.title}</p>
                        <p className="text-xs text-neutral-500 truncate">
                          {joinByBullet(song.artist, song.album)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => suggestSongToRoom(song)}
                      className="h-9 px-3 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-xs font-medium flex items-center gap-1.5 shrink-0 hover:bg-[var(--convx-accent)] hover:text-white transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {room.collaborativeQueue ? 'Add' : 'Suggest'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
