FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && rm -f dist/sw.js dist/redeemer-portal.webmanifest
FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY demo-server.mjs .
USER node
EXPOSE 3000
CMD ["node","demo-server.mjs"]
