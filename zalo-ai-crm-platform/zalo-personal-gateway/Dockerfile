FROM node:20-alpine

WORKDIR /app

# Cài đặt công cụ cơ bản phục vụ healthcheck & timezone
RUN apk add --no-cache tzdata curl

COPY package.json ./
RUN npm install --omit=dev

COPY src ./src

RUN mkdir -p /app/sessions

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://localhost:3000/health || exit 1

CMD ["node", "src/server.js"]
