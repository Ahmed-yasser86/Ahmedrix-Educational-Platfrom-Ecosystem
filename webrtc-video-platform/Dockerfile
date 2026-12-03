# --- Build stage: compile the React + Vite + TypeScript client -------------
FROM node:20-alpine AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json vite.config.ts ./
COPY client ./client
RUN npm run build

# --- Runtime stage: Express + Socket.IO signaling only --------------------
FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js ./
COPY --from=build /app/dist/client ./dist/client

EXPOSE 3000
CMD ["node", "server.js"]
