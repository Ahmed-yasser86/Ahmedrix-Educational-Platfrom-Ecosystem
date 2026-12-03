import type { VideoFilter } from '../lib/videoFx';
import type { ConnectionStatus } from '../types';

interface ControlsProps {
  audioEnabled: boolean;
  videoEnabled: boolean;
  filter: VideoFilter | null;
  status: ConnectionStatus;
  joined: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onCycleFilter: () => void;
  onReconnect: () => void;
}

export function Controls({
  audioEnabled,
  videoEnabled,
  filter,
  status,
  joined,
  onToggleMic,
  onToggleCam,
  onCycleFilter,
  onReconnect
}: ControlsProps) {
  const needsReconnect = joined && (status === 'error' || status === 'disconnected');

  return (
    <div className="controls" role="group" aria-label="Call controls">
      <button
        type="button"
        id="toggle-mic"
        className="btn btn-control"
        role="switch"
        aria-checked={audioEnabled}
        aria-label="Microphone"
        data-testid="toggle-mic"
        onClick={onToggleMic}
      >
        <span className="btn-icon" aria-hidden="true">{audioEnabled ? 'ON' : 'OFF'}</span>
        <span className="btn-text">Microphone</span>
      </button>

      <button
        type="button"
        id="toggle-cam"
        className="btn btn-control"
        role="switch"
        aria-checked={videoEnabled}
        aria-label="Camera"
        data-testid="toggle-cam"
        onClick={onToggleCam}
      >
        <span className="btn-icon" aria-hidden="true">{videoEnabled ? 'ON' : 'OFF'}</span>
        <span className="btn-text">Camera</span>
      </button>

      <button
        type="button"
        id="filter-button"
        className="btn btn-secondary"
        data-testid="filter-button"
        onClick={onCycleFilter}
        title="Cycle your video filter"
      >
        Filter: {filter || 'None'}
      </button>

      {needsReconnect && (
        <button type="button" className="btn btn-secondary" data-testid="reconnect-button" onClick={onReconnect}>
          Reconnect
        </button>
      )}
    </div>
  );
}
