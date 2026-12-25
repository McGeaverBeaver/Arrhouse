FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN CONFIG_DIR=/tmp/build npm run build && npm prune --omit=dev

FROM node:24-alpine
# Alpine's fixes since that image was made. The app only needs Node itself, and what isn't there can't have holes.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /opt/yarn-* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production CONFIG_DIR=/config BODY_SIZE_LIMIT=25M
RUN mkdir /config && chown node:node /config
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY --from=build /app/start.js ./
COPY --from=build /app/web ./web
COPY --from=build /app/demo ./demo
USER node
VOLUME /config
EXPOSE 80 443
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "Promise.any((process.env.PORT?[process.env.PORT]:[80,3000]).map(async p=>{if(!(await fetch('http://127.0.0.1:'+p+'/health')).ok)throw 0})).then(()=>process.exit(0),()=>process.exit(1))"]
CMD ["node", "start.js"]
