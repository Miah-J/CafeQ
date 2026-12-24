FROM node:22.24.0-alpine3.25 AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
# npm skips a native package it can't download and still succeeds. Stop here
# then, so that a second try downloads it.
RUN npm ci --no-audit --no-fund \
    && node -e "require('sharp')" && ls -d node_modules/@next/swc-linux-*-musl
COPY . ./
# Next.js writes this address into the browser code, so it is fixed at build
# time. A different API address needs a new build.
ARG NEXT_PUBLIC_API_URL=http://localhost:3001
# true for a public demo. The API needs DEMO_MODE=true as well.
ARG NEXT_PUBLIC_DEMO_MODE=false
RUN BUILD_STANDALONE=1 NEXT_PUBLIC_API_URL="$NEXT_PUBLIC_API_URL" \
    NEXT_PUBLIC_DEMO_MODE="$NEXT_PUBLIC_DEMO_MODE" npm run build

FROM node:22.24.0-alpine3.25
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# Resized photos are cached here.
RUN mkdir -p .next/cache && chown node:node .next/cache
USER node
EXPOSE 3000
CMD ["node", "server.js"]
