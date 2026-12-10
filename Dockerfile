# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts

FROM node:22-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runner
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    chromium-sandbox \
    curl \
    fonts-liberation \
    fonts-noto-color-emoji \
    ca-certificates \
    dumb-init \
  && rm -rf /var/lib/apt/lists/* \
  && if [ "$(uname -m)" = "x86_64" ]; then \
       curl -fsSL -o /usr/local/bin/leansol \
         https://github.com/MidTermDev/lean-Solana-client/releases/download/v0.19.0/leansol-x86_64-linux \
       && echo "e7555412c5e9b8c78414be79181c7f0e8fa2eae8c0ed3bab5125e8b43631d157  /usr/local/bin/leansol" | sha256sum -c - \
       && chmod 755 /usr/local/bin/leansol; \
     fi \
  && mkdir -p /home/node/.cache /home/node/.config \
  && chown -R node:node /home/node

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOME=/home/node \
    PORT=3000 \
    LEANSOL_BIN=/usr/local/bin/leansol \
    BUILDCHECK_CHROME_PATH=/usr/bin/chromium \
    CHROME_PATH=/usr/bin/chromium \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/package-lock.json ./package-lock.json
COPY --from=builder --chown=node:node /app/next.config.mjs ./next.config.mjs
COPY --from=builder --chown=node:node /app/tsconfig.json ./tsconfig.json
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/src ./src
COPY --from=builder --chown=node:node /app/worker ./worker
COPY --from=builder --chown=node:node /app/formal-svm/artifacts/solshield_policy.so ./formal-svm/artifacts/solshield_policy.so
RUN echo "9a0aad59880a17ccce11cf04b577383df4a8c079bf04790a7a4a69821a5f228c  ./formal-svm/artifacts/solshield_policy.so" | sha256sum -c -

USER node
EXPOSE 3000

ENTRYPOINT ["dumb-init", "--"]
CMD ["sh", "-c", "./node_modules/.bin/next start -H 0.0.0.0 -p ${PORT:-3000}"]
