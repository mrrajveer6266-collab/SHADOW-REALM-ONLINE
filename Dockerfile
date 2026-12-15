FROM node:22-slim
WORKDIR /app
COPY . .
ENV PORT=3000 DB_FILE=/data/shadow.db
VOLUME /data
EXPOSE 3000
CMD ["node","--no-warnings","server/index.js"]
