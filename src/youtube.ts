export interface YouTubeRef {
  videoId: string;
  start: number; // seconds, 0 when absent
}

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be'
]);

// Accepts "90", "90s", "1m30s", "1h2m3s". Returns 0 for anything else.
export function parseStartTime(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return parseInt(raw, 10);
  const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!m || (!m[1] && !m[2] && !m[3])) return 0;
  return (parseInt(m[1] || '0', 10) * 3600) + (parseInt(m[2] || '0', 10) * 60) + parseInt(m[3] || '0', 10);
}

// Pulls the video ID and start time out of the YouTube link forms people paste.
// Returns null when the text isn't a recognisable YouTube video link.
export function parseYouTubeUrl(input: string): YouTubeRef | null {
  const text = input.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : 'https://' + text);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;

  const parts = url.pathname.split('/').filter(Boolean);
  let id: string | null = null;
  if (host === 'youtu.be') {
    id = parts[0] || null;
  } else if (parts[0] === 'watch') {
    id = url.searchParams.get('v');
  } else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
    id = parts[1] || null;
  }
  if (!id || !ID_RE.test(id)) return null;

  const start = parseStartTime(url.searchParams.get('t') || url.searchParams.get('start'));
  return { videoId: id, start };
}

export function embedUrl(ref: YouTubeRef): string {
  const params = new URLSearchParams({ rel: '0', playsinline: '1' });
  if (ref.start > 0) params.set('start', String(ref.start));
  return `https://www.youtube-nocookie.com/embed/${ref.videoId}?${params}`;
}

export function watchUrl(ref: YouTubeRef): string {
  return `https://www.youtube.com/watch?v=${ref.videoId}` + (ref.start > 0 ? `&t=${ref.start}s` : '');
}
