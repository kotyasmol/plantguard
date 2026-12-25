#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"

failed() {
  echo "Запуск прерван. Проверьте Docker Desktop и сообщения выше."
  echo "Для диагностики выполните docker compose ps в папке проекта."
  if [ -t 0 ]; then read -r -p "Нажмите Enter для выхода…" || true; fi
}
trap failed ERR

if ! command -v docker >/dev/null; then
  echo "Сначала установите Docker Desktop для Mac и откройте его."
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Открываю Docker Desktop…"
  open -a Docker
  for ((attempt=0; attempt<60; attempt++)); do
    if docker info >/dev/null 2>&1; then break; fi
    sleep 2
  done
  docker info >/dev/null
fi
docker compose version
echo "Подготовка приложения и базы данных…"
if [ "${1:-}" = "--cached" ]; then
  docker image inspect plantguard-app:latest >/dev/null
else
  docker compose build api
fi
docker compose up -d --wait --wait-timeout 240 postgres kafka ksqldb
docker compose run --rm --no-deps api alembic -c /workspace/services/api/alembic.ini upgrade head
docker compose --profile tools run --rm --no-deps ksqldb-init
docker compose up --no-build -d --wait --wait-timeout 180
docker compose exec -T api python /workspace/scripts/check_stack.py --internal
curl -fsS http://localhost:5173/health/ready >/dev/null
echo "PlantGuard готов. http://localhost:5173"
if [ "${PLANTGUARD_OPEN_BROWSER:-1}" = 1 ]; then open http://localhost:5173; fi
