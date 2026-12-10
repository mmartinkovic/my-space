# Build from the repository root:
#   docker build -f apps/backend/Dockerfile --build-arg GIT_SHA=$(git rev-parse HEAD) -t projectu-backend .
FROM node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS base

FROM base AS build
WORKDIR /app
COPY --parents package.json pnpm-lock.yaml pnpm-workspace.yaml apps/*/package.json packages/*/package.json ./
# Node 26 ships without Corepack; `packageManager` stays the only place that names the version.
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"
RUN pnpm install --frozen-lockfile --prod --filter-prod "@projectu/backend..."
COPY apps/backend apps/backend
COPY packages packages

# Node runs the TypeScript sources directly. It refuses to strip types under node_modules, so the
# workspace layout (packages linked from node_modules) is kept instead of using `pnpm deploy`.
FROM base
WORKDIR /app/apps/backend
ENV NODE_ENV=production BACKEND_HOST=0.0.0.0
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/packages /app/packages
COPY --from=build /app/apps/backend /app/apps/backend
USER node
EXPOSE 4000
CMD ["node", "src/main.ts"]
# Last, so a new commit alone does not invalidate the layers above.
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.revision=$GIT_SHA
# A process cannot read its image labels: the System page gets the commit from this variable.
ENV GIT_SHA=$GIT_SHA
