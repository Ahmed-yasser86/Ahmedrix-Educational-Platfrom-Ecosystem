'use strict';

const VideoFX = class {
  constructor() {
    this.filters = ['grayscale', 'sepia', 'noir', 'psychedelic'];
  }
  cycleFilter() {
    const filter = this.filters.shift();
    this.filters.push(filter);
    return filter;
  }
};

const $self = {
  rtcConfig: null,
  mediaConstraints: { video: true, audio: true },
  isPolite: false,
  isMakingOffer: false,
  isIgnoringOffer: false,
  isSettingRemoteAnswerPending: false,
  mediaStream: new MediaStream(),
  mediaTracks: {},
  features: { audio: false, video: true },
  filters: new VideoFX(),
  messageQueue: []
};

let $peer = {
  connection: new RTCPeerConnection($self.rtcConfig),
  mediaStream: new MediaStream(),
  mediaTracks: {},
  features: {}
};

function byId(id) { return document.getElementById(id); }
function q(sel) { return document.querySelector(sel); }

function setFeedback(message, type = '') {
  const el = byId('call-feedback');
  if (!el) return;
  el.textContent = message || '';
  el.className = `feedback${type ? ' ' + type : ''}`;
}

function setConnectionStatus(text) {
  const el = byId('connection-status');
  if (el) el.textContent = text;
}

function updateSelfMediaState() {
  const el = byId('self-media-state');
  if (!el) return;
  const cam = $self.features.video ? 'Camera on' : 'Camera off';
  const mic = $self.features.audio ? 'Mic on' : 'Mic off';
  el.textContent = `${cam} · ${mic}`;
}

function updatePeerMediaState() {
  const el = byId('peer-media-state');
  if (!el) return;
  const state = $peer.connection?.connectionState || 'disconnected';
  if (state === 'connected') {
    const cam = $peer.features?.video === false ? 'Camera off' : 'Camera on';
    const mic = $peer.features?.audio ? 'Mic on' : 'Mic off';
    el.textContent = `${cam} · ${mic}`;
  } else if (state === 'connecting' || state === 'new') {
    el.textContent = 'Connecting...';
  } else {
    el.textContent = 'Waiting to connect';
  }
}

function syncMediaButtons() {
  const micBtn = byId('toggle-mic');
  const camBtn = byId('toggle-cam');
  if (micBtn) micBtn.setAttribute('aria-checked', String(!!$self.features.audio));
  if (camBtn) camBtn.setAttribute('aria-checked', String(!!$self.features.video));
  updateSelfMediaState();
}

function DisplayStream(stream, selector) {
  const element = q(selector);
  if (!element) return;
  element.srcObject = stream;
}

function scrollToEnd(el) {
  if (!el) return;
  if (el.scrollTo) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  else el.scrollTop = el.scrollHeight;
}

function ResetScreenToDefault() {
  const status = byId('mic-status');
  if (status) status.setAttribute('aria-hidden', 'true');
  updatePeerMediaState();
}

const FeatureFunctions = {
  audio: function () {
    const status = byId('mic-status');
    if (!status) return;
    const isPeerMuted = !$peer.features?.audio;
    status.setAttribute('aria-hidden', String(!isPeerMuted));
    updatePeerMediaState();
  },
  video: function () {
    if ($peer.mediaTracks.video) {
      if ($peer.features?.video) {
        if (!$peer.mediaStream.getTracks().includes($peer.mediaTracks.video)) {
          $peer.mediaStream.addTrack($peer.mediaTracks.video);
        }
      } else {
        try { $peer.mediaStream.removeTrack($peer.mediaTracks.video); } catch (e) { /* ignore */ }
      }
      DisplayStream($peer.mediaStream, '#peer');
    }
    updatePeerMediaState();
  }
};

function ShareFeature(...features) {
  const featuresToShare = {};
  if ($peer.featuresChannel && $peer.featuresChannel.readyState === 'open') {
    for (const f of features) featuresToShare[f] = $self.features[f];
    try { $peer.featuresChannel.send(JSON.stringify(featuresToShare)); } catch (e) { console.warn('Error sending feature:', e); }
  }
}

function prepareNamespace(hash, setLocation) {
  let ns = String(hash || '').replace(/^#/, '');
  if (/^[0-9]{7}$/.test(ns)) return ns;
  ns = Math.random().toString().substring(2, 9);
  if (setLocation) window.location.hash = ns;
  return ns;
}

const namespace = prepareNamespace(window.location.hash, true);
const socket = io('/' + namespace, { autoConnect: false });

const roomTitle = byId('room-title');
if (roomTitle) roomTitle.textContent = `Room ${namespace}`;
document.title = `Room ${namespace} - WebRTC Video Room`;

function updateCallButton(joined) {
  const callButton = byId('call-button');
  if (!callButton) return;
  callButton.className = joined ? 'btn btn-primary leave' : 'btn btn-primary join';
  callButton.textContent = joined ? 'Leave Call' : 'Join Call';
  callButton.setAttribute('aria-pressed', String(joined));
}

function JoinCall() {
  socket.open();
  setConnectionStatus('Connecting...');
  setFeedback('Joining room...');
  sendRoomToDotNet();
}

function LeaveCall() {
  socket.close();
  ResetPeer($peer);
  updateCallButton(false);
  setConnectionStatus('Disconnected');
  setFeedback('You left the call.');
  updatePeerMediaState();
}

function handleCallButton(event) {
  const btn = event.currentTarget;
  if (btn.classList.contains('join')) {
    updateCallButton(true);
    JoinCall();
  } else {
    LeaveCall();
  }
}

const callButtonEl = byId('call-button');
if (callButtonEl) callButtonEl.addEventListener('click', handleCallButton);

// ---- Socket handlers ----
function RegisterSocketCallbacks() {
  socket.on('connect', handleSocketConnect);
  socket.on('disconnect', handleSocketDisconnectEvent);
  socket.on('disconnected peer', handleSocketPeerDisconnected);
  socket.on('connected peer', handleSocketConnectedToPeer);
  socket.on('signal', handleSocketSignal);
  socket.on('connect_error', (err) => {
    console.error('Socket connect error:', err);
    setFeedback('Unable to connect to signaling server.', 'error');
    setConnectionStatus('Connection error');
    updateCallButton(false);
  });
}

function handleSocketConnect() {
  console.log('Socket connected');
  setConnectionStatus('Waiting for peer...');
  setFeedback('Connected to signaling. Waiting for another participant.');
  EstablishCallFeature();
}

function handleSocketDisconnectEvent() {
  console.log('Socket disconnected');
  setConnectionStatus('Disconnected');
}

function handleSocketPeerDisconnected() {
  console.log('Peer disconnected');
  setFeedback('Remote participant left the room.');
  setConnectionStatus('Waiting for peer...');
  ResetPeer($peer);
  EstablishCallFeature();
}

function handleSocketConnectedToPeer() {
  console.log('Socket connected to peer');
  $self.isPolite = true;
  setFeedback('Remote participant joined. Establishing connection...');
  setConnectionStatus('Peer joined');
  updatePeerMediaState();
}

async function handleSocketSignal({ description, candidate } = {}) {
  if (description) {
    const readyForOffer = !$self.isMakingOffer && ($peer.connection.signalingState === 'stable' || $self.isSettingRemoteAnswerPending);
    const isOfferCollision = description.type === 'offer' && !readyForOffer;
    $self.isIgnoringOffer = !$self.isPolite && isOfferCollision;
    if ($self.isIgnoringOffer) return;

    $self.isSettingRemoteAnswerPending = description.type === 'answer';
    try {
      await $peer.connection.setRemoteDescription(description);
    } finally {
      $self.isSettingRemoteAnswerPending = false;
    }

    if (description.type === 'offer') {
      const answer = await $peer.connection.createAnswer();
      await $peer.connection.setLocalDescription(answer);
      socket.emit('signal', { description: $peer.connection.localDescription });
    }
  } else if (candidate) {
    try {
      await $peer.connection.addIceCandidate(candidate);
    } catch (e) {
      if (!$self.isIgnoringOffer) console.error('Could not add remote ICE candidate:', e);
    }
  }
}

RegisterSocketCallbacks();

// ---- RTC handlers ----
function RegisterRTCcallbacks(peerConnection) {
  peerConnection.onnegotiationneeded = handleRtcNegotiation;
  peerConnection.onicecandidate = handleRTCIceCandidate;
  peerConnection.ontrack = handleRTCPeerTrack;
  peerConnection.onconnectionstatechange = handleRtcConnectionChange;
  peerConnection.ondatachannel = handleRtcDataChannel;
}

function handleRtcDataChannel({ channel }) {
  const label = channel.label || '';
  if (label.startsWith('filter-')) {
    const peerVideo = byId('peer');
    if (peerVideo) peerVideo.className = label;
    channel.onopen = function () { channel.close(); };
  }
  if (label.startsWith('image-')) {
    receiveFiles(channel);
  }
}

async function handleRtcNegotiation() {
  try {
    $self.isMakingOffer = true;
    const offer = await $peer.connection.createOffer();
    await $peer.connection.setLocalDescription(offer);
    socket.emit('signal', { description: $peer.connection.localDescription });
  } catch (e) {
    console.error('Negotiation error:', e);
  } finally {
    $self.isMakingOffer = false;
  }
}

function handleRtcConnectionChange() {
  const connectionState = $peer.connection.connectionState;
  console.log('Connection state changed to:', connectionState);
  document.body.className = connectionState || '';
  if (connectionState === 'connected') {
    setConnectionStatus('Connected');
    setFeedback('Connected. You can chat and share images.', 'success');
  } else if (connectionState === 'connecting' || connectionState === 'new') {
    setConnectionStatus('Connecting...');
  } else if (connectionState === 'disconnected' || connectionState === 'failed' || connectionState === 'closed') {
    if (socket.connected) setConnectionStatus('Waiting for peer...');
  }
  updatePeerMediaState();
}

function handleRTCIceCandidate({ candidate }) {
  socket.emit('signal', { candidate });
}

function EstablishCallFeature() {
  RegisterRTCcallbacks($peer.connection);
  addChatChannel($peer);
  addStreamingMedia($peer);
  addFeatureChannel($peer);
  syncMediaButtons();
  updatePeerMediaState();
}

// ---- Media ----
function addStreamingMedia(peer) {
  const trackList = Object.keys($self.mediaTracks);
  for (const kind of trackList) {
    const mediaTrack = $self.mediaTracks[kind];
    if (mediaTrack) {
      try { peer.connection.addTrack(mediaTrack, $self.mediaStream); } catch (e) { console.warn('addTrack failed:', e); }
    }
  }
}

function handleRTCPeerTrack({ track }) {
  if (!track) return;
  $peer.mediaTracks[track.kind] = track;
  try { $peer.mediaStream.addTrack(track); } catch (e) { /* ignore */ }
  DisplayStream($peer.mediaStream, '#peer');
  updatePeerMediaState();
}

async function RequestUserMedia(mediaConstraints) {
  try {
    $self.media = await navigator.mediaDevices.getUserMedia(mediaConstraints);
  } catch (e) {
    console.error('getUserMedia failed:', e);
    setFeedback('Camera/microphone access was not granted. You can still join and chat when connected.', 'error');
    $self.features.audio = false;
    $self.features.video = false;
    syncMediaButtons();
    return;
  }

  $self.mediaTracks.audio = $self.media.getAudioTracks()[0];
  $self.mediaTracks.video = $self.media.getVideoTracks()[0];

  $self.features.audio = false;
  $self.features.video = !!$self.mediaTracks.video;

  if ($self.mediaTracks.audio) $self.mediaTracks.audio.enabled = false;
  if ($self.mediaTracks.video) $self.mediaTracks.video.enabled = true;

  $self.mediaStream = new MediaStream();
  if ($self.mediaTracks.audio) $self.mediaStream.addTrack($self.mediaTracks.audio);
  if ($self.mediaTracks.video) $self.mediaStream.addTrack($self.mediaTracks.video);

  DisplayStream($self.mediaStream, '#self');
  syncMediaButtons();
}

function handleMediaButtons(event) {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.id === 'toggle-mic') toggleMic(target);
  if (target.id === 'toggle-cam') toggleCam(target);
}

function toggleMic(button) {
  const audio = $self.mediaTracks.audio;
  if (!audio) {
    setFeedback('No microphone track available.', 'error');
    button.setAttribute('aria-checked', 'false');
    $self.features.audio = false;
    updateSelfMediaState();
    return;
  }
  const enabledState = !audio.enabled;
  audio.enabled = enabledState;
  $self.features.audio = enabledState;
  button.setAttribute('aria-checked', String(enabledState));
  updateSelfMediaState();
  ShareFeature('audio');
}

function toggleCam(button) {
  const video = $self.mediaTracks.video;
  if (!video) {
    setFeedback('No camera track available.', 'error');
    button.setAttribute('aria-checked', 'false');
    $self.features.video = false;
    updateSelfMediaState();
    return;
  }
  const enabledState = !video.enabled;
  video.enabled = enabledState;
  $self.features.video = enabledState;
  button.setAttribute('aria-checked', String(enabledState));

  if (enabledState) {
    if (!$self.mediaStream.getTracks().includes(video)) $self.mediaStream.addTrack(video);
  } else {
    try { $self.mediaStream.removeTrack(video); } catch (e) { /* ignore */ }
  }
  DisplayStream($self.mediaStream, '#self');
  updateSelfMediaState();
  ShareFeature('video');
}

const footer = byId('footer');
if (footer) footer.addEventListener('click', handleMediaButtons);

// ---- Reset ----
function ResetPeer(peer) {
  void peer;
  DisplayStream(null, '#peer');
  try {
    if ($peer.connection && typeof $peer.connection.close === 'function') $peer.connection.close();
  } catch (e) {
    console.warn('Error closing existing peer connection:', e);
  }

  $peer.connection = new RTCPeerConnection($self.rtcConfig);
  $peer.mediaStream = new MediaStream();
  $peer.mediaTracks = {};
  $peer.features = {};
  $peer.featuresChannel = null;

  ResetScreenToDefault();
}

// ---- Chat ----
function appendChatMessage(message, sender, logSelector) {
  const log = q(logSelector);
  if (!log) return;
  const empty = log.querySelector(".chat-empty"); if (empty) empty.hidden = true;
  const li = document.createElement('li');
  li.className = sender;
  li.textContent = message.text || '';
  li.dataset.timestamp = String(message.timeStamp || message.timestamp || Date.now());
  log.appendChild(li);
  scrollToEnd(log);
}

function handleMessageForm(event) {
  event.preventDefault();
  const input = byId('chat-msg');
  if (!input) return;
  const text = String(input.value || '');
  if (text.trim() === '') return;
  const message = { text, timeStamp: Date.now() };
  appendChatMessage(message, 'self', '#chat-log');
  appendOrQueueMessage(message, $peer);
  input.value = '';
  input.focus();
}

const chatForm = byId('chat-form');
if (chatForm) chatForm.addEventListener('submit', handleMessageForm);

function addChatChannel(peer) {
  peer.connection.chatChannel = peer.connection.createDataChannel('chat', { negotiated: true, id: 100 });
  peer.connection.chatChannel.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data);
      if (!message.id) {
        const response = { id: message.timeStamp, timeStamp: Date.now() };
        appendOrQueueMessage(response, peer);
        appendChatMessage(message, 'peer', '#chat-log');
      } else {
        handleResponse(message);
      }
    } catch (e) {
      console.warn('Invalid chat message', e);
    }
  };
  peer.connection.chatChannel.onopen = function () {
    while ($self.messageQueue.length > 0 && peer.connection.chatChannel.readyState === 'open') {
      const message = $self.messageQueue.shift();
      appendOrQueueMessage(message, peer, false);
    }
  };
}

function queueMessage(message, push = true) {
  if (push) { $self.messageQueue.push(message); return; }
  return $self.messageQueue.shift();
}

function appendOrQueueMessage(message, peer, push = true) {
  const chatChannel = peer.connection.chatChannel;
  if (!chatChannel || chatChannel.readyState !== 'open') {
    queueMessage(message, push);
    return;
  }
  if (message.image || message.file) {
    sendFile(peer, message);
    return;
  }
  try {
    chatChannel.send(JSON.stringify(message));
  } catch (e) {
    console.error('Error sending message:', e);
    queueMessage(message, true);
  }
}

function handleResponse(response) {
  const sentItem = q('#chat-log *[data-timestamp="' + response.id + '"]');
  if (!sentItem) return;
  const classes = ['received'];
  if (response.timeStamp - response.id > 1000) classes.push('delayed');
  sentItem.classList.add(...classes);
}

// ---- Features ----
function addFeatureChannel(peer) {
  peer.featuresChannel = peer.connection.createDataChannel('features', { negotiated: true, id: 110 });

  peer.featuresChannel.onmessage = function (event) {
    try {
      const features = JSON.parse(event.data);
      for (const f of Object.keys(features || {})) {
        peer.features[f] = features[f];
        if (typeof FeatureFunctions[f] === 'function') FeatureFunctions[f]();
      }
    } catch (e) {
      console.warn('Invalid features message', e);
    }
  };

  peer.featuresChannel.onopen = function () {
    peer.features.binaryDataType = peer.featuresChannel.binaryType;
    try {
      peer.featuresChannel.send(JSON.stringify($self.features));
    } catch (e) {
      console.warn('Could not send initial features:', e);
    }
  };
}

// ---- Images / files ----
function appendMessage(sender, logSelector, message, image = null) {
  const log = q(logSelector);
  if (!log) return;
  const empty = log.querySelector(".chat-empty"); if (empty) empty.hidden = true;
  const li = document.createElement('li');
  li.className = sender;
  li.textContent = message.text || (message.name ? `Image: ${message.name}` : '');
  li.dataset.timestamp = String(message.timeStamp || message.timestamp || Date.now());
  if (image) {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(image);
    img.alt = message.name ? `Shared image: ${message.name}` : 'Shared image';
    img.onload = function () { URL.revokeObjectURL(this.src); };
    li.classList.add('img');
    li.appendChild(img);
  }
  log.appendChild(li);
  scrollToEnd(log);
}

function handleImageButton() {
  let input = q('#chat-form input.temp');
  if (!input) {
    input = document.createElement('input');
    input.className = 'temp';
    input.type = 'file';
    input.accept = '.gif,.jpg,.jpeg,.png,image/*';
    input.setAttribute('aria-hidden', 'true');
    input.tabIndex = -1;
    byId('chat-form')?.appendChild(input);
    input.addEventListener('change', handleImageInput);
  }
  input.click();
}

function handleImageInput(event) {
  event.preventDefault();
  const image = event.target.files && event.target.files[0];
  if (!image) return;
  const metadata = {
    kind: 'image',
    name: image.name,
    size: image.size,
    timestamp: Date.now(),
    type: image.type || 'application/octet-stream',
    text: `Image: ${image.name}`
  };
  appendMessage('self', '#chat-log', metadata, image);
  appendOrQueueMessage({ metadata, file: image }, $peer);
  event.target.value = '';
}

function receiveFiles(fileChannel) {
  const chunks = [];
  let metadata = null;
  let bytesReceived = 0;

  fileChannel.onmessage = function ({ data }) {
    if (typeof data === 'string' && data.startsWith('{')) {
      try { metadata = JSON.parse(data); } catch (e) { metadata = null; }
      return;
    }
    if (!metadata) return;
    bytesReceived += data.size ? data.size : data.byteLength;
    chunks.push(data);
    if (bytesReceived === metadata.size) {
      const image = new Blob(chunks, { type: metadata.type });
      const response = { id: metadata.timestamp, timestamp: Date.now() };
      metadata.text = `Image: ${metadata.name || 'image'}`;
      appendMessage('peer', '#chat-log', metadata, image);
      try { fileChannel.send(JSON.stringify(response)); } catch (e) { queueMessage(response, true); }
    }
  };
}

function sendFile(peer, payload) {
  const { metadata, file } = payload || {};
  if (!metadata || !file) return;
  const fileChannel = peer.connection.createDataChannel(`${metadata.kind}-${metadata.name}`);
  const chunkSize = 16 * 1024;

  fileChannel.onopen = async function () {
    if (!peer.features || ($self.features.binaryType !== peer.features.binaryType)) {
      fileChannel.binaryType = 'arraybuffer';
    }
    const data = fileChannel.binaryType === 'blob' ? file : await file.arrayBuffer();
    fileChannel.send(JSON.stringify(metadata));
    for (let i = 0; i < metadata.size; i += chunkSize) {
      fileChannel.send(data.slice(i, i + chunkSize));
    }
  };

  fileChannel.onmessage = function (event) {
    try { handleResponse(JSON.parse(event.data)); } catch (e) { /* ignore */ }
    try { fileChannel.close(); } catch (e) { /* ignore */ }
  };
}

const imageBtn = byId('chat-img-btn');
if (imageBtn) imageBtn.addEventListener('click', handleImageButton);

// ---- Self video filter ----
function cycleSelfVideoFilter() { if ($peer.connection.connectionState !== 'connected') return; const filter = `filter-${$self.filters.cycleFilter()}`; const fdc = $peer.connection.createDataChannel(filter); const selfVideoEl = byId('self'); if (selfVideoEl) selfVideoEl.className = filter; fdc.onclose = function () { console.log(`Filter data channel closed ${filter}`); }; }
const selfVideo = byId('self');
if (selfVideo) selfVideo.addEventListener('click', cycleSelfVideoFilter);
const filterButton = byId('filter-button');
if (filterButton) filterButton.addEventListener('click', cycleSelfVideoFilter);

// ---- External room reporting ----
function getApiBaseUrl() {
  const configured = (window.APP_CONFIG && window.APP_CONFIG.apiBaseUrl)
    || document.documentElement.getAttribute('data-api-base-url')
    || '';
  return String(configured).trim().replace(/\/$/, '');
}

function sendRoomToDotNet() {
  if (!window.location.hash || window.location.hash === '#') return;

  const apiBaseUrl = getApiBaseUrl();
  const saveRoomUrl = apiBaseUrl
    ? `${apiBaseUrl}/api/VideoCallConnectionLayer/save-room`
    : '/api/VideoCallConnectionLayer/save-room';
  const currentRoomUrl = window.location.href;

  fetch(saveRoomUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomUrl: currentRoomUrl })
  })
    .then(async (response) => {
      let data = null;
      try { data = await response.json(); } catch (e) { data = null; }
      if (response.ok) {
        const msg = data && data.message ? data.message : 'Room link saved.';
        console.log('Room save success:', msg);
        setFeedback(msg, 'success');
      } else {
        console.error('Room save error:', data || response.status);
        setFeedback('Room was created, but saving the room link failed.', 'error');
      }
    })
    .catch((err) => {
      console.error('Room save network error:', err);
      setFeedback('Room was created, but saving the room link failed due to a network error.', 'error');
    });
}

// ---- Init ----
syncMediaButtons();
updatePeerMediaState();
setConnectionStatus('Disconnected');
RequestUserMedia($self.mediaConstraints);



