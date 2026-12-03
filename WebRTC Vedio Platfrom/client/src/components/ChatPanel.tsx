import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ChatMessage } from '../types';

interface ChatPanelProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => boolean;
  onSendImage: (file: File) => void;
}

export function ChatPanel({ messages, onSendMessage, onSendImage }: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const logRef = useRef<HTMLOListElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (onSendMessage(draft)) setDraft('');
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) onSendImage(file);
    event.target.value = '';
  };

  return (
    <aside className="chat-panel card" aria-labelledby="chat-heading">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Chat</p>
          <h2 id="chat-heading">Room messages</h2>
        </div>
        <p className="subtle">Messages and images travel over the peer connection.</p>
      </div>

      <ol
        ref={logRef}
        id="chat-log"
        className="chat-log"
        data-testid="chat-log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.map((message) => (
          <li
            key={message.id}
            className={[
              message.sender,
              message.imageUrl ? 'img' : '',
              message.received ? 'received' : '',
              message.delayed ? 'delayed' : ''
            ].filter(Boolean).join(' ')}
            data-timestamp={String(message.timeStamp)}
          >
            <span className="message-text">{message.text}</span>
            {message.imageUrl && (
              <img src={message.imageUrl} alt={message.imageName ? `Shared image: ${message.imageName}` : 'Shared image'} />
            )}
          </li>
        ))}
      </ol>
      {messages.length === 0 && (
        <p className="chat-empty" data-testid="chat-empty">No messages yet. Say hello when you connect.</p>
      )}

      <form id="chat-form" className="chat-form" data-testid="chat-form" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor="chat-msg">Message</label>
        <input
          id="chat-msg"
          name="chat-msg"
          type="text"
          autoComplete="off"
          maxLength={1000}
          placeholder="Type a message..."
          data-testid="chat-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="chat-actions">
          <button
            type="button"
            id="chat-img-btn"
            className="btn btn-secondary"
            data-testid="chat-image"
            onClick={() => fileRef.current?.click()}
          >
            Send image
          </button>
          <button type="submit" id="chat-btn" className="btn btn-primary" data-testid="chat-send">Send</button>
        </div>
        <input
          ref={fileRef}
          className="temp"
          type="file"
          accept=".gif,.jpg,.jpeg,.png,image/*"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="chat-image-input"
          onChange={handleFileChange}
        />
      </form>
    </aside>
  );
}
