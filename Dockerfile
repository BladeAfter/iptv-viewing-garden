FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server.js ./
COPY lib ./lib
COPY public ./public
COPY data ./data
ENV PORT=8095
EXPOSE 8095
CMD ["node", "server.js"]
