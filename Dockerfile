FROM node:22.23.1-alpine3.23@sha256:8516dce0483394d5708d4b2ee6cacb79fb1d617ea4e2787c2120bcca92ce372e AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,id=buckme-npm,target=/root/.npm npm ci --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22.23.1-alpine3.23@sha256:8516dce0483394d5708d4b2ee6cacb79fb1d617ea4e2787c2120bcca92ce372e
LABEL org.opencontainers.image.title="BuckMe" org.opencontainers.image.description="BuckMe family banking app"

WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data

COPY --from=build /app/dist ./dist
COPY server ./server

USER node
EXPOSE 8080
CMD ["node", "server/index.mjs"]
