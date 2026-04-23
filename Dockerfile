# syntax=docker/dockerfile:1
FROM node:20-slim

# --- Chromium runtime deps ------------------------------------------------
# Puppeteer ships its own Chromium binary but needs these shared libs,
# fonts and sandbox helpers to launch headless on a slim Debian base.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    fonts-liberation \
    fonts-noto-color-emoji \
    fonts-noto-cjk \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libc6 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libexpat1 \
    libfontconfig1 \
    libgbm1 \
    libgcc-s1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    wget \
    xdg-utils \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# --- Puppeteer cache ------------------------------------------------------
# Keep the Chromium download inside the image so cold starts don't re-fetch.
ENV PUPPETEER_CACHE_DIR=/app/.cache/puppeteer

# --- Install deps ---------------------------------------------------------
COPY package.json package-lock.json ./
RUN npm ci

# Puppeteer v23 may skip the Chromium download in some envs; force it.
RUN npx puppeteer browsers install chrome

# --- Build ----------------------------------------------------------------
COPY tsconfig.json ./
COPY apps ./apps
COPY packages ./packages

RUN npm run build

# Copy static web assets + examples into dist/ so the compiled server
# can resolve PUBLIC_DIR (../web) and EXAMPLES_DIR (../../examples)
# relative to /app/dist/apps/api/index.js at runtime.
COPY apps/web ./dist/apps/web
COPY examples ./dist/examples

# --- Runtime --------------------------------------------------------------
# Hugging Face Spaces routes traffic to port 7860 by default.
# Render / Cloud Run / etc. will override PORT via env — this is just the default.
ENV NODE_ENV=production
ENV PORT=7860
EXPOSE 7860

CMD ["node", "dist/apps/api/index.js"]
