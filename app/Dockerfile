# syntax=docker/dockerfile:1
# Hus – Abbild für amd64 und arm64. Fertig gebaut unter
# ghcr.io/bryggers/hus, Start mit docker/docker-compose.yml.
FROM node:26-alpine AS bau

WORKDIR /bau
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# SvelteKit 3 prüft die Umgebung schon beim Bauen (src/env.ts). Beim Bau
# gibt es die echten Werte noch nicht, also steht hier ein Platzhalter.
# Weil alle Variablen `static: false` sind, landet davon nichts im Bundle:
# Die echten Werte liest der Server beim Start und prüft sie dann erneut.
ENV DATABASE_URL=postgres://bau@bau/bau

# Die Lizenztexte vor dem Aufräumen: Von manchen Paketen bleibt nur, was im Bündel steckt.
RUN npm run build \
    && node --experimental-strip-types werkzeuge/lizenzen.ts /lizenzen .svelte-kit/output/*/.vite/lizenzen*.json \
    && npm prune --omit=dev

FROM node:26-alpine

LABEL org.opencontainers.image.title="Hus" \
      org.opencontainers.image.description="Licht, Rollläden, Türen und Strom im Haus, über Home Assistant" \
      org.opencontainers.image.source="https://github.com/bryggers/hus" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later"

WORKDIR /app

# Ohne TZ: Die Zeitzone kommt aus Home Assistant. Wer eine andere will,
# setzt TZ beim Start.
ENV NODE_ENV=production

# Nicht als root laufen. uid und gid 1001 sind fest, die Compose-Datei
# vergibt danach die Rechte am Volume mit den Geheimnissen.
RUN apk add --no-cache tzdata \
    && addgroup -g 1001 hus && adduser -D -u 1001 -G hus hus

COPY --from=bau --chown=hus:hus /lizenzen ./lizenzen
COPY --from=bau --chown=hus:hus /bau/build ./build
COPY --from=bau --chown=hus:hus /bau/node_modules ./node_modules
COPY --from=bau --chown=hus:hus /bau/drizzle ./drizzle
COPY --from=bau --chown=hus:hus /bau/package.json ./
# Für die Migrationen und die Werkzeuge: Eine Einrichtungsdatei prüfen sie mit denselben Regeln wie der Server.
COPY --from=bau --chown=hus:hus /bau/src/lib ./src/lib
COPY --from=bau --chown=hus:hus /bau/werkzeuge/einrichtung.ts /bau/werkzeuge/konto.ts /bau/werkzeuge/datenbank.ts /bau/werkzeuge/aufloesen.ts ./werkzeuge/
COPY --chown=hus:hus --chmod=755 start.sh ./

USER hus
EXPOSE 3000
# Eine Einrichtung als Datei darf 1 MB groß sein, von sich aus nähme der Server nur 512 kB an.
ENV BODY_SIZE_LIMIT=2M

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:3000/gesundheit || exit 1

CMD ["./start.sh"]
