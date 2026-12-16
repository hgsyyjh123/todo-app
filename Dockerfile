# 컨테이너로 올리는 호스팅(AWS App Runner · Lightsail 컨테이너 · ECS 등)용
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js supabase-client.js ./
COPY public ./public
COPY prd-checklist/items.json ./prd-checklist/items.json
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER node
CMD ["node", "server.js"]
