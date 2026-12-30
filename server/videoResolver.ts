import { getYt } from './musicProvider.ts';

const videoCache = new Map<string, { videoId: string; title: string; isMusicVideo: boolean; at: number }>();

export async function resolveMusicVideo(params: {
  title: string;
  artist: string;
  fallbackVideoId?: string;
}): Promise<{ videoId: string; title: string; isMusicVideo: boolean }> {
  const cleanTitle = params.title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();
  const cleanArtist = (params.artist.split(',')[0] || params.artist).trim();
  const cacheKey = `${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}::${params.fallbackVideoId || ''}`;

  const cached = videoCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
    return { videoId: cached.videoId, title: cached.title, isMusicVideo: cached.isMusicVideo };
  }

  try {
    const yt = await getYt();
    const query = `${cleanArtist} ${cleanTitle} official music video`;
    const search = await yt.search(query, { type: 'video' });
    const videos = (search.videos || []) as Array<{
      id?: string;
      video_id?: string;
      title?: { text?: string };
      duration?: { seconds?: number };
    }>;

    const mvRegex = /\b(official\s+(music\s+)?video|videoclip|m\/v|visualizer)\b/i;
    const banRegex = /\b(reaction|reacci[oó]n|tutorial|cover|karaoke|8d|nightcore|sped up|slowed|interview|1\s*hour)\b/i;

    let chosen: { videoId: string; title: string; isMusicVideo: boolean } | null = null;
    for (const v of videos.slice(0, 8)) {
      const vid = String(v.id || v.video_id || '');
      const t = v.title?.text || '';
      if (!/^[a-zA-Z0-9_-]{11}$/.test(vid)) continue;
      if (banRegex.test(t)) continue;
      const dur = v.duration?.seconds || 0;
      if (dur > 600 || (dur > 0 && dur < 45)) continue;
      if (mvRegex.test(t)) {
        chosen = { videoId: vid, title: t, isMusicVideo: true };
        break;
      }
      if (!chosen) {
        chosen = { videoId: vid, title: t, isMusicVideo: false };
      }
    }

    if (chosen) {
      videoCache.set(cacheKey, { ...chosen, at: Date.now() });
      return chosen;
    }
  } catch {
    // Fallback to track videoId below
  }

  const fb = params.fallbackVideoId && /^[a-zA-Z0-9_-]{11}$/.test(params.fallbackVideoId)
    ? params.fallbackVideoId
    : '';
  return { videoId: fb, title: params.title, isMusicVideo: false };
}
