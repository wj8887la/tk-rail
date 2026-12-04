#!/bin/sh
set -e
cd /tmp
wget -q https://github.com/XTLS/Xray-core/releases/latest/download/Xray-linux-64.zip -O x.zip
unzip -o x.zip xray
chmod +x xray
cat > /tmp/config.json <<JSON
{
  "log": { "loglevel": "warning" },
  "inbounds": [
    {
      "listen": "0.0.0.0",
      "port": 8080,
      "protocol": "vless",
      "settings": { "clients": [ { "id": "$UUID", "level": 0 } ], "decryption": "none" },
      "streamSettings": { "network": "ws", "security": "none", "wsSettings": { "path": "/tk-rail" } }
    }
  ],
  "outbounds": [ { "protocol": "freedom", "tag": "direct" } ]
}
JSON
echo "NODE_UUID=$UUID"
exec /tmp/xray run -config /tmp/config.json
