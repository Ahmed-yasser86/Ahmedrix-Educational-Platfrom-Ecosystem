(function () {
    var root = document.getElementById('live-watch-root');
    if (!root || typeof flvjs === 'undefined' || !flvjs.isSupported()) return;

    var videoElement = document.getElementById('videoElement');
    var overlay = document.getElementById('videoOverlay');
    var streamKey = root.dataset.streamKey || '';
    var flvUrl = root.dataset.flvUrl || ('http://localhost:20000/live/' + encodeURIComponent(streamKey) + '.flv');

    var flvPlayer = flvjs.createPlayer({ type: 'flv', url: flvUrl });
    flvPlayer.attachMediaElement(videoElement);

    try {
        flvPlayer.load();
        flvPlayer.play();
    } catch (e) {
        if (overlay) {
            overlay.style.display = 'block';
            var overlayText = document.getElementById('overlayText');
            if (overlayText) overlayText.innerText = 'An error occurred while loading the stream.';
        }
    }

    flvPlayer.on(flvjs.Events.ERROR, function (errType, errDetail) {
        console.error('FLV Error:', errType, errDetail);
        if (overlay) overlay.style.display = 'block';
        var overlayTextEl = document.getElementById('overlayText');
        if (overlayTextEl) overlayTextEl.innerText = 'Stream is currently unavailable or disconnected.';
        var badge = document.getElementById('statusBadge');
        if (badge) {
            badge.className = 'badge bg-secondary';
            badge.innerText = 'OFFLINE';
        }
    });
})();
