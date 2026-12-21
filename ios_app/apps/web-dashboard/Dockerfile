FROM oven/bun:1.3.14

# This Dockerfile expects the repository root as the build context:
# docker build -f apps/web-dashboard/Dockerfile .
WORKDIR /app

# Install from the monorepo root so workspace dependencies resolve correctly.
COPY package.json bun.lock ./
COPY apps/web-dashboard/package.json apps/web-dashboard/package.json
COPY apps/mobile-inspection/package.json apps/mobile-inspection/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN bun install --production --frozen-lockfile --filter web-dashboard

COPY packages/shared packages/shared
COPY apps/web-dashboard apps/web-dashboard

WORKDIR /app/apps/web-dashboard
RUN bun run build

EXPOSE 8080
CMD ["bun", "run", "start"]
