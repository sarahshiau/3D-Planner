#!/bin/bash

IMAGE_NAME="3d-planner-ui"
CONTAINER_NAME="3d-planner-ui"
PORT="4123"

# echo "===== Pull latest code ====="
# git pull

echo "===== Stop old container ====="
sudo docker stop $CONTAINER_NAME || true

echo "===== Remove old container ====="
sudo docker rm $CONTAINER_NAME || true

echo "===== Build docker image ====="
sudo docker build -t $IMAGE_NAME .

if [ $? -ne 0 ]; then
  echo "Docker build failed"
  exit 1
fi

echo "===== Run new container ====="
sudo docker run -d \
  --name $CONTAINER_NAME \
  --restart unless-stopped \
  -p $PORT:80 \
  $IMAGE_NAME

echo "===== Deploy finished ====="

sudo docker ps