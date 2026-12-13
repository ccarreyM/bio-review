#!/bin/bash
# bio-review 一键部署：Node 服务 + systemd + nginx 反代
# 用法：
#   AR_KEY=sk-xxx bash install.sh
#   全站统一换模型：在 /etc/systemd/system/bio-review.service 里加 Environment=AR_MODEL=模型ID
#   换接口：加 Environment=AR_URL=https://.../v1（以 /responses 结尾走 Responses API，否则走 Chat Completions）
#   图片启用视觉输入：加 Environment=AR_USE_VISION=1（仍使用同一个 AR_MODEL）
#   AI 后台任务：默认每 1 小时检查缺失解析并为一个章节补足 20 题，可用 NOTE_PREGEN_INTERVAL_MS / NOTE_PREGEN_COUNT 调整
#   换密钥：echo -n '新key' > $APP/data/ar.key 后重启服务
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

echo "== 1.1 OCR 依赖（图片 / PDF 转文字）"
if ! command -v tesseract >/dev/null 2>&1; then
  echo "   未安装，正在装 tesseract-ocr + 中文语言包 + poppler"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq tesseract-ocr tesseract-ocr-chi-sim poppler-utils || true
fi
if command -v tesseract >/dev/null 2>&1; then
  echo "   tesseract: $(tesseract --version 2>&1 | head -1)"
  tesseract --list-langs 2>/dev/null | grep -q chi_sim && echo "   中文语言包: 已安装" || echo "   !! 缺 chi_sim 语言包"
else
  echo "   !! tesseract 安装失败，拍照识别将不可用（手动录入仍可用）"
fi
command -v pdftoppm >/dev/null 2>&1 && echo "   poppler: 已安装" || echo "   !! 缺 poppler-utils，扫描版 PDF 无法处理"

echo "== 1.2 无头浏览器（用于直接生成 PDF）"
if ! command -v chromium >/dev/null 2>&1 && ! command -v chromium-browser >/dev/null 2>&1 && ! command -v google-chrome >/dev/null 2>&1; then
  echo "   未安装，尝试安装 chromium + 中文字体（失败不影响主功能）"
  apt-get update -qq || true
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq chromium || \
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq chromium-browser || true
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq fonts-noto-cjk || true
else
  echo "   已有：$(command -v chromium || command -v chromium-browser || command -v google-chrome)"
fi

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

echo "== 2.1 完整性检查"
MISS=0
for f in index.html login.html me.html server.js assets/app.js assets/style.css \
         assets/data/papers.js assets/data/errors.js assets/data/modules.js assets/data/questions-4.js; do
  if [ ! -f "$APP/$f" ]; then echo "   缺少 $f"; MISS=1; fi
done
if [ "$MISS" = "1" ]; then echo "   !! 部署包不完整，已停止"; exit 3; fi
echo "   关键文件齐全"
chown -R root:root "$APP"
echo "   $(ls "$APP" | tr '\n' ' ')"

echo "== 2.2 给静态资源打版本号（避开 CDN/浏览器旧缓存）"
V=$(date +%Y%m%d%H%M)
for f in "$APP"/*.html; do
  sed -i -E "s#(assets/[A-Za-z0-9_./-]+\.(js|css))(\?v=[0-9]+)?#\1?v=$V#g" "$f"
done
echo "   版本号 $V，示例：$(grep -o 'assets/app.js?v=[0-9]*' "$APP/index.html" | head -1)"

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
# 保留已有端口，避免重复部署时被重置回 3000
OLD_PORT=$(grep -o 'Environment=PORT=[0-9]*' /etc/systemd/system/bio-review.service 2>/dev/null | head -1 | cut -d= -f3)
APP_PORT="${OLD_PORT:-3000}"
echo "   端口 $APP_PORT"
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
Environment=PORT=$APP_PORT
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable bio-review >/dev/null 2>&1 || true
systemctl restart bio-review
sleep 2
echo "   active: $(systemctl is-active bio-review)"

echo "== 5. nginx 反向代理"
CONF=$(grep -rl "$DOMAIN_P" /etc/nginx /usr/local/openresty/nginx/conf 2>/dev/null | head -1 || true)
if [ -z "$CONF" ]; then
  DIR=$(for d in /etc/nginx/conf.d /etc/nginx/sites-enabled /usr/local/openresty/nginx/conf/conf.d; do
          if [ -d "$d" ]; then echo "$d"; break; fi
        done)
  if [ -z "$DIR" ]; then
    echo "   宿主机没有 nginx 配置目录（可能由 1Panel/宝塔等面板托管）"
    echo "   跳过反代配置。请确认面板里该域名的反代指向 http://127.0.0.1:3000"
    echo "   服务已启动，反代配好后即可访问。"
    echo "== 完成（反代需手动确认）"
    exit 0
  fi
  CONF="$DIR/bio-review.conf"
fi
echo "   写入 $CONF"
cat > "$CONF" <<NGINX
server {
    listen 80;
    server_name $DOMAIN_P $DOMAIN_U;

    client_max_body_size 16m;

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

echo "== 6. 自检"
curl -s -o /dev/null -w "   首页（未验证，应 302）  %{http_code}\n" -H "Host: $DOMAIN_P" http://127.0.0.1/
curl -s -o /dev/null -w "   /gate 密码页           %{http_code}\n" -H "Host: $DOMAIN_P" http://127.0.0.1/gate
curl -s -o /dev/null -w "   /api/me（未验证，应 401）%{http_code}\n" -H "Host: $DOMAIN_P" http://127.0.0.1/api/me
echo "== 完成"
echo "   打开 https://$DOMAIN_U/  访问密码：shayin"
echo "   想改密码：编辑 /etc/systemd/system/bio-review.service 加 Environment=GATE_PASS=新密码，再 systemctl daemon-reload && systemctl restart bio-review"
