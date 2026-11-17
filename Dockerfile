# syntax=docker/dockerfile:1

# z2auto console — Home Assistant add-on image.
#
# The build context is the repository root because the image is built from the console sources
# under gui/. The Supervisor builds an add-on with the add-on directory as its Docker context, so
# this Dockerfile sits at the repository root: the repository is a single-add-on repository, as
# repository.yaml declares.
#
# Build and run outside Home Assistant:
#   docker build -t z2auto-console .
#   docker run --rm -p 8099:8099 -v "$PWD/data:/data" z2auto-console

# Build the console frontend. gui/dist/ is gitignored, so a fresh checkout has no dist; the image
# is the only place the frontend is built.
FROM node:22-alpine AS build
WORKDIR /src
COPY gui/package.json gui/package-lock.json ./
RUN npm ci
COPY gui/ ./
RUN npm run build

# Runtime: Node, mqtt, server/, dist/. No Vite, no Vue sources, no dev dependencies.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# The image metadata used to live in build.yaml, which the Supervisor now warns about on every
# build. Declaring the same labels here keeps the licence and the upstream attribution in the image.
LABEL org.opencontainers.image.title="z2auto console" \
      org.opencontainers.image.description="Web console for the z2auto automations and scenes extension" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.source="https://github.com/Luligu/zigbee2mqtt-automations"
COPY gui/package.json gui/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /src/dist ./dist
COPY gui/server ./server
# Apache-2.0 and the upstream attribution travel with the image.
COPY LICENSE README.md ./
COPY run.sh /run.sh
# /data holds options.json and the console's own files, so the unprivileged user has to own it.
RUN chmod +x /run.sh && mkdir -p /data && chown node:node /data
# Nothing here needs root: the port is above 1024 and /data is writable by node.
USER node
EXPOSE 8099
CMD ["/run.sh"]
