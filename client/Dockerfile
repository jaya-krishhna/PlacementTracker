# Web app image: build with Vite, serve the static files with nginx.
FROM node:22-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
# `npm install` (not `ci`) so a lockfile made on Windows/macOS still gets the
# Linux build of Vite's native bundler.
RUN npm install --no-audit --no-fund

COPY . .
ARG VITE_API_URL=http://localhost:8080
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 3000