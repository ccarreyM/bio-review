#!/bin/bash
# bio-review 一键部署：Node 服务 + systemd + nginx 反代
# 用法：
#   AR_KEY=sk-xxx bash install.sh
# 或者把密钥放到 /tmp/ar.key 再执行 bash install.sh
set -e

APP=/opt/bio-review
DOMAIN_P="xn--l9qya532gj1dpx4a.xn--0iv.gay"
DOMAIN_U="开挂的凤凰.是.gay"
SRC="$(cd "$(dirname "$0")" && pwd)"

echo "== 1. 检查 Node"
if ! command -v node >/dev/null 2>&1; then
  echo "   未安装，尝试 apt 安装 nodejs"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs
fi
NODE=$(command -v node)
echo "   node: $NODE ($($NODE -v))"

echo "== 2. 部署文件到 $APP"
mkdir -p "$APP"
if [ -f "$SRC/server.js" ]; then
  cp -a "$SRC"/. "$APP"/
elif [ -f /tmp/app.tar.gz ]; then
  tar -xzf /tmp/app.tar.gz -C "$APP"
else
  echo "   找不到源文件"; exit 1
fi
mkdir -p "$APP/data"
chown -R root:root "$APP"
echo "   $(ls "$APP" | tr '\n' ' ')"

echo "== 3. 模型密钥"
KEY="${AR_KEY:-}"
if [ -z "$KEY" ] && [ -f /tmp/ar.key ]; then KEY=$(tr -d '\r\n' < /tmp/ar.key); fi
if [ -z "$KEY" ] && [ -f "$APP/data/ar.key" ]; then KEY=$(tr -d '\r\n' < "$APP/data/ar.key"); fi
if [ -n "$KEY" ]; then
  printf '%s' "$KEY" > "$APP/data/ar.key"
  chmod 600 "$APP/data/ar.key"
  echo "   已写入 $APP/data/ar.key"
else
  echo "   !! 未提供 AR_KEY，AI 生成功能将不可用"
fi

echo "== 4. systemd 服务"
cat > /etc/systemd/system/bio-review.service <<UNIT
[Unit]
Description=bio-review (生物竞赛错题复盘站)
After=network.target

[Service]
Type=simple
WorkingDirectory=$APP
ExecStart=$NODE $APP/server.js
Restart=always
RestartSec=3
Environment=PORT=3000
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable bio-review >/dev/null 2>&1 || true
systemctl restart bio-review
sleep 2
echo "   active: $(systemctl is-active bio-review)"

echo "== 5. 访问密码（进入网站先输密码）"
GATE_USER="${GATE_USER:-bio}"
GATE_PASS="${GATE_PASS:-shayin}"
if command -v openssl >/dev/null 2>&1; then
  HASH=$(openssl passwd -apr1 "$GATE_PASS")
else
  HASH='$apr1$fkdIn9ca$.RbOLMNkw7ttxMUwKWYRf0'
fi
printf '%s:%s\n' "$GATE_USER" "$HASH" > /etc/nginx/.htpasswd-bio
chmod 640 /etc/nginx/.htpasswd-bio
chown root:root /etc/nginx/.htpasswd-bio 2>/dev/null || true
echo "   用户名 $GATE_USER ／ 密码 $GATE_PASS"

echo "== 6. nginx 反向代理"
CONF=$(grep -rl "$DOMAIN_P" /etc/nginx /usr/local/openresty/nginx/conf 2>/dev/null | head -1 || true)
if [ -z "$CONF" ]; then
  DIR=$(for d in /etc/nginx/conf.d /etc/nginx/sites-enabled /usr/local/openresty/nginx/conf/conf.d; do
          if [ -d "$d" ]; then echo "$d"; break; fi
        done)
  [ -z "$DIR" ] && { echo "   找不到 nginx 配置目录，停止"; exit 1; }
  CONF="$DIR/bio-review.conf"
fi
echo "   写入 $CONF"
cat > "$CONF" <<NGINX
server {
    listen 80;
    server_name $DOMAIN_P $DOMAIN_U;

    client_max_body_size 16m;

    auth_basic "Biology Review";
    auth_basic_user_file /etc/nginx/.htpasswd-bio;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header Authorization \$http_authorization;
        proxy_read_timeout 240s;
        proxy_send_timeout 240s;
    }
}
NGINX

if nginx -t 2>&1 | grep -q successful; then
  nginx -s reload
  echo "   nginx reloaded"
else
  echo "   !! nginx 配置检查失败"
  nginx -t
  exit 2
fi

echo "== 7. 自检"
curl -s -o /dev/null -w "   未带密码 %{http_code}（应为 401）\n" -H "Host: $DOMAIN_P" http://127.0.0.1/
curl -s -o /dev/null -w "   带密码   %{http_code}（应为 200）\n" -u "$GATE_USER:$GATE_PASS" -H "Host: $DOMAIN_P" http://127.0.0.1/
curl -s -o /dev/null -w "   /api/me  %{http_code}（应为 401，未登录）\n" -u "$GATE_USER:$GATE_PASS" -H "Host: $DOMAIN_P" http://127.0.0.1/api/me
echo "== 完成，打开 https://$DOMAIN_U/ （用户名 $GATE_USER，密码 $GATE_PASS）"
