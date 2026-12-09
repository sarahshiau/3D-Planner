#!/bin/bash

IMAGE_NAME="3d-planner-ui"
CONTAINER_NAME="3d-planner-ui"
PORT="4123"

# echo "===== Pull latest code ====="
# git pull

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

echo "===== Build docker image ====="
sudo docker build -t "$IMAGE_NAME" . || fail 'Docker build failed'

existing_container=$(sudo docker container ls -aq --filter "name=^/${CONTAINER_NAME}$") || fail 'Docker container lookup failed'
if [ -n "$existing_container" ]; then
  echo "===== Stop old container ====="
  sudo docker stop "$CONTAINER_NAME" || fail 'Docker stop failed'

  echo "===== Remove old container ====="
  sudo docker rm "$CONTAINER_NAME" || fail 'Docker remove failed'
fi

echo "===== Run new container ====="
sudo docker run -d \
  --name "$CONTAINER_NAME" \
  --restart unless-stopped \
  -p "$PORT:80" \
  "$IMAGE_NAME" || fail 'Docker run failed'

sudo docker ps || fail 'Docker status check failed'
echo "===== Deploy finished ====="
