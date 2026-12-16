#!/usr/bin/env bash
set -euo pipefail

# ローカルPC上のプロジェクト配置ルート（必要に応じて変更）
<<<<<<< HEAD
BASE_DIR="C:\Users\user\2026_4S_10team\tosu_booklet_app"
=======
BASE_DIR="/home/ubuntu/tosu_booklet_app/2026_4S_10team/tosu_booklet_app"
>>>>>>> 3e7a8a02e903924c4669e68761f7719afb0b8033
BACKEND_DIR="$BASE_DIR/backend"
FRONTEND_DIR="$BASE_DIR/frontend"
LOG_DIR="$BASE_DIR/logs"

# ローカル実行用のホスト・ポート設定（必要に応じて変更）
BACKEND_HOST="127.0.0.1"
BACKEND_PORT="5000"
FRONTEND_HOST="localhost"
FRONTEND_PORT="3000"

mkdir -p "$LOG_DIR"

# 1. バックエンドをバックグラウンドで起動
(
  cd "$BACKEND_DIR"
  # 実際のバックエンド起動コマンドに書き換える
  # 例（Python / Flask・FastAPIなど）: python app.py
  # 例（Node.js）: npm start
  python3 app.py
) > "$LOG_DIR/backend.log" 2>&1 &
BACKEND_PID=$!

# スクリプト終了（Ctrl+C など）時にバックエンドプロセスも停止
cleanup() {
  if kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

# 2. バックエンドのポートが開くまで待機（最大60秒）
echo "Waiting for backend on ${BACKEND_HOST}:${BACKEND_PORT}..."
READY=0
for _ in $(seq 1 60); do
  if (echo > /dev/tcp/"$BACKEND_HOST"/"$BACKEND_PORT") 2>/dev/null; then
    READY=1
    break
  fi
  sleep 1
done

if [ "$READY" -ne 1 ]; then
  echo "Backend failed to start within timeout. Check $LOG_DIR/backend.log" >&2
  exit 1
fi

echo "Backend is ready. Starting frontend on http://${FRONTEND_HOST}:${FRONTEND_PORT} ..."

# 3. フロントエンドをローカルホスト向けで起動
(
  cd "$FRONTEND_DIR"
  # 実際のフロントエンド起動コマンドに書き換える
  # 例（Vite）: npm run dev -- --host "$FRONTEND_HOST" --port "$FRONTEND_PORT"
  # 例（Next.js）: npx next dev -H "$FRONTEND_HOST" -p "$FRONTEND_PORT"
  # 例（React Scripts）: HOST="$FRONTEND_HOST" PORT="$FRONTEND_PORT" npm start
  npm run dev -- --host "$FRONTEND_HOST" --port "$FRONTEND_PORT"
) > "$LOG_DIR/frontend.log" 2>&1