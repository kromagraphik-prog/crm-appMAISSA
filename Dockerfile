# Dockerfile pour Coolify — CRM v5.24
# v5.24 : npm ci (lockfile → builds reproductibles), utilisateur non-root, modules src/ copiés,
# fichiers PWA (manifest, service worker, page hors-ligne, icônes) et workflows n8n inclus.
FROM node:22-slim
WORKDIR /app

# curl pour le healthcheck ; nettoie le cache apt pour réduire l'image
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/*

# Polices Poppins (servies par l'app) — installation isolée
RUN mkdir -p /app/fonts \
 && cd /app/fonts \
 && npm init -y \
 && npm install --no-audit --no-fund @fontsource/poppins

# Dépendances applicatives : npm ci + package-lock.json = build reproductible (v5.24)
COPY package.json package-lock.json /app/
RUN npm ci --omit=dev --no-audit --no-fund

# Code applicatif — v5.24 : les modules src/ font partie du serveur
COPY server.mjs /app/server.mjs
COPY src /app/src
COPY index.html /app/index.html
# PWA v5.24 : manifeste, service worker, page hors-ligne, icônes
COPY manifest.webmanifest sw.js offline.html /app/
COPY icons /app/icons
# Workflows n8n livrés avec le CRM (v5.24 : embarqués dans l'image)
COPY n8n-envois-masse.json n8n-autobackup.json /app/

ENV NODE_NO_WARNINGS=1 PORT=3000

# Validation syntaxique au build : serveur + tous les modules
RUN node --check /app/server.mjs \
 && for f in /app/src/*.mjs; do node --check "$f"; done

# Volume de données accessible à l'utilisateur applicatif non-root (v5.24)
RUN mkdir -p /data && chown -R node:node /data /app
USER node

VOLUME /data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD curl -fs http://localhost:3000/health || exit 1

CMD ["node", "/app/server.mjs"]
