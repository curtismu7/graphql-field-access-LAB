FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/
COPY server/package.json server/
RUN npm ci
COPY web web
RUN npm run build -w web

FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=7853 LAB_BIND=0.0.0.0 DEMO_DEFAULT_MODE=mock
COPY package.json package-lock.json ./
COPY web/package.json web/
COPY server/package.json server/
RUN npm ci --omit=dev -w server && npm cache clean --force
COPY server/src server/src
COPY docs/talk-track.md docs/talk-track.md
COPY --from=build /app/web/dist web/dist
USER node
EXPOSE 7853
# All-interface bind is confined to the container; compose publishes on host loopback only.
CMD ["node", "server/src/index.js"]
