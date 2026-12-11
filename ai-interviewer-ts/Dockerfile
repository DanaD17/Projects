FROM node:24-slim

WORKDIR /app
COPY package.json *.ts ./
COPY public/ ./public/

ENV HOST=0.0.0.0
EXPOSE 8502
CMD ["node", "server.ts"]
