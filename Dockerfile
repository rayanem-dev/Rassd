FROM node:22-alpine
WORKDIR /app
COPY package.json changelog.json ./
COPY server ./server
COPY public ./public
ENV NODE_ENV=production RAASD_DB=/app/data/raasd.db RAASD_DATA=/app/data PORT=3000
RUN mkdir -p /app/data
VOLUME /app/data
EXPOSE 3000
# Exécuté en root dans le conteneur : les disques persistants des hébergeurs (Render, Railway…) sont généralement accessibles en écriture à root seulement.
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
