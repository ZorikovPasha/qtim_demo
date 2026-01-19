#!/bin/sh
set -e

echo "Running migrations..."
npx typeorm migration:run -d dist/config/typeorm.datasource.js

echo "Seeding database..."
node dist/seeds/seed.js || true 

echo "Starting NestJS..."
node dist/main.js
