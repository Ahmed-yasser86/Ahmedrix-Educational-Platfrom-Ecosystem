const STREAM_KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function isValidStreamKey(streamKey) {
  return typeof streamKey === 'string' && STREAM_KEY_PATTERN.test(streamKey);
}

function safeStreamLabel(streamKey) {
  if (!isValidStreamKey(streamKey)) return 'invalid';
  if (streamKey.length <= 4) return '****';
  return `${'*'.repeat(Math.max(0, streamKey.length - 4))}${streamKey.slice(-4)}`;
}

module.exports = { STREAM_KEY_PATTERN, isValidStreamKey, safeStreamLabel };
