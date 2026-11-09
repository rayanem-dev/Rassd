FROM node:22-alpine
WORKDIR /app
COPY package.json changelog.json ./
COPY server ./server
COPY public ./public
ENV NODE_ENV=production RAASD_DB=/app/data/raasd.db RAASD_DATA=/app/data PORT=3000
RUN mkdir -p /app/data && chown -R node:node /app/data
VOLUME /app/data
EXPOSE 3000
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
