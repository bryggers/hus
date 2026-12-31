#!/bin/sh
# Start im Container: Geheimnisse aufnehmen, Migrationen, Server.
#
# Mit der Compose-Datei aus docker/ liegt unter /geheim ein Volume, das
# der Datenbank-Dienst beim ersten Start mit einem Passwort füllt. Fehlt
# DATABASE_URL, wird sie daraus gebaut; fehlen die VAPID-Schlüssel für
# Mitteilungen, werden sie einmal erzeugt und dort abgelegt. Wer alles
# selbst über die Umgebung setzt (eigene .env, kein /geheim), merkt davon
# nichts.
#
# Bricht eine Migration ab, startet der Container gar nicht erst mit
# halbem Schema.
set -e

GEHEIM=${HUS_GEHEIM:-/geheim}

if [ -z "${DATABASE_URL:-}" ] && [ -r "$GEHEIM/db_passwort" ]; then
	# Das Passwort ist URL-kodiert, falls jemand eins mit Sonderzeichen
	# hineinlegt; das erzeugte besteht nur aus Buchstaben und Ziffern.
	kodiert=$(node -e 'process.stdout.write(encodeURIComponent(require("fs").readFileSync(process.argv[1], "utf8").trim()))' "$GEHEIM/db_passwort")
	export DATABASE_URL="postgres://hus:${kodiert}@${HUS_DB_HOST:-db}:5432/hus"
	echo "Hus: Datenbank-Passwort aus $GEHEIM/db_passwort."
fi

if [ -z "${VAPID_PUBLIC_KEY:-}" ] || [ -z "${VAPID_PRIVATE_KEY:-}" ]; then
	if [ ! -s "$GEHEIM/vapid.json" ] && [ -d "$GEHEIM" ] && [ -w "$GEHEIM" ]; then
		echo "Hus: Erzeuge VAPID-Schlüssel für Mitteilungen in $GEHEIM/vapid.json."
		(
			umask 077
			node -e 'process.stdout.write(JSON.stringify(require("web-push").generateVAPIDKeys()))' > "$GEHEIM/vapid.json.neu"
			mv "$GEHEIM/vapid.json.neu" "$GEHEIM/vapid.json"
		)
	fi
	if [ -r "$GEHEIM/vapid.json" ]; then
		if VAPID_PUBLIC_KEY=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).publicKey)' "$GEHEIM/vapid.json" 2>/dev/null) &&
			VAPID_PRIVATE_KEY=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).privateKey)' "$GEHEIM/vapid.json" 2>/dev/null); then
			export VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY
		else
			# Ohne Mitteilungen geht es weiter: Das Haus soll sich trotzdem schalten lassen.
			unset VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY
			echo "Hus: $GEHEIM/vapid.json ist beschädigt, es gibt keine Mitteilungen. Gelöscht entsteht sie beim nächsten Start neu." >&2
		fi
	elif [ -e "$GEHEIM/vapid.json" ]; then
		# Von Hand zurückkopiert, gehört sie root.
		echo "Hus: $GEHEIM/vapid.json lässt sich nicht lesen, es gibt keine Mitteilungen. Dagegen hilft: docker compose exec -u root hus chown 1001:1001 $GEHEIM/vapid.json && docker compose restart hus" >&2
	fi
fi

# Der Push-Dienst verlangt eine Kontaktadresse. Ohne eigene nennt Hus die
# Projektseite. Mit ORIGIN nähme Apple keine Mitteilung an, wenn es den Namen
# nur zu Hause gibt (haus.lan, nas.local), und es verriete, wo Hus läuft.
if [ -n "${VAPID_PUBLIC_KEY:-}" ] && [ -z "${VAPID_SUBJECT:-}" ]; then
	export VAPID_SUBJECT=https://github.com/bryggers/hus
fi

echo "Hus: Migrationen einspielen …"
node --experimental-strip-types src/lib/server/db/migrate.ts
echo "Hus: Server startet auf Port ${PORT:-3000}."
exec node build/index.js
