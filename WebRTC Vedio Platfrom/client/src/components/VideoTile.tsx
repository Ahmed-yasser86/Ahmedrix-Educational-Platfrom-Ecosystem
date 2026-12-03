import type { RefObject } from 'react';

interface VideoTileProps {
  label: string;
  testId: string;
  videoRef: RefObject<HTMLVideoElement>;
  mediaState: string;
  filterClass?: string;
  muted?: boolean;
  mutedLabel?: string;
  onVideoClick?: () => void;
}

export function VideoTile({
  label,
  testId,
  videoRef,
  mediaState,
  filterClass = '',
  muted = false,
  mutedLabel,
  onVideoClick
}: VideoTileProps) {
  return (
    <figure className="video-tile">
      <video
        ref={videoRef}
        className={`video-surface ${filterClass}`.trim()}
        autoPlay
        muted={muted}
        playsInline
        poster="/placeholder.png"
        data-testid={testId}
        onClick={onVideoClick}
        aria-label={label}
      />
      <figcaption className="video-label">
        <span>{label}</span>
        <span className="media-state" data-testid={`${testId}-state`}>{mediaState}</span>
      </figcaption>
      {mutedLabel && (
        <p className="mic-status" data-testid="mic-status" aria-hidden="false">{mutedLabel}</p>
      )}
    </figure>
  );
}
