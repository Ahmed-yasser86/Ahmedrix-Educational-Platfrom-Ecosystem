const config = require('./config.json');

function applyEnvOverrides(cfg) {
  cfg.auth = cfg.auth || {};

  if (process.env.NMS_AUTH_SECRET) {
    cfg.auth.secret = process.env.NMS_AUTH_SECRET;
  }

  if (process.env.NMS_ADMIN_PASSWORD) {
    cfg.auth.jwt = cfg.auth.jwt && typeof cfg.auth.jwt === 'object' ? cfg.auth.jwt : {};
    const users = Array.isArray(cfg.auth.jwt.users) ? cfg.auth.jwt.users : [];
    const username = process.env.NMS_ADMIN_USERNAME || (users[0] && users[0].username) || 'admin';
    cfg.auth.jwt.users = [{ username, password: process.env.NMS_ADMIN_PASSWORD }];
  }

  if (process.env.NMS_HTTP_ALLOW_ORIGIN) {
    cfg.http = cfg.http && typeof cfg.http === 'object' ? cfg.http : {};
    cfg.http.allow_origin = process.env.NMS_HTTP_ALLOW_ORIGIN;
  }

  if (process.env.NMS_FFMPEG_PATH) {
    cfg.trans = cfg.trans && typeof cfg.trans === 'object' ? cfg.trans : {};
    cfg.trans.ffmpeg = process.env.NMS_FFMPEG_PATH;
  }
}

if (require.main === module) {
  const NodeMediaServer = require('node-media-server');
  applyEnvOverrides(config);
  const nms = new NodeMediaServer(config);
  nms.run();

  const httpPort = config.http && config.http.port ? config.http.port : 'unknown';
  const rtmpPort = config.rtmp && config.rtmp.port ? config.rtmp.port : 'unknown';
  console.log(`Node-Media-Server started (rtmp:${rtmpPort}, http:${httpPort})`);
}

module.exports = { applyEnvOverrides, config };
