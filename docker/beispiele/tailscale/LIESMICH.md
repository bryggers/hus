# Hus mit eigenem Namen im Tailnet

Neben Hus läuft ein kleiner Container mit Tailscale. Er meldet sich als eigenes
Gerät an, holt das Zertifikat und reicht jede Anfrage an Hus weiter. Danach
öffnest du `https://hus.<dein Tailnet>.ts.net`, von jedem Gerät in deinem
Tailnet, ohne Proxy und ohne offenen Port. Auch Passkeys für Schloss und Tor (Face ID,
Fingerabdruck), die App auf dem Home-Bildschirm und die Mitteilungen gehen so.

Läuft auf dem Rechner sonst nichts unter HTTPS, ist [Tailscale auf dem Rechner
selbst](../../../docs/installation.md#https) einfacher: ein Befehl, und Hus steht unter
seinem Namen.

## Einrichten

Auf einem Linux-Rechner mit Docker Engine ab 24 und Compose ab 2.20. Schalte in der
Verwaltung von Tailscale unter **DNS** MagicDNS und HTTPS-Zertifikate ein. Dort steht
auch der Name deines Tailnets.

Führe den Block in einem leeren Ordner aus, oder in dem, in dem Hus schon läuft. Was in der
`.env` steht, bleibt. Nur `ORIGIN` ist danach der neue Name, und den Port erreicht bloß noch
der Rechner selbst.

```bash
{
umask 077
read -rp 'Name deines Tailnets, etwa tail1234.ts.net: ' TAILNET
mkdir -p sicherungen
test -e docker-compose.yml || curl -fsSLO https://raw.githubusercontent.com/bryggers/hus/main/docker/docker-compose.yml
cat > tailscale.yml <<'ENDE'
services:
  tailscale:
    image: tailscale/tailscale:latest
    restart: unless-stopped
    environment:
      TS_HOSTNAME: hus
      TS_STATE_DIR: /var/lib/tailscale
      TS_SERVE_CONFIG: /config/serve.json
    volumes:
      - tailscale:/var/lib/tailscale
      # z: Mit SELinux, etwa auf Fedora, darf der Container sonst nicht hinein.
      - ./serve.json:/config/serve.json:ro,z
volumes:
  tailscale:
ENDE
cat > serve.json <<'ENDE'
{
  "TCP": { "443": { "HTTPS": true } },
  "Web": { "${TS_CERT_DOMAIN}:443": { "Handlers": { "/": { "Proxy": "http://hus:3000" } } } }
}
ENDE
touch .env
fehlt() { grep -q "^$1=." .env || echo "$1=$2" >> .env; }
# Den Port erreicht danach nur noch dieser Rechner. Sonst ginge es im Heimnetz an Tailscale vorbei.
sed -i -e '/^ORIGIN=/d' -e '/^HUS_PORT=/{s/[][0-9a-f.:]*://;s/[0-9]/127.0.0.1:&/}' -e '$a\' .env
echo "ORIGIN=https://hus.$TAILNET" >> .env
fehlt HUS_PORT 127.0.0.1:3200
fehlt ADDRESS_HEADER x-forwarded-for
test -e docker-compose.override.yml && EIGENES=docker-compose.override.yml: || EIGENES=
fehlt COMPOSE_FILE "docker-compose.yml:${EIGENES}tailscale.yml"
# Stand dort schon etwas, kommt die neue Datei dazu.
grep -q '^COMPOSE_FILE=.*tailscale\.yml' .env || sed -i '/^COMPOSE_FILE=/s/$/:tailscale.yml/' .env
}
```

Melde den Container an. Der Befehl nennt eine Adresse. Öffne sie, lass das Gerät zu,
dann endet er von selbst:

```bash
docker compose run --rm --entrypoint sh tailscale -c '
  tailscaled --tun=userspace-networking --statedir=$TS_STATE_DIR >/dev/null 2>&1 & sleep 2
  tailscale up --hostname=$TS_HOSTNAME --accept-dns=false && tailscale status'
```

Schalte in der Verwaltung unter **Machines** für dieses Gerät „Disable key expiry“ ein,
sonst fällt es nach 180 Tagen aus dem Tailnet. Dann starten:

```bash
docker compose up -d
```

Öffne `https://hus.<dein Tailnet>.ts.net`. Beim ersten Mal dauert es etwas, bis das
Zertifikat da ist. Wie es mit einem neuen Hus weitergeht, steht in der
[Anleitung](../../../docs/installation.md#das-erste-konto).

Lief Hus schon, gilt die alte Adresse nicht mehr. Auf dem Home-Bildschirm fügst du es neu
hinzu, Passkeys und Mitteilungen richtet jede Person neu ein, und beim OIDC-Anbieter
änderst du die Rückruf-Adresse.

## Mit Home Assistant verbinden

**Von Hus zu Home Assistant:** Hinaus geht Hus über den Rechner und kennt das Tailnet
deshalb nicht. Nimm in Hus die Adresse von Home Assistant im Heimnetz, etwa `192.168.1.10`.

**Von Home Assistant zu Hus:** Die Integration braucht eine Adresse, die Home Assistant
erreicht. Den Namen im Tailnet kennt es meist nicht. Läuft es als Container mit
`network_mode: host` auf demselben Rechner, nimmst du `http://127.0.0.1:3200`. Sonst öffnest du
den Port im Heimnetz: In der `.env` wird aus `HUS_PORT=127.0.0.1:3200` ein `HUS_PORT=3200`, dann
`docker compose up -d`, und die Integration bekommt die Adresse des Rechners, etwa
`http://192.168.1.20:3200`. Dieser Weg ist unverschlüsselt und gehört nur ins eigene Netz. Die
Bremse gegen Passwortraten greift dort nur je Benutzername. Im Browser öffnest du Hus weiter
unter seinem Namen im Tailnet.

## Sichern und aktualisieren

Beides steht in der [Anleitung](../../../docs/installation.md#sicherung).
`docker compose pull && docker compose up -d` erneuert auch den Container mit Tailscale.
Für einen neuen Rechner kopierst du `tailscale.yml` und `serve.json` mit, löschst das
alte Gerät in der Verwaltung, sonst heißt das neue `hus-1`, und meldest den Container
noch einmal an.
