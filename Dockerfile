FROM node:24-alpine3.23

WORKDIR /app

# Refresh Alpine security fixes and resolve compatible npm updates from the
# checked-in lockfile. Keep the resolved lockfile inside the built image.
RUN apk upgrade --no-cache
COPY package*.json ./
RUN npm update --package-lock-only --omit=dev --ignore-scripts \
    && npm audit fix --package-lock-only --omit=dev --ignore-scripts --audit-level=high \
    && npm ci --omit=dev --ignore-scripts \
    && npm audit --omit=dev --audit-level=high \
    && npm cache clean --force

COPY src/       ./src/
COPY views/     ./views/
COPY public/    ./public/

RUN mkdir -p uploads data

EXPOSE 3000

CMD ["node", "src/server.js"]
