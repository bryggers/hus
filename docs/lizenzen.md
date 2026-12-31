# Lizenzen

Hus steht unter der **GNU Affero General Public License 3.0 oder später**
(`AGPL-3.0-or-later`, Text in [LICENSE](../LICENSE)). Wer Hus verändert und anderen
über das Netz anbietet, muss ihnen den Quelltext seiner Fassung geben. Dafür steht in Hus unter
**Einstellungen › Konto** hinter der Fassung der Verweis „Quelltext“. Er kommt aus `homepage` in
`app/package.json`, dort trägst du deine Adresse ein.

Geprüft am 2026-12-30 an einem Bau.

## Im Abbild

Die Lizenztexte liegen dort unter `/app/lizenzen`. `docker compose exec hus ls lizenzen` zeigt sie:

| Datei | Wozu |
|---|---|
| `hus.txt` | Hus selbst |
| `pakete.txt` | alle Pakete aus npm: vorn eine Liste mit Fassung und Lizenz, dahinter die Texte |
| `framework7-icons.txt` | die übernommenen Symbole |
| `inter.txt` | die Schrift der Ansicht für die Wand |

Beim Bauen legt sie `app/werkzeuge/lizenzen.ts` zusammen. Fehlt zu einem Paket der Text, bricht
der Bau ab. Dann gehört er aus dessen Quelltext nach `app/lizenzen/pakete/`, wie bei `drizzle-orm`
und `http_ece`, die ihren nicht mitbringen.

Darunter liegt `node:26-alpine` mit Node.js (MIT), BusyBox (GPL-2.0) und weiteren Paketen aus
Alpine. Die Compose-Datei holt dazu `postgres:18-alpine` (PostgreSQL License). Die App für Home
Assistant baut auf `ghcr.io/home-assistant/base` auf und nimmt PostgreSQL und Node.js aus Alpine. Das
alles bringt seine eigenen Lizenzen mit und ist mit Hus nicht verbunden.

## Pakete aus npm

| Lizenz | Pakete |
|---|---|
| MIT | die meisten. Im Bündel für Browser und Server stecken nur solche, vor allem `svelte`, `@sveltejs/kit`, `@sveltejs/adapter-node` und `@simplewebauthn/browser`. Alle nennt `pakete.txt`, mit dem Vermerk „im Bündel“ |
| Apache-2.0 | `drizzle-orm`, `ecdsa-sig-formatter`, `reflect-metadata` und `@electric-sql/pglite` |
| BSD-3-Clause | `asn1js` und `buffer-equal-constant-time` |
| ISC | `inherits` und `minimalistic-assert` |
| 0BSD | `tslib` |
| Unlicense | `postgres` |
| MPL-2.0 | `web-push` |

Alle vertragen sich mit der AGPL: MIT, BSD, ISC, 0BSD und Unlicense sind freizügig, Apache-2.0 passt ab
Version 3 dazu. MPL-2.0 gilt je Datei. Wer `web-push` selbst ändert, gibt diese Dateien weiter unter
MPL-2.0 heraus.

Was nur zum Bauen und Testen da ist, kommt nicht ins Abbild. Kommt ein Paket dazu, das nicht unter MIT
steht, und fehlt es hier, scheitert `tests/lizenzen.test.ts`, im Bündel erst `sicherung.yml` auf GitHub.

## Symbole, Schrift und Bilder

| Was | Woher |
|---|---|
| Symbole in der App (`app/src/lib/symbole.ts`) | [Framework7 Icons](https://github.com/framework7io/framework7-icons) v5.0.5, © 2016 Vladimir Kharlampidi, MIT. Der Hinweis steht im Kopf der erzeugten Datei und muss dort bleiben. Fenster, Türen, Leuchten und Geräte sind für Hus gezeichnet, nur der Blitz im Akku ist auch von dort |
| Zeichen von Apple TV | übernommen aus [Simple Icons](https://simpleicons.org). Es ist eine Marke von Apple. Die Sammlung steht unter CC0, verspricht das aber nicht für jedes einzelne Zeichen |
| Schrift der Ansicht für die Wand (`app/src/lib/schrift/`) | [Inter](https://github.com/rsms/inter) 4.001, © 2016 The Inter Project Authors, SIL Open Font License 1.1. Überall sonst benutzt Hus die Schrift des Geräts |
| App-Symbol und Startbilder (`app/static/`) | für Hus gezeichnet, AGPL. `apps/pleje.svg` ist das Zeichen von Pleje |
| Bildschirmfotos (`docs/bilder/`) | aus dem nachgespielten Haushalt, alles darauf ist erfunden |
| Bilder der Apps in der Fernbedienung | gehören den Anbietern der Apps. Sie liegen weder im Repo noch im Abbild. Nur mit `APP_BILDER=an` holt eine Instanz sie selbst bei Apple |
| Teile der Oberfläche und der Anmeldung | aus [Styr](https://github.com/sty-re/styr), [Pleje](https://github.com/bryggers/pleje) und [Vink](https://github.com/bryggers/vink), AGPL-3.0-or-later |

**Zur Herkunft der Symbole:** Apples SF Symbols darf eine Web-App nicht einbetten. Framework7 Icons
steht unter MIT, sieht ihnen aber sehr ähnlich, und die meisten der hier benutzten liegen in dessen
Quelltext im Ordner `src/sf`. Ob die MIT-Lizenz das deckt, können wir nicht sagen. Wer sichergehen
will, trägt in `app/werkzeuge/symbole.ts` einen Satz mit eigenen Zeichnungen ein, etwa Ionicons.

## Fremde Marken

Apple TV, Face ID, HomeKit, HomePod, Siri und Touch ID sind Marken der Apple Inc., Home Assistant
gehört der Open Home Foundation. Auch die Namen anderer Geräte, Dienste und Apps gehören ihren
Inhabern. Hus nennt sie nur, um zu sagen, womit es zusammenarbeitet. Es ist von allen unabhängig, und
keiner von ihnen hat es geprüft oder empfohlen.

Die AGPL gibt niemandem Rechte an diesen Marken, auch nicht am Zeichen von Apple TV.
