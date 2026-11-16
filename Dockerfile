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
COPY gui/package.json gui/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /src/dist ./dist
COPY gui/server ./server
# Apache-2.0 and the upstream attribution travel with the image.
COPY LICENSE README.md ./
COPY run.sh /run.sh
RUN chmod +x /run.sh
EXPOSE 8099
CMD ["/run.sh"]
