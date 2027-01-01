# Hus – Projektgedächtnis (Kern)

**Hus** (dänisch: Haus) ist eine Web-App zum Ansehen und Bedienen eines
Hauses über Home Assistant: Licht, Rollläden, Türen, Schloss, Heizung,
Szenen, Strom, Fernseher. Jeder Haushalt betreibt sie selbst. Als Name groß
(„Hus“), technisch klein (`hus`).

Diese Datei ist der schlanke Einstieg und enthält nur, was immer gilt.
Fachliches steht in `docs/` und wird bei Bedarf gelesen.

## Stand

| | |
|---|---|
| Stack | SvelteKit 3, Svelte 5, PostgreSQL 18, Drizzle, Node-Adapter |
| Betrieb | Docker-Abbild `ghcr.io/bryggers/hus` mit Postgres ([docker/docker-compose.yml](docker/docker-compose.yml)), oder als App in Home Assistant |
| Anmeldung | Lokale Konten, OIDC mit jedem Anbieter (in der App einzurichten), Ingress; Rollen „Alles“, „Kind“ und „Anzeige“ (ein Bildschirm an der Wand) |
| Schnittstelle | `/api/v1/` und `/metrics`, nur mit Schlüssel. App und Integration für Home Assistant liegen in [hus-homeassistant](https://github.com/bryggers/hus-homeassistant) |
| Oberfläche | PWA für den Home-Bildschirm, eigene Komponenten nach Apple HIG, deutsch |
| Lizenz | AGPL-3.0-or-later |

Gerüst, Anmeldung und viele Bausteine kommen aus
[Styr](https://github.com/sty-re/styr) und
[Pleje](https://github.com/bryggers/pleje). Was dort besser gelöst ist, von dort
übernehmen statt neu erfinden.

## Wegweiser

| Datei | Inhalt |
|---|---|
| [docs/architektur.md](docs/architektur.md) | Leitung zu Home Assistant, Modell, Schalten, Face ID, Strom, warum so |
| [docs/oberflaeche.md](docs/oberflaeche.md) | Ansichten, Grundriss, Gesten, Farben, Symbole |
| [docs/einrichtung.md](docs/einrichtung.md) | Räume, Geräte und Abläufe, das JSON-Format |
| [docs/installation.md](docs/installation.md) | Anleitung für Nutzer |
| [docs/api.md](docs/api.md) | Vertrag der Schnittstelle, Ereignisse, Verbund mit Home Assistant |
| [docs/monitoring.md](docs/monitoring.md) | `/metrics` und Alarme |
| [docs/tests.md](docs/tests.md) | Tests laufen lassen, die gestellte Uhr, gewürfelte Tests nachstellen |
| [docs/lizenzen.md](docs/lizenzen.md) | Was von anderen kommt, wo im Abbild die Texte dazu liegen, fremde Marken |
| [docs/offene-punkte.md](docs/offene-punkte.md) | Offene Punkte |
| [docs/aenderungsverlauf.md](docs/aenderungsverlauf.md) | Verlauf, neue Einträge oben |

## Entwickeln

```
cd app
npm ci && cp .env.lokal.example .env && mkdir -p .lokal
npm run dev:db                      # PGlite auf 54350 (eigenes Terminal)
npm run dev:ha                      # Spielhaus auf 8124, auch „-- abend“, „-- weg“, „-- fremd“
npm run db:migrate && npm run einrichtung < werkzeuge/spielhaus.json
npm run dev                         # http://127.0.0.1:5197, angemeldet als anna
npm run check && npm test && npm run build
```

Das **Spielhaus** (`werkzeuge/spielhaus.ts`) spielt Home Assistant nach: Rollläden
brauchen Zeit, eine Lampe in der Garage antwortet nie. Auch die Tests laufen
dagegen. `fremd` stellt Antriebe, Schlösser und Kontakte dazu, wie sie in anderen
Häusern hängen, `geraete` Melder, Saugroboter und Klimaanlage. Was es sonst kann,
steht im Kopf der Datei. PGlite nimmt nur eine Verbindung: Solange der Dev-Server läuft, kommt
kein zweiter Client an die Datenbank. Nach Änderungen in `lib/server/` den
Dev-Server neu starten, sonst hat er keine Leitung mehr.

**SvelteKit 3 weicht von 2 ab**, alles im Repo gelöst: keine
`svelte.config.js` (steht in `vite.config.ts`), `#lib` statt `$lib`,
`src/env.ts` mit `defineEnvVars`, `Handle` aus `@sveltejs/kit/hooks`.

## Regeln

- Antworten auf Deutsch, Bezeichner im Code auch.
- Vor einem Commit `npm run check`, `npm test` und `npm run build`. Danach ein
  Eintrag **oben** in `docs/aenderungsverlauf.md`.
- **Nichts aus einem echten Haushalt ins Repo:** keine Namen, Adressen,
  Entity-IDs, auch keine Termine, Preise und Messwerte. Um ein paar Stunden
  verschoben ist nicht erfunden, die Abstände bleiben dieselben. Beispiele mit
  `example.net`, Personen heißen Anna und Ben, Kinder Ida und Emil.
- **Gegen ein echtes Haus nur mit `SCHALTEN=aus`.** Schloss, Tor und Fernseher
  probiert man am Spielhaus aus.
- Geschaltet wird nur über `planen()` in `lib/server/plan.ts`. Neue
  Handgriffe kommen dort in die Liste, nie eine Aktion aus der Anfrage
  durchreichen. Was etwas öffnet, setzt `freigabe: true`. Ob etwas Einlass gibt, sagt
  `gibt_einlass()` in `lib/server/ha/modell.ts`, auch bei Gruppen und Szenen.
- Was jemandem Zugang gibt oder etwas freischaltet, geht durch `bestaetigen()`
  (`lib/server/bestaetigen.ts`). Wegnehmen geht ohne.
- Wer hereindarf, entscheidet `hooks.server.ts` am Weg (`event.route.id`), nie am Pfad. Jeder neue Weg, jede Seite und jede Aktion
  bekommt eine Zeile in `tests/wer_darf_wohin.test.ts`: wer sie benutzen darf und was er dort über den Haushalt erfährt.
- Gäste (`OIDC_GRUPPEN_GAST`) sehen ohne Gäste-Modus nur `/gast`. Was etwas vom Haus außerhalb einer Anfrage hinausschickt, fragt vorher `ausgesperrt()` (`lib/server/gaeste.ts`).
- Ein Bildschirm an der Wand sieht nur, was in zwei Listen steht: Wege in `hooks.server.ts` (`ANZEIGE`), Daten in
  `lib/server/fuer_die_wand.ts`. Er hängt offen im Haus: keine Namen, Kameras, Schlösser, Termine. Bild und Ort nur nach Auswahl unter „Unterwegs“.
  Nur `POST /wand/schalten` erlaubt Tipps auf ausdrücklich freigegebene Lampen und Rollläden (`lib/server/anzeigen.ts`). Fehler müssen von selbst wieder weggehen.
- Jede Adresse in der Oberfläche läuft über `pfad()`, sonst zeigt sie in Home Assistant
  ins Leere.
- An `/api/v1/` kommen Felder dazu, vorhandene bleiben. `docs/api.md` und die
  Integration gehen mit.
- Der Zustand des Hauses gehört Home Assistant. In der Datenbank steht nur, was
  es dort nicht gibt.
- Nur was wirklich stimmt, steht da: Meldet sich ein Gerät nicht, sagt Hus das.
  Weiß niemand, seit wann, fehlt das „seit“.
- Gelb ist nur Licht, Orange nur „offen“, beides nie allein über die Farbe.
- Womit man aufschließt, heißt wie auf dem Gerät davor (`passkey_wort`). In sichtbare Sätze gehört nie „Face ID“,
  sondern das Wort aus `page.data`, auf dem Server „mit Passkey“ ([Wörter](docs/oberflaeche.md#wörter)).
- Symbole kommen aus `werkzeuge/symbole.ts`, nicht als eigenes `<svg>`.
- Schließt eine Fassung eine Sicherheitslücke, steht das im Release ganz oben, so sagt es [installation.md](docs/installation.md#von-neuen-fassungen-erfahren).
  Ist `.github/workflows/node.yml` rot, steckt im Abbild ein Node mit bekannten Lücken: Dann ist eine neue Fassung dran.
  Passiert im Repo 60 Tage lang nichts, schaltet GitHub diesen Lauf ab. Unter **Actions** geht er wieder an.
- Compose-Datei, `app/Dockerfile` und `app/start.sh` probiert in echtem Docker nur `.github/workflows/sicherung.yml`:
  bei Pull Requests, von Hand und wenn sich auf `main` etwas daran ändert. Mit Attrappen tut es vorher schon
  `tests/betrieb.test.ts`. Das Abbild `latest` folgt nur Tags `v…`.
