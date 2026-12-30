# Build from the project's main folder, because the image includes the sample
# data and setup scripts:
#   docker build -f backend/Dockerfile .
FROM node:22.24.0-alpine3.25 AS base
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./

FROM base AS build
RUN npm ci --no-audit --no-fund
COPY backend/ ./
RUN npm run build

FROM base AS packages
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22.24.0-alpine3.25
ENV NODE_ENV=production
WORKDIR /app/backend
COPY --from=packages /app/backend/node_modules ./node_modules
COPY --from=build /app/backend/dist ./dist
COPY backend/package.json backend/load-env.js backend/seed-*.js \
     backend/sample-menu.json ./
COPY database/seed.sql /app/database/
COPY scripts/create-secrets.js scripts/setup-database.js \
     scripts/start-demo.js /app/scripts/
# The app writes only to these two folders. Volumes mounted there copy the owner.
RUN mkdir uploads /secrets && chown node:node uploads /secrets
USER node
EXPOSE 3001
CMD ["node", "dist/main"]
