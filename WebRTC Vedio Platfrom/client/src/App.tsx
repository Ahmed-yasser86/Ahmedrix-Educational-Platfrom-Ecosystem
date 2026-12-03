import { ChatPanel } from './components/ChatPanel';
import { Controls } from './components/Controls';
import { VideoTile } from './components/VideoTile';
import { useWebRoom } from './hooks/useWebRoom';
import type { ConnectionStatus } from './types';

const STATUS_LABELS: Record<ConnectionStatus, string> = {
  idle: 'Disconnected',
  connecting: 'Connecting...',
  waiting: 'Waiting for peer...',
  'peer-joined': 'Peer joined',
  connected: 'Connected',
  disconnected: 'Disconnected',
  error: 'Connection error'
};

export default function App() {
  const room = useWebRoom();

  const selfMediaState = `Camera ${room.videoEnabled ? 'on' : 'off'} · Mic ${room.audioEnabled ? 'on' : 'off'}`;
  const isLive = room.status === 'connected';
  const peerMediaState = isLive
    ? `Camera ${room.peerFeatures.video === false ? 'off' : 'on'} · Mic ${room.peerFeatures.audio === false ? 'off' : 'on'}`
    : room.status === 'connecting' || room.status === 'peer-joined'
      ? 'Connecting...'
      : 'Waiting to connect';

  return (
    <div className="app-shell" data-testid="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <p className="eyebrow">Secure peer-to-peer room</p>
          <h1 id="room-title" data-testid="room-title">Room {room.roomId}</h1>
          <p id="room-subtitle" className="subtle" data-testid="room-subtitle">
            Share this link after joining to connect with another participant.
          </p>
          <div className="invite-row">
            <input
              className="invite-link"
              data-testid="invite-link"
              aria-label="Invite link"
              readOnly
              value={room.inviteUrl}
              onFocus={(event) => event.target.select()}
            />
            <button type="button" className="btn btn-secondary" data-testid="copy-link" onClick={room.copyInvite}>
              {room.copied ? 'Copied!' : 'Copy link'}
            </button>
          </div>
        </div>

        <div className="topbar-actions">
          <p
            id="connection-status"
            className={`status-pill status-${room.status}`}
            data-testid="connection-status"
            data-status={room.status}
            role="status"
            aria-live="polite"
          >
            {STATUS_LABELS[room.status]}
          </p>
          <button
            type="button"
            id="call-button"
            className={`btn btn-primary ${room.joined ? 'leave' : 'join'}`}
            data-testid="call-button"
            aria-pressed={room.joined}
            aria-describedby="room-subtitle"
            onClick={() => { if (room.joined) room.leave(); else void room.join(); }}
          >
            <span data-testid={room.joined ? 'leave-button' : 'join-button'}>
              {room.joined ? 'Leave Call' : 'Join Call'}
            </span>
          </button>
        </div>
      </header>

      <main id="interface" className="app-main">
        <section className="video-panel card" aria-labelledby="videos-heading">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Video</p>
              <h2 id="videos-heading">Participants</h2>
            </div>
            <p
              id="call-feedback"
              className={`feedback ${room.feedback.type}`}
              data-testid="feedback"
              role="status"
              aria-live="polite"
            >
              {room.feedback.message}
            </p>
          </div>

          <div id="videos" className="video-grid" data-testid="video-grid">
            <VideoTile
              label="You"
              testId="self-video"
              videoRef={room.selfVideoRef}
              mediaState={selfMediaState}
              filterClass={room.selfFilterClass}
              muted
              onVideoClick={room.cycleFilter}
            />
            <VideoTile
              label="Remote participant"
              testId="peer-video"
              videoRef={room.peerVideoRef}
              mediaState={peerMediaState}
              filterClass={room.peerFilterClass}
              mutedLabel={room.peerMuted ? 'Remote participant is muted.' : undefined}
            />
          </div>

          <Controls
            audioEnabled={room.audioEnabled}
            videoEnabled={room.videoEnabled}
            filter={room.selfFilter}
            status={room.status}
            joined={room.joined}
            onToggleMic={room.toggleMic}
            onToggleCam={room.toggleCam}
            onCycleFilter={room.cycleFilter}
            onReconnect={room.reconnect}
          />
          {room.mediaError && <p className="media-note" data-testid="media-error">{room.mediaError}</p>}
        </section>

        <ChatPanel
          messages={room.messages}
          onSendMessage={room.sendMessage}
          onSendImage={room.sendImage}
        />
      </main>
    </div>
  );
}
