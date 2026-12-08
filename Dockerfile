# --- Build stage: typecheck and build the front end ---
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npx vite build --config vite.pointage.config.ts && npx tsc -p server

# --- Runtime stage: Node serves the API and the built front end ---
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# Punch card kiosk (served at /pointage); its punches live in the punch_data volume.
COPY --from=build /app/dist-pointage ./dist-pointage
RUN mkdir -p /app/punch-data && chown node:node /app/punch-data
ENV PUNCH_DATA_DIR=/app/punch-data
COPY server ./server
# The server reuses shared types, permissions and reference data from src/.
COPY src ./src
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:8080/api/health >/dev/null || exit 1
CMD ["node", "server/index.ts"]
