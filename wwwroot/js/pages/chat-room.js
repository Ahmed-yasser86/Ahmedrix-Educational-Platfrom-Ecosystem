(function () {
    var root = document.getElementById('chat-room');
    if (!root) return;

    var roomId = root.dataset.roomId || '';
    var currentUserId = String(root.dataset.userId || '');
    var currentUserName = root.dataset.userName || '';
    var wsUrl = root.dataset.wsUrl || 'ws://localhost:54321';

    var socket = null;
    var reconnectAttempts = 0;
    var reconnectTimer = null;
    var manuallyClosed = false;
    var maxReconnectDelayMs = 30000;
    var hasConnectedOnce = false;
    var seenKeys = {};

    function setStatus(html) {
        $('#status').html(html);
    }

    function formatTimestamp(timestamp) {
        var date = timestamp ? new Date(timestamp) : new Date();
        if (isNaN(date.getTime())) {
            date = new Date();
        }
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }

    function messageKey(data) {
        var sender = String(data.senderId || '');
        var ts = String(data.timestamp || '');
        var content = String(data.content || '');
        return sender + '|' + ts + '|' + content;
    }

    async function loadHistory(options) {
        var reconcile = options && options.reconcile;
        try {
            var response = await fetch('/Chat/history/' + encodeURIComponent(roomId));
            if (!response.ok) return;
            var text = await response.text();
            if (!text || text.trim() === '') return;
            var messages = JSON.parse(text);
            messages.forEach(function (msg) {
                renderMessage(msg, String(msg.senderId) === currentUserId, { dedupe: true });
            });
            if (reconcile) {
                console.log('Chat history reconciled');
            }
        } catch (err) {
            console.log('No previous history to load.');
        }
    }

    function renderSystemMessage(text) {
        var wrapper = $('<div>').addClass('d-flex justify-content-center mb-2');
        $('<small>')
            .addClass('text-muted px-2 py-1 bg-white border rounded-pill')
            .css({ fontSize: '0.75rem' })
            .text(text)
            .appendTo(wrapper);
        $('#chat-box').append(wrapper);
        $('#chat-box').scrollTop($('#chat-box')[0].scrollHeight);
    }

    function renderMessage(data, isMe, options) {
        var dedupe = !options || options.dedupe !== false;
        var key = messageKey(data);
        if (dedupe && seenKeys[key]) return;
        if (dedupe) seenKeys[key] = true;

        var time = formatTimestamp(data.timestamp);
        var alignment = isMe ? 'align-items-end' : 'align-items-start';
        var bgColor = isMe ? '#667eea' : '#ffffff';
        var textColor = isMe ? 'white' : '#333';
        var borderRadius = isMe ? '18px 18px 2px 18px' : '18px 18px 18px 2px';

        var wrapper = $('<div>').addClass('d-flex flex-column mb-2').addClass(alignment);
        var bubble = $('<div>').addClass('p-3 shadow-sm').css({
            maxWidth: '75%',
            borderRadius: borderRadius,
            background: bgColor,
            color: textColor
        });

        if (!isMe) {
            $('<small>')
                .addClass('d-block fw-bold mb-1')
                .css({ fontSize: '0.75rem', color: '#764ba2' })
                .text(data.senderName || 'Student')
                .appendTo(bubble);
        }

        $('<p>').addClass('mb-0').css({ fontSize: '0.95rem' }).text(data.content || '').appendTo(bubble);
        $('<small>')
            .addClass('d-block mt-1 ' + (isMe ? 'text-white-50' : 'text-muted'))
            .css({ fontSize: '0.65rem', textAlign: 'right' })
            .text(time)
            .appendTo(bubble);

        wrapper.append(bubble);
        $('#chat-box').append(wrapper);
        $('#chat-box').scrollTop($('#chat-box')[0].scrollHeight);
    }

    function scheduleReconnect() {
        if (manuallyClosed || reconnectTimer) return;
        var delay = Math.min(1000 * Math.pow(2, reconnectAttempts), maxReconnectDelayMs);
        reconnectAttempts += 1;
        setStatus('<span class="text-warning">? Reconnecting...</span>');
        reconnectTimer = setTimeout(function () {
            reconnectTimer = null;
            connect();
        }, delay);
    }

    function connect() {
        if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
            return;
        }

        setStatus('<span class="text-muted">Connecting to server...</span>');
        socket = new WebSocket(wsUrl);

        socket.onopen = function () {
            var wasReconnect = hasConnectedOnce;
            reconnectAttempts = 0;
            setStatus('<span class="text-success">? Live</span>');
            socket.send(JSON.stringify({ type: 'join', roomId: roomId }));
            hasConnectedOnce = true;
            if (wasReconnect) {
                loadHistory({ reconcile: true });
            }
        };

        socket.onmessage = function (event) {
            try {
                var data = JSON.parse(event.data);
                if (data.type === 'error') {
                    var errorMessage = data.message || data.content || 'Chat error';
                    setStatus('<span class="text-danger">? ' + $('<div>').text(errorMessage).html() + '</span>');
                    renderSystemMessage(errorMessage);
                    return;
                }
                if (data.content) {
                    renderMessage(data, String(data.senderId) === currentUserId, { dedupe: true });
                }
            } catch (e) {
                console.log('System message:', event.data);
            }
        };

        socket.onerror = function () {
            setStatus('<span class="text-danger">? Connection error</span>');
        };

        socket.onclose = function () {
            if (manuallyClosed) {
                setStatus('<span class="text-muted">Disconnected</span>');
                return;
            }
            setStatus('<span class="text-warning">? Disconnected</span>');
            scheduleReconnect();
        };
    }

    function send() {
        var text = $('#msg-input').val();
        if (!text || text.trim() === '') return;
        if (!socket || socket.readyState !== WebSocket.OPEN) {
            setStatus('<span class="text-warning">? Not connected. Please wait...</span>');
            return;
        }

        socket.send(JSON.stringify({
            type: 'chat',
            senderId: currentUserId,
            senderName: currentUserName,
            roomId: roomId,
            content: text
        }));
        $('#msg-input').val('');
    }

    $('#send-btn').on('click', send);
    $('#msg-input').on('keypress', function (e) { if (e.which === 13) send(); });

    window.addEventListener('beforeunload', function () {
        manuallyClosed = true;
        if (reconnectTimer) {
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
        }
        if (socket) {
            socket.close();
        }
    });

    loadHistory();
    connect();
})();
