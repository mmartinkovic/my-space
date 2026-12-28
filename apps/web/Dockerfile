# Build from the repository root:
#   docker build -f apps/web/Dockerfile --build-arg GIT_SHA=$(git rev-parse HEAD) -t projectu-web .
FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base

FROM base AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --parents package.json pnpm-lock.yaml pnpm-workspace.yaml apps/*/package.json packages/*/package.json ./
# Node 26 ships without Corepack; `packageManager` stays the only place that names the version.
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"
# The root project holds TypeScript, which `next build` needs.
RUN pnpm install --frozen-lockfile --filter @projectu/root --filter "@projectu/web..."
COPY apps/web apps/web
COPY packages packages
RUN pnpm --filter @projectu/web build

FROM base
WORKDIR /app/apps/web
# HOSTNAME: Docker sets it to the container id, and the Next.js server would listen only there.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
# The standalone output mirrors the workspace; it leaves out static files and `public`.
COPY --from=build /app/apps/web/.next/standalone /app
COPY --from=build /app/apps/web/.next/static ./.next/static
COPY --from=build /app/apps/web/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
# Last, so a new commit alone does not invalidate the layers above.
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.revision=$GIT_SHA
