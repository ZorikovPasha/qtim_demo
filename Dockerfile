# Step 1: Build the application
FROM node:24-alpine AS build

# Set working directory inside the container
WORKDIR /app

# Copy package.json and package-lock.json to install dependencies
COPY package*.json ./

RUN npm install

# Copy the rest of the application source code
COPY . .

# Build the project
RUN npm run build

# Step 2: Create a minimal runtime image
FROM node:24-alpine AS production

# Set working directory inside the container
WORKDIR /app

# Copy built application from the build stage
COPY package*.json ./
COPY --from=build ./app/dist ./dist
COPY --from=build ./app/docker-entrypoint.sh ./docker-entrypoint.sh

RUN npm install --production

# Use entrypoint script to run migrations before starting app
CMD ["sh", "docker-entrypoint.sh"]
