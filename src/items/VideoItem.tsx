import { VideoData } from '../types';
import { embedUrl, watchUrl } from '../youtube';

export function VideoItem({ data, fg }: { data: VideoData; fg?: string }) {
  if (!data.videoId) {
    return (
      <div className="item-video-empty" style={{ color: fg }}>
        <span>▶</span>
        <small>Add a YouTube link with the ✎ button in edit mode</small>
      </div>
    );
  }
  const ref = { videoId: data.videoId, start: data.start || 0 };
  return (
    <div className="item-video">
      <div className="item-video-header" style={{ color: fg }}>
        <span className="item-video-title">{data.title || 'Video'}</span>
        <a
          className="item-video-open"
          href={watchUrl(ref)}
          target="_blank"
          rel="noopener noreferrer"
          title="Open on YouTube"
          onClick={e => e.stopPropagation()}
        >
          Open on YouTube ↗
        </a>
      </div>
      <iframe
        className="item-video-frame"
        src={embedUrl(ref)}
        title={data.title || 'YouTube video'}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
    </div>
  );
}
