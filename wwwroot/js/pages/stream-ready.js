(function () {
    var root = document.getElementById('stream-ready-root');
    if (!root || typeof io === 'undefined') return;

    var streamKey = root.dataset.streamKey || '';
    var bridgeUrl = root.dataset.bridgeUrl || 'http://localhost:3001';
    var bridgeToken = root.dataset.bridgeToken || (window.APP_CONFIG && window.APP_CONFIG.bridgeStreamSecret) || window.__BRIDGE_STREAM_TOKEN__ || '';
    var socket = io(bridgeUrl);
    var preview = document.getElementById('preview');
    var status = document.getElementById('status');
    var statusOverlay = document.getElementById('statusOverlay');
    var openCamBtn = document.getElementById('open-cam');
    var startBtn = document.getElementById('start-btn');
    var stream;

    if (openCamBtn) {
        openCamBtn.onclick = async function () {
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { width: 1280, height: 720 },
                    audio: true
                });
                preview.srcObject = stream;
                if (statusOverlay) statusOverlay.style.background = 'transparent';
                if (status) status.innerHTML = '<span class="badge bg-success">Camera ready</span>';
                openCamBtn.style.display = 'none';
                if (startBtn) startBtn.style.display = 'inline-block';
            } catch (err) {
                if (status) status.innerText = 'Error: Could not access camera.';
            }
        };
    }

    if (startBtn) {
        startBtn.onclick = function () {
            socket.emit('start-stream', { streamKey: streamKey, token: bridgeToken });

            var options = { mimeType: 'video/webm;codecs=vp8,opus' };
            if (!MediaRecorder.isTypeSupported(options.mimeType)) {
                options = { mimeType: 'video/webm' };
            }

            var mediaRecorder = new MediaRecorder(stream, options);
            mediaRecorder.ondataavailable = function (event) {
                if (event.data.size > 0) {
                    socket.emit('video-chunk', event.data);
                }
            };

            mediaRecorder.start(100);
            if (status) status.innerHTML = '🔴 <span class="text-danger fw-bold">You are now live</span>';
            startBtn.style.display = 'none';
        };
    }

    socket.on('connect', function () {
        if (status && status.innerText.indexOf('offline') >= 0) status.innerHTML = '<span class="badge bg-success">Bridge connected</span>';
    });

    socket.on('connect_error', function () {
        if (status) status.innerHTML = '<span class="text-danger">Bridge server is offline!</span>';
    });

    socket.on('stream-error', function (err) {
        var msg = (err && err.message) ? err.message : 'Streaming error';
        if (status) status.innerHTML = '<span class="text-danger">' + msg + '</span>';
        if (startBtn) startBtn.style.display = 'inline-block';
    });
})();

