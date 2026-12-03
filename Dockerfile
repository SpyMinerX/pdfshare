# Build stage: resolves and installs production dependencies with npm.
FROM node:24-alpine3.23 AS build

WORKDIR /app

COPY package*.json ./
RUN npm update --package-lock-only --omit=dev --ignore-scripts \
    && npm audit fix --package-lock-only --omit=dev --ignore-scripts --audit-level=high \
    && npm ci --omit=dev --ignore-scripts \
    && npm audit --omit=dev --audit-level=high \
    && npm cache clean --force

# Runtime stage: only Node, the app and its production node_modules.
# npm and corepack are removed because the server never needs them. The npm
# CLI bundles its own copy of node-tar, which carries known vulnerabilities.
FROM node:24-alpine3.23

WORKDIR /app

RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
              /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
COPY src/       ./src/
COPY views/     ./views/
COPY public/    ./public/

RUN mkdir -p uploads data

EXPOSE 3000

CMD ["node", "src/server.js"]
