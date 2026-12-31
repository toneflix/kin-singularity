# Build from the top of the repository: docker build -f server/Dockerfile -t singularity-server .
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci -w shared -w server --ignore-scripts && npm rebuild esbuild
COPY tsconfig.base.json ./
COPY shared shared
COPY server server
RUN npm run build:server

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci -w server --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/server/dist server/dist
USER node
EXPOSE 8787
CMD ["node", "server/dist/main.js"]
