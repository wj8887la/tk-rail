const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PORT = parseInt(process.env.PORT || '8080', 10);
const XRAY_PORT = 18080;
const UUID = process.env.UUID || crypto.randomUUID();
console.log('NODE_UUID=' + UUID);

const BIN_DIR = path.join(__dirname, 'bin');
const BIN = path.join(BIN_DIR, 'xray');
const ZIP_URL = 'https://github.com/XTLS/Xray-core/releases/latest/download/Xray-linux-64.zip';

function download(url, dest, cb) {
  https.get(url, { headers: { 'User-Agent': 'node' } }, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      return download(res.headers.location, dest, cb);
    }
    if (res.statusCode !== 200) { res.resume(); return cb(new Error('download HTTP ' + res.statusCode)); }
    const out = fs.createWriteStream(dest);
    res.pipe(out);
    out.on('finish', () => out.close(cb));
    out.on('error', cb);
  }).on('error', cb);
}

function ensureXray(cb) {
  if (fs.existsSync(BIN)) return cb();
  fs.mkdirSync(BIN_DIR, { recursive: true });
  const zipPath = path.join(__dirname, 'xray.zip');
  console.log('downloading xray...');
  download(ZIP_URL, zipPath, (err) => {
    if (err) return cb(err);
    try {
      const AdmZip = require('adm-zip');
      const zip = new AdmZip(zipPath);
      const entry = zip.getEntry('xray');
      if (!entry) return cb(new Error('xray entry not found in zip'));
      fs.writeFileSync(BIN, entry.getData());
      fs.chmodSync(BIN, 0o755);
      fs.unlinkSync(zipPath);
      console.log('xray ready');
      cb();
    } catch (e) { cb(e); }
  });
}

function start() {
  const config = {
    log: { loglevel: 'warning' },
    inbounds: [{
      listen: '127.0.0.1', port: XRAY_PORT, protocol: 'vless',
      settings: { clients: [{ id: UUID, level: 0 }], decryption: 'none' },
      streamSettings: { network: 'ws', security: 'none', wsSettings: { path: '/tk-rail' } }
    }],
    outbounds: [{ protocol: 'freedom', tag: 'direct' }]
  };
  const cfgPath = path.join(__dirname, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify(config));
  const xr = spawn(BIN, ['run', '-config', cfgPath], { stdio: 'inherit' });
  xr.on('exit', (c) => { console.log('xray exited with', c); process.exit(1); });

  function proxyHttp(req, res) {
    const r = http.request({ host: '127.0.0.1', port: XRAY_PORT, path: req.url, method: req.method, headers: req.headers }, (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    });
    r.on('error', () => { try { res.writeHead(502); res.end('bad gateway'); } catch (e) {} });
    req.pipe(r);
  }
  const server = http.createServer((req, res) => {
    if (req.url === '/tk-rail') { proxyHttp(req, res); return; }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  });
  server.on('upgrade', (req, socket, head) => {
    const up = net.connect(XRAY_PORT, '127.0.0.1', () => {
      const lines = [req.method + ' ' + req.url + ' HTTP/' + req.httpVersion];
      for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) lines.push(req.rawHeaders[i] + ': ' + req.rawHeaders[i + 1]);
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head && head.length) up.write(head);
      up.pipe(socket);
      socket.pipe(up);
    });
    up.on('error', () => { try { socket.destroy(); } catch (e) {} });
    socket.on('error', () => { try { up.destroy(); } catch (e) {} });
  });
  server.listen(PORT, '0.0.0.0', () => console.log('front listening on', PORT));
}

ensureXray((err) => {
  if (err) { console.error('failed to prepare xray', err); process.exit(1); }
  start();
});
