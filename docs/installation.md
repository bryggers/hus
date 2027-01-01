# Installation

Drei Wege. Alle bringen ihre Datenbank mit.

| Weg | Wann |
|---|---|
| [App in Home Assistant](https://github.com/bryggers/hus-homeassistant) | Home Assistant OS. Am wenigsten zu tun, und verbunden ist sie sofort. Mitteilungen gehen aber nur über eine eigene HTTPS-Adresse daneben, Schloss und Tor öffnen meist auch |
| Docker Compose | eigener Server, amd64 oder arm64 |
| Docker mit Tailscale | HTTPS ohne offenen Port: [docker/beispiele/tailscale/](../docker/beispiele/tailscale/LIESMICH.md) |

Hus schaltet dein Haus. Stell es nicht offen ins Internet, ein VPN oder Tailnet genügt
für unterwegs.

Bei der App in Home Assistant legst du das Backup am besten an, während Hus läuft. Nach dem Zurückspielen verfallen offene
Einladungen, Passwortlinks und Sitzungen. Bei alten Backups einer damals angehaltenen App können sie wieder gültig werden.
[Was beim Zurückspielen erhalten bleibt](https://github.com/bryggers/hus-homeassistant/blob/main/hus/DOCS.md#backup).

## Docker Compose

Du brauchst ein Linux mit 64 Bit, Docker Engine ab 24 und Compose ab 2.20.
`docker version` und `docker compose version` zeigen beide. Fehlt ein Befehl oder
ist eine Fassung zu alt, nimm Docker aus dem
[Paketverzeichnis von Docker](https://docs.docker.com/engine/install/). Das Snap-Paket, das Ubuntu
beim Installieren anbietet, findet die Dateien nur im eigenen Home-Ordner. Woanders
heißt es „no configuration file provided: not found“. 1 GB Arbeitsspeicher genügt. Am besten
steht Hus im selben Netz wie Home Assistant, sonst geht jeder Lichtschalter einen Umweg.

```sh
mkdir -p hus/sicherungen && cd hus
curl -LO https://raw.githubusercontent.com/bryggers/hus/main/docker/docker-compose.yml
echo 'ORIGIN=http://192.168.1.20:3200' >> .env   # Adresse dieses Rechners
chmod 600 .env
docker compose up -d
```

`ORIGIN` ist die Adresse, unter der du Hus im Browser öffnest. Stimmt sie nicht, lehnt
Hus das Anmelden und jeden Schalter ab, weil die Anfrage von einer fremden Seite zu
kommen scheint. Läuft der Browser auf demselben Rechner, ist es `http://localhost:3200`.
Meldet Docker `port is already allocated`, nimmst du einen anderen Port: in der `.env`
`HUS_PORT=3201`, und in `ORIGIN` denselben.

Alle Einstellungen gehören in die `.env` neben der Compose-Datei, nie in diese selbst: Beim
Erneuern wäre sonst weg, was du darin geändert hast. Willst du Hus erst nur ansehen, schreibst
du `SCHALTEN=aus` dazu. Nach jeder Änderung `docker compose up -d`.

Beim ersten Start erzeugen die Container das Datenbank-Passwort und die Schlüssel
für Mitteilungen und legen sie im Volume `geheim` ab. Geht dabei der Rechner aus und
Hus kommt danach nicht hoch, führst du `docker compose up -d` noch einmal aus.
Hilft das nicht, startest du den Rechner neu und versuchst es wieder. Bringt auch das
nichts, fängst du mit `docker compose down -v` von vorn an. Das löscht alles, was
schon in Hus steht.

**Portainer oder Dockge:** Leg einen Stack namens `hus` an und füg die
[Compose-Datei](https://raw.githubusercontent.com/bryggers/hus/main/docker/docker-compose.yml)
ein. Die Werte kommen in Portainer unter **Environment variables › Advanced mode**, in Dockge
unter `.env`. Die letzte Zeile brauchst du nur in Portainer. Ohne sie bricht es dort ab, weil es
keine `.env` findet:

```env
ORIGIN=http://192.168.1.20:3200
SICHERUNGEN=/srv/sicherungen/hus
ENV_DATEI=stack.env
```

Den Ordner für die Sicherungen legst du vorher an. Wie man dort sichert und aktualisiert und was
in Proxmox oder mit Podman anders ist, steht in der
[gemeinsamen Anleitung](https://github.com/bryggers/.github/blob/main/ZUSAMMEN.md#mit-portainer-oder-dockge).

**Selbst bauen** geht auch, etwa um etwas zu ändern:

```sh
git clone https://github.com/bryggers/hus quellen && docker build -t hus:lokal quellen/app
echo 'HUS_IMAGE=hus:lokal' >> .env && docker compose up -d
```

Der Entwicklungsserver aus [CLAUDE.md](../CLAUDE.md#entwickeln) ist kein Ersatz dafür: Dort ist
jeder ohne Passwort angemeldet.

## Das erste Konto

Beim ersten Öffnen fragt Hus nach Name, Benutzername und Passwort. Wer zuerst kommt, bekommt
dieses Konto, also mach es gleich nach dem Start. Danach kommt niemand mehr ohne Einladung
hinein. Weitere Personen lädst du unter **Einstellungen › Personen** ein und wählst dabei, was
sie dürfen: „Alles“ oder „Kind“, also nur Licht, Rollläden und Szenen. Der Link gilt einmal und
sieben Tage. Für ein [Tablet an der Wand](#ein-bildschirm-an-der-wand) gibt es dort ein
eigenes Konto mit der Rolle „Anzeige“.

Wer jemandem Zugang gibt oder etwas freischaltet, bestätigt es mit Face ID, seinem Passwort
oder einer neuen Anmeldung beim Anbieter. Ein entsperrtes iPhone auf dem Tisch genügt dafür
nicht.

### Face ID, Fingerabdruck und andere Passkeys

Schloss und Tor öffnet Hus nur mit einem Passkey. Er heißt in Hus so wie auf dem Gerät: Face ID am
iPhone, Touch ID am Mac und meist auch am iPad, Fingerabdruck auf Android, Windows Hello unter
Windows, sonst Passkey. In diesen Anleitungen steht dafür „Face ID“. Ob das Gerät ein Gesicht,
einen Finger, den Code oder eine PIN sehen will, ist Hus egal.

Deinen Passkey richtest du unter **Einstellungen › Konto** ein. Dafür [brauchst du HTTPS](#https).
Hast du gerade das erste Konto mit Passwort angelegt, kannst du Face ID innerhalb von zehn
Minuten einrichten, ohne das Passwort erneut einzugeben. Das gilt nur für den ersten Versuch
in derselben Sitzung unter derselben Adresse. Brichst du ab, fragt Hus beim nächsten Versuch wieder.

Der erste Passkey entsteht auf dem Gerät selbst, nicht über einen QR-Code auf einem anderen und nicht auf
einem Sicherheitsschlüssel. Kann deins das nicht, fang mit einem Telefon an, das eine
Bildschirmsperre hat. Jedem weiteren muss ein vorhandener zustimmen. Er darf dann auch auf
einem Sicherheitsschlüssel liegen, wenn der nach einer PIN oder einem Fingerabdruck fragt.

Gerät verloren? Jemand anderes setzt unter **Personen** dein Face ID zurück. Damit bist du
überall abgemeldet, auch auf dem verlorenen Gerät. Bist du allein, siehe
[Ausgesperrt?](#ausgesperrt)

Entfernst du jemanden oder machst ihn zum Kind, gelten auch die Schlüssel für Programme nicht mehr,
die er angelegt hat. Das Blatt der Person nennt sie vorher. War der für Home Assistant dabei, fragt
dort die Integration nach einem neuen.

## Home Assistant verbinden

Wähle auf „Jetzt“ den Eintrag **Erste Schritte › Mit Home Assistant verbinden**. Später findest
du die Verbindung unter **Einstellungen › Technik › Home Assistant**.

Als Adresse von Home Assistant genügt die IP-Adresse, etwa
`192.168.1.10`, auch wenn es auf demselben Rechner läuft: Mit `localhost` meint ein
Container sich selbst, und Namen auf `.local` wie `homeassistant.local` findet er nicht. Hus sieht
selbst nach, ob es dort unter 8123 antwortet oder unter 80, wie neue Installationen von Home
Assistant OS seit 2026.8, und ob mit https. Hat es ein eigenes Zertifikat, nimmst du den Namen,
auf den das ausgestellt ist. Steht ein Proxy davor, gehört dessen Adresse in Home Assistant unter
**Einstellungen › System › Netzwerk** zu den vertrauenswürdigen Proxys.

Hus braucht Home Assistant ab 2022.9, als App in Home Assistant oder mit der Integration ab
2026.12. Ausprobiert ist es mit 2026.12. Einem älteren fehlt manches, und dann fehlt es auch hier:
Etagen gibt es dort seit 2024.4, Termine und Wettervorhersage seit 2023.12, was gerade an Strom
fließt im Energie-Dashboard seit 2025.12. Zwei Wege:

- **Mit der Integration.** Wähle **Integration einrichten** oder öffne
  [Hus im Marketplace](https://my.home-assistant.io/redirect/marketplace_repository/?owner=bryggers&repository=hus-homeassistant&category=integration).
  Installiere die Integration und gib in Home Assistant die Adresse von Hus ein.
  Lass den Schlüssel leer. Öffne den Link und vergleiche die sechsstellige Zahl.
  Sie gilt fünf Minuten. Stimmen die Zahlen überein, wähle die Freigaben und
  tippe als Erwachsener in Hus auf **Erlauben**. Bestätige deine Identität.
  Falls Hus noch keinen Zugang zu Home Assistant hat, aktiviere auch
  **Rückverbindung erlauben**. Dann wählst du in Home Assistant **Nur anzeigen**
  oder **Anzeigen und steuern**. Für beides legt die Integration ein eigenes
  Systemkonto an. Mit **Später verbinden** kannst du das überspringen.

- **Von Hand.** In Home Assistant einen eigenen Benutzer ohne Administratorrechte
  anlegen, für ihn unter **Sicherheit** ein langlebiges Zugriffstoken erstellen und in
  Hus eintragen. Die Schritte stehen auch dort. Danach diesen Benutzer im Browser wieder abmelden:
  Solange noch jemand mit ihm angemeldet ist, schreibt „Was war“ nur „Hus oder Home Assistant“.

In Hus unter **Einstellungen › Technik › Freigaben** bestimmst du für jeden Zugang,
was Home Assistant von Hus erfährt. Zunächst ist nur **Hauszustand lesen** aktiv.
Damit siehst du Geräte, Räume, Maschinen und Abläufe. Du kannst Abläufe starten
und nachholen oder Rollläden bewegen, sobald du die jeweilige Aktion erlaubst.
Ein geschützter Ablauf bleibt gesperrt. Namen, Ereignisse aus dem Sicherheitsprotokoll
und Passkey-Änderungen haben je einen eigenen Schalter. Alle drei sind anfangs aus.
Änderungen wirken auch auf offene Verbindungen. Einen Zugang widerrufst du unter
**Technik › Schlüssel für Programme**.

Die Rückverbindung legt fest, was Hus in Home Assistant darf. **Nur anzeigen**
liest die Zustände aller Geräte. Hus sendet keine Dienstaufrufe. **Anzeigen und
steuern** gibt dem Konto die Rechte eines gewöhnlichen Benutzers, auch für
Schlösser und Tore. Hus selbst fragt dafür nach dem Passkey. Den Modus wechselst
du unter **Geräte & Dienste › Hus › Konfigurieren › Zugriff von Hus**. Die
Freigabe für die Rückverbindung muss dafür in Hus aktiv sein. Wenn du sie
ausschaltest, bleibt ein vorhandener Zugang bestehen. Über **Technik › Adresse und
Token** trennst du ihn. Ein manuell eingetragener Token hat die Rechte seines
Kontos. Der Token steht auch in jeder [Sicherung](#was-in-einer-sicherung-steckt).

Sobald du Hus zum ersten Mal mit Adresse und Token verbindest, siehst du dein Haus auf „Jetzt“. Unter **Erste Schritte**
führt dich „Räume ohne Etage“ zu den Zimmern, die noch keine Etage haben. Tippe auf ein Zimmer
und wähle darunter die Etage. „Grundriss zurechtrücken“ öffnet die nächste Etage, deren Plan
Hus geraten hat. Passt alles, bestätige mit „Der Grundriss stimmt so“ den ganzen Plan.

Unter **Einstellungen › Technik** legst du für alle fest, was Hus schalten darf. Aufschließen und Tor öffnen, Heizung, Fernseher und HomePods
lassen sich einzeln auf „nur zeigen“ stellen. Für Kameras, Schalter, Beregnung und Saugroboter gibt es eine gemeinsame Einstellung.

Für die Fernbedienung und [HomePods](einrichtung.md#homepods) braucht Home Assistant die Integration „Apple TV“, für die
Stromkurve ein eingerichtetes Energie-Dashboard mit Leistungssensoren. Andere Fernseher schaltet Hus nur an und aus.
Einen LG oder Samsung kann Home Assistant erst einschalten, wenn dort eine Automation mit dem Auslöser „Sobald das
Gerät zum Einschalten aufgefordert wird“ ihn weckt. Bis dahin hat er in Hus keinen Knopf, solange er aus ist.

In der Fernbedienung stehen die Apps mit ihrem Namen. Mit `APP_BILDER=an` in der `.env` holt Hus ihre
Bilder bei Apple, sie gehören den Anbietern der Apps. Gefragt werden `itunes.apple.com`,
`apps.apple.com` und `mzstatic.com`, für jedes Bild etwa einmal im Monat, für Apps ohne Bild jeden Tag.
Apple erfährt dabei, um welche Apps es geht und welches Land in Home Assistant steht.

Danach siehst du nach, [ob „Alles zu“ stimmt](#damit-alles-zu-stimmt). Räume, Namen und Abläufe
richtest du [in der App ein](einrichtung.md).

## Damit „Alles zu“ stimmt

Von einer Tür weiß Hus nur, was Home Assistant über sie sagt. Bevor du dich auf „Alles zu“
verlässt, such in den Einstellungen nach **Türen durchgehen**. Dort steht alles beieinander, vorn
das, wobei Hus nicht sicher ist: Kontakte, denen die Geräteklasse fehlt, Türen, die wohl nur ins
Nebenzimmer führen, welcher Antrieb ein Tor ist und welche Tür zu welchem Schloss gehört.

Geh danach einmal durchs Haus: jede Tür, jedes Fenster und jedes Tor aufmachen und in Hus unter
**Türen** nachsehen. Was dort nicht als offen erscheint, fehlt auch in „Alles zu“. Meist liegt es
an der Klasse oder an der Batterie.

**Hängt ein Rollladen vor einer Tür?** Wähle unter **Türen durchgehen › Rollläden** den
Kontakt dieser Tür. Öffne sie zur Probe. Im Raum muss jetzt am Rollladen „offen“ stehen.
Dann lässt Hus ihn oben, auch wenn du alle zusammen schließt. Ohne Zuordnung kann der
Rollladen dich aussperren. Für Skripte und Automationen in Home Assistant brauchst du
[einen eigenen Schutz](einrichtung.md#türen-zuordnen).

**Die Geräteklasse fehlt oder ist falsch.** An ihr erkennt Hus, was etwas ist. Ein Garagentor an
Shelly, ESPHome, Tasmota oder MQTT nennt sich oft Rollladen oder gar nichts, Kontakte aus KNX und
MQTT haben oft keine Klasse. Setzen lässt sie sich in Home Assistant unter **Einstellungen ›
Geräte & Dienste › Entitäten**: die Entität öffnen, in ihre Einstellungen gehen und bei **Anzeigen
als** wählen, was sie ist. Hus merkt es nach ein paar Sekunden. Was welche Klasse bedeutet, und
was Hus ohne sie annimmt, steht in [einrichtung.md](einrichtung.md#was-als-tür-tor-und-fenster-zählt).

**Ein Kontakt meldet sich nicht mehr.** Nach drei Tagen warnt Hus auf „Jetzt“ und unter
„Türen“. Ein altes „zu“ reicht dann für „Alles zu“ nicht mehr. Öffne und schließe die Tür
einmal. Bleibt die Warnung, prüfe die Batterie und die Verbindung zu Home Assistant.

Manche Kontakte senden nur beim Öffnen und Schließen. Wähle dann im Raum unter
**Bearbeiten** den Kontakt und stell **Ohne Meldung warnen** auf „nie“ oder eine längere Frist.

Hus kann nur warnen, wenn Home Assistant die Zeit der letzten Meldung kennt. Eine Tür
kann wochenlang zu sein und der Kontakt sendet trotzdem jeden Tag. Umgekehrt kann
Home Assistant beim Neustart einen alten Stand neu melden.
Schalte deshalb nach Möglichkeit die Prüfung der Verfügbarkeit ein.

- **Zigbee2MQTT** prüft die Verfügbarkeit ab Werk nicht.
  In seine `configuration.yaml` kommen diese Zeilen, danach startest du es neu. Ein Kontakt gilt
  dann nach 25 Stunden ohne Lebenszeichen als nicht verfügbar.

  ```yaml
  availability:
    enabled: true
  ```
- **Bei allem anderen** hilft die Probe: einem Kontakt die Batterie herausnehmen und nach zwei Tagen
  nachsehen, ob er in Home Assistant „Nicht verfügbar“ heißt. Steht er immer noch auf „zu“, behalte
  dort die Batteriestände im Blick. [Pleje](https://github.com/bryggers/pleje) erinnert daran.

Was du in Hus ausblendest, zählt nicht mit und meldet sich nicht. Nur die Tür an einem Schloss gilt trotzdem.

## Welche Browser gehen

| | ab | daran hängt es |
|---|---|---|
| iPhone und iPad | iOS 16.4 | Ältere kennen in Suchmustern den Blick zurück nicht (`(?<=…)`). Er steckt in einem Skript, das jede Seite lädt, und daran scheitern alle |
| Safari am Mac | 16.4 | dasselbe |
| Chrome, Edge und andere auf dieser Grundlage | 111 | `color-mix()` in den Farben, dazu `toSorted()` (110) |
| Firefox | 121 | `:has()`: Daran hängt, welche Zeile gedrückt und welches Feld gewählt ist |

Abgelesen ist das am gebauten Code, an Skripten und Stilen. Einzelnes, etwa das Schieben zwischen
den Seiten, können erst neuere. Auf iPhone und iPad hilft kein anderer Browser, dort benutzen alle den
von Apple. iPad Air 2, iPad mini 4 und iPhone 7 bekommen iOS 16 nicht mehr. Ein Android-Tablet braucht
mindestens Android 7, davor ist bei Chrome 106 Schluss.

In einem zu alten Browser stünde „Alles zu“ noch da, wenn längst etwas offen ist. Hus verdeckt
deshalb nach fünfzehn Sekunden alles und sagt „Hus läuft hier nicht“. Nur die
[Ansicht für die Wand](#ein-bildschirm-an-der-wand) lädt sich dort stattdessen jede Minute neu. Es
kann aber sein, dass darauf nicht alles an seinem Platz sitzt.

## HTTPS

Schloss und Tor öffnen, die Mitteilungen und die App auf dem Home-Bildschirm brauchen HTTPS, das
wollen die Browser so. Ohne geht alles andere, auch abschließen, solange das Schloss meldet, ob es zu ist. `ORIGIN` ist dann die Adresse
mit `https://`. Ein Passkey gilt nur für die Adresse, unter der er angelegt wurde: Zieht Hus um,
richtet ihn jede Person neu ein. Such dir also gleich einen Namen aus, der bleibt.

**Ohne eigene Domain** geht es mit [Tailscale](https://tailscale.com/download) auf dem Rechner und
auf den Telefonen. Schalte in dessen Verwaltung unter **DNS** MagicDNS und HTTPS-Zertifikate ein,
und unter **Machines** für den Rechner „Disable key expiry“, sonst fällt er nach 180 Tagen aus
dem Netz. Dann auf dem Rechner:

```sh
sudo tailscale serve --bg http://127.0.0.1:3200
sudo tailscale serve status
```

Der zweite Befehl nennt die Adresse, etwa `https://haus.tail1234.ts.net`. Sie kommt als `ORIGIN` in
die `.env`, dazu die beiden Zeilen, die gleich noch kommen. Belegt schon etwas anderes auf dem
Rechner Port 443, bekommt Hus [ein eigenes Gerät im Tailnet](../docker/beispiele/tailscale/LIESMICH.md).

**Mit einem Reverse-Proxy** (Caddy, Nginx Proxy Manager, Traefik) genügt bei Caddy:

```
hus.example.net {
	reverse_proxy 127.0.0.1:3200
}
```

**Zwei Zeilen in der `.env`,** wenn Proxy oder Tailscale davorsteht:

```sh
ADDRESS_HEADER=x-forwarded-for
HUS_PORT=127.0.0.1:3200
```

Ohne die erste sieht Hus nur die Adresse des Proxys, und zwanzig falsche Passwörter von einem
Gerät sperren die Anmeldung für alle. Ohne die zweite bleibt der Port im ganzen Heimnetz offen:
Dort ginge es am Proxy vorbei, unverschlüsselt, und wer eine Adresse erfindet, umgeht die Bremse.
Ohne Proxy lässt du beide weg. Stehen zwei Proxys hintereinander, zusätzlich `XFF_DEPTH=2`.
Läuft der Proxy auf einem anderen Rechner, bleibt der Port offen.

**Die Integration in Home Assistant** braucht danach die Adresse mit `https://`, denn unter der
alten antwortet Hus nur noch auf dem Rechner selbst. Kennt Home Assistant den Namen nicht, etwa
einen aus dem Tailnet, steht in der
[Anleitung für Tailscale](../docker/beispiele/tailscale/LIESMICH.md#mit-home-assistant-verbinden),
wie es trotzdem geht.

**Proxy in einem Container:** Er leitet an `http://hus:3000` weiter und braucht dafür
das Docker-Netz von Hus. Das kommt in seine Compose-Datei, bei Caddy so:

```yaml
services:
  caddy:
    networks: [default, hus_default]
networks:
  hus_default:
    external: true
```

Die Zeile mit `HUS_PORT` bleibt auch dann stehen.

**Nur im Heimnetz:** Zeigt der Name auf eine Adresse wie `192.168.1.20`, bekommt
Caddy das Zertifikat nur über die
[DNS-Challenge](https://caddyserver.com/docs/automatic-https#dns-challenge),
denn von außen ist der Rechner nicht zu erreichen. Eine FRITZ!Box verwirft
solche Namen ab Werk, und im WLAN findet kein Gerät Hus. Trag den ganzen Namen
dort unter **Heimnetz › Netzwerk › Netzwerkeinstellungen** beim
DNS-Rebind-Schutz als Ausnahme ein. Je nach FRITZ!OS steckt der hinter „weitere
Einstellungen“ oder „Erweiterte Netzwerkeinstellungen ändern“.

## Mitteilungen

Hus meldet sich,

- **wenn Spülmaschine, Waschmaschine oder Trockner fertig sind.** Wähle unter [Einstellungen › Maschinen](einrichtung.md#maschinen)
  den Status der Maschine oder die Leistung der Steckdose.
- **wenn es klingelt oder eine Kamera eine Person sieht**, die Kamera [nicht immer](einrichtung.md#klingel-und-kamera). Den Taster und den Personensensor wählst du unter [Einstellungen › Klingel und Kamera](einrichtung.md#klingel-und-kamera).
- **wenn eine Tür oder ein Fenster aufgeht, während niemand zu Hause ist.** Dafür braucht Home Assistant
  Personen, deren Ort bekannt ist. Tore und Fenster mit Antrieb melden sich nicht.
- **wenn eine Pumpe Hilfe braucht,** die an einem Schalter hängt: wenn sie sich selbst abschaltet oder zu lange läuft
  ([Einstellungen › Maschinen › Gartenpumpe](einrichtung.md#maschinen)).
- **wenn eine Heizung an- oder ausgeht.** Dafür trägst du einen [Sensor am Thermostat](einrichtung.md#geraete) ein.

Jede Person schaltet es auf ihrem Gerät selbst ein, unter **Einstellungen › Konto**, und wählt dort, was
sich meldet und wann Nachtruhe ist. Eine Probe zeigt, ob es klappt.

- **iPhone und iPad:** in Safari **Teilen › Zum Home-Bildschirm**, Hus von dort öffnen und dann
  einschalten. In Safari selbst lässt iOS keine Mitteilungen zu.
- **Mac, Windows, Android:** im Browser, dort auch ohne Installation.
- **In Home Assistant** gibt es keine. Dafür Hus direkt über seine eigene Adresse öffnen.

Sie gehen vom Server über den Dienst des Browsers (Apple, Google, Mozilla) ans Gerät. Hus braucht
dafür nur HTTPS nach draußen und muss selbst nicht aus dem Internet erreichbar sein. Lesen können
diese Dienste nichts, der Inhalt ist verschlüsselt. Meldet sich jemand auf einem Gerät ab oder
wird abgemeldet, enden dort auch die Mitteilungen.

Die Schlüssel dafür entstehen beim ersten Start. Mit einer eigenen Compose-Datei ohne das Volume
`geheim` erzeugt man sie mit `npx web-push generate-vapid-keys` und trägt sie in die `.env` ein:

```sh
VAPID_PUBLIC_KEY=…
VAPID_PRIVATE_KEY=…
VAPID_SUBJECT=mailto:anna@example.net
```

Die letzte Zeile ist ein Kontakt für den Push-Dienst, eine E-Mail-Adresse oder eine Adresse mit
https. Fehlt sie oder gibt es sie nur zu Hause, wie `https://nas.local`, nennt Hus die Projektseite.
Mit neuen Schlüsseln muss jedes Gerät die Mitteilungen neu einschalten.

## Anmeldung über OpenID Connect

Geht mit jedem Anbieter (Authentik, Authelia, Keycloak, Pocket ID). Einrichten unter
**Einstellungen › Technik**, „Über einen Anbieter“:

1. Beim Anbieter eine Anwendung für Hus anlegen. Die Rückruf-Adresse steht in Hus zum
   Kopieren, etwa `https://hus.example.net/anmelden/rueckruf`. Erlaube ihr die Scopes `openid`,
   `profile`, `email` und `offline_access`, für Gruppen auch `groups`.
2. Adresse, Client-ID und Client-Secret in Hus eintragen. **Sichern** fragt den Anbieter
   und übernimmt es nur, wenn er antwortet und sie stimmen.
3. Dein Konto verbinden. Erst danach lässt sich die Anmeldung mit Passwort ausschalten.

Erlaubt er Hus `offline_access` oder `groups` nicht, geht die Anmeldung trotzdem. Ohne
`offline_access` gleicht Hus Name, Gruppen und Bild nur beim Anmelden ab.

Dort steht auch, wer ohne Einladung ein Konto bekommt: niemand, bestimmte Gruppen oder
Adressen, oder alle, die der Anbieter durchlässt. Sie dürfen alles, außer sie gehören zu
einer Gruppe für Kinder. Dafür muss der Anbieter die Gruppen nennen (`groups`). Tut er das
nicht, fangen neue Leute als Kind an, und im Log steht warum. Ändern lässt sich das unter
**Personen**.

Wer sich nur über den Anbieter anmeldet, bestätigt Heikles auch dort. Dafür muss er im
ID-Token sagen, wann das war (`auth_time`), wie Authentik, Keycloak und Authelia. Kann er
das nicht, richtet jede Person als Erstes Face ID ein.

**Wer beim Anbieter gesperrt wird** oder aus der Gruppe fällt, bleibt in Hus angemeldet und schaltet
weiter, auch Schloss und Tor. Sofort beendet das nur **Entfernen** unter **Einstellungen ›
Personen**. Umgekehrt gilt **Abmelden** nur für Hus: Beim Anbieter bleibst du angemeldet, und wer
Hus auf diesem Gerät wieder öffnet, ist je nach Anbieter ohne Passwort als du drin.

Wer das lieber in der `.env` hat, nimmt diese Variablen. Was in den Einstellungen steht,
geht vor. Enthält ein Wert `$` oder ein Leerzeichen mit `#`, setzt du ihn in einfache
Anführungszeichen, sonst kommt er gekürzt an.

```sh
OIDC_ISSUER=https://auth.example.net/application/o/hus/
OIDC_CLIENT_ID=hus
OIDC_CLIENT_SECRET=…
OIDC_NAME=Mein SSO
```

Damit ist die Anmeldung mit Passwort aus, `LOKALE_KONTEN=an` lässt beides zu. Wer sich
ohne Einladung anmelden darf, regeln `OIDC_GRUPPEN`, `OIDC_EMAILS` oder
`OIDC_ANMELDUNG=alle`. Wer in einer Gruppe aus `OIDC_GRUPPEN_KIND` ist, fängt als Kind an. In einem
leeren Hus legt die erste Anmeldung das erste Konto an, auch ohne passende Gruppe. Das muss jemand Erwachsenes sein: Wer als Kind anfinge oder für einen Bildschirm an der Wand steht, wird abgewiesen. Gibt es
schon Konten mit Passwort, ordnet Hus sie auf diesem Weg niemandem zu: Lass `LOKALE_KONTEN=an`
stehen, bis jede Person ihres unter **Einstellungen › Konto** verbunden hat.

**Wer die [Pflege aus Pleje](einrichtung.md#pflege-aus-pleje) sieht,** regelt `OIDC_GRUPPEN_PFLEGE`. Ohne Angabe sind es alle Erwachsenen, mit einer Gruppe nur, wer beim
Anbieter dazugehört. Hus sieht bei jeder Anmeldung nach und danach einmal am Tag. Wer dazukommt oder geht, muss sich also nicht neu anmelden, solange der Anbieter
Refresh-Tokens vergibt (`offline_access`). Weiß Hus nicht, zu welchen Gruppen jemand gehört, zeigt es die Pflege nicht. Manche Anbieter nennen Gruppen nur, wenn man
eigens danach fragt, etwa Authelia. Dort meldet sich nach dem Eintragen jeder einmal neu an.

## Gäste

Wer nur zu Besuch in Hus sein soll, etwa Großeltern oder jemand zum Blumengießen, kommt beim Anbieter in eine eigene Gruppe, und die in die `.env`: `OIDC_GRUPPEN_GAST=haus-gaeste`.
Ein Gast fängt als Kind an und kommt nur herein, solange der Gäste-Modus an ist: ein Schalter aus Home Assistant, der in Hus den Zweck `gaeste` hat ([einrichtung.md](einrichtung.md)).
Sonst sieht er nur, dass Hus gerade zu ist, und bekommt keine Mitteilungen. Geht der Schalter aus, ist er sofort draußen, angemeldet bleibt er. Fehlt der Schalter oder bricht die Verbindung zu Home Assistant ab, bleibt Hus für Gäste zu, bis der Schalter wieder „an“ meldet.

## Ein Bildschirm an der Wand

Gib jedem Tablet und jedem Monitor ein eigenes Konto mit der Rolle „Anzeige“. Dann kannst du auf dem Handy
für jedes Gerät eine [Ansicht](oberflaeche.md#an-der-wand) wählen. Kameras, Schlösser und private Termine
bleiben verborgen. Anfangs kann niemand am Bildschirm etwas schalten oder sehen, wer unterwegs ist.

**Melde dich auf dem Tablet nie mit deinem eigenen Konto an.** Wer davorsteht, hätte damit
deine Rechte. Nutze einen eigenen Browser ohne gespeicherte Anmeldungen anderer Personen.

### Mit einem Code vom Bildschirm

1. Öffne auf dem Handy **Einstellungen › Bildschirme › Bildschirm verbinden**. Dafür brauchst du die Rolle „Alles“.
   Läuft Hus als App in Home Assistant, trage in deren Optionen unter `origin` die eigene Adresse von Hus ein.
2. Öffne die angezeigte Adresse auf dem Tablet. Sie endet auf `/anmelden/bildschirm`. Lass diese Seite geöffnet.
3. Gib die acht Ziffern innerhalb von fünf Minuten am Handy ein. Gib dem Bildschirm einen Namen und bestätige.
   Das Tablet öffnet von selbst die Wandansicht. Auf dem Handy kannst du gleich [auswählen, was es zeigt](einrichtung.md#nur-für-einen-bildschirm-an-der-wand).
4. Lege `/wand` an deiner Hus-Adresse als Startseite fest. Nutze auf einem iPad denselben Browser wie beim Verbinden.

Nach der Bestätigung hat der Browser eine Minute, um die Sitzung abzuholen. War das Tablet so lange offline
oder hat es seine Cookies verloren, entferne das alte Konto unter **Einstellungen › Personen** und verbinde das
Tablet neu. Ein Konto ohne Passwort oder Anbieter lässt sich nur mit einem neuen Code ersetzen.

### Mit Passwort

1. Öffne auf deinem Gerät **Einstellungen › Personen › Bildschirm an der Wand** und bestätige
   die Einladung. Das geht mit der Rolle „Alles“. Fehlt die Auswahl, prüfe unter
   **Einstellungen › Technik**, ob **Mit Passwort** an ist. In Home Assistant braucht Hus
   außerdem eine eigene Adresse in der Option `origin`.
2. Öffne den Link auf dem Tablet. Er gilt einmal und sieben Tage lang. Gib dem Bildschirm
   einen Namen, einen eigenen Benutzernamen und ein eigenes Passwort mit mindestens zehn
   Zeichen. Tippe auf **Bildschirm einrichten**. Hus öffnet die Wandansicht.
3. Lege `https://hus.example.net/wand` mit deiner Hus-Adresse als Startseite fest. Verliert
   das Tablet die Sitzung, melde es mit seinem Benutzernamen und Passwort wieder an.

Unter **Einstellungen › Personen** kannst du eine offene Einladung zurückziehen. Ist das
Konto schon angelegt, tippe auf den Bildschirm und dann auf **Aus Hus entfernen**. Damit enden
seine Sitzungen und das Passwort gilt nicht mehr. Die Rolle „Anzeige“ bleibt auch beim
Zurückholen fest.

### Über einen Anbieter

1. Beim Anbieter ein Konto für den Bildschirm anlegen, in einer eigenen Gruppe, und diese Gruppe zu Hus zulassen.
2. Trage `OIDC_GRUPPEN_ANZEIGE=haus-anzeigen` in die `.env` ein, bevor sich der Bildschirm
   zum ersten Mal anmeldet. Sonst legt Hus für ihn das Konto einer Person an.
3. Den Browser im Vollbild auf `https://hus.example.net/wand` starten und einmal anmelden.

### Angemeldet bleiben

Bei allen Anmeldearten gilt die Sitzung 90 Tage und verlängert sich bei Benutzung von selbst.
Nach einer [zurückgespielten Sicherung](#eine-sicherung-zurückspielen) ist eine neue Anmeldung
nötig. Mit Authentik geht das auch ohne Tastatur. Ein eigener Flow erkennt das Gerät an seiner
festen Adresse.

- Ein Flow `bildschirm`, Authentifizierung „Keine Anforderung“, mit einer einzigen Stufe zum Anmelden (User Login), Sitzung eine Stunde. Als Bezeichnung nicht
  „Authentifizierung“ nehmen, sondern „Stage Konfiguration“: Hat die Marke keinen eigenen Anmelde-Flow, nimmt Authentik sonst den ersten im Alphabet, für alle.
- An die Bindung dieser Stufe eine Ausdrucksrichtlinie. An der Bindung nur „Evaluierung beim Ausführen der Stage“ anhaken, nicht „Prüfen, wenn der
  Flow geplant wird“:

  ```python
  if str(ak_client_ip) != "100.64.0.7" or request.user.username == "bildschirm":
      return False
  context["flow_plan"].context["pending_user"] = ak_user_by(username="bildschirm")
  return True
  ```

- In die `.env`: `OIDC_ANZEIGE_FLOW=https://auth.example.net/if/flow/bildschirm/`

Hus schickt nur Anmeldungen für `/wand` dorthin. Kommt jemand von einer anderen Adresse, überspringt Authentik die Stufe, und es geht weiter wie sonst.

**Damit meldet sich an, wer von dieser Adresse kommt, ohne Passwort.** Sie muss also wirklich fest sein, etwa im Tailnet, und niemand darf sie vortäuschen: Authentik darf nur
über einen Proxy erreichbar sein, der `X-Forwarded-For` selbst setzt und nichts Mitgebrachtes durchlässt. Das Konto sollte nicht mehr dürfen als diese eine Seite.

Hängt der Browser trotzdem einmal fest, etwa auf einer Fehlerseite des Anbieters, hilft ein kleines Programm daneben, das ihn neu startet. Läuft die Ansicht, heißt das Fenster
„Hus an der Wand, 14:32“, und die Zeit ändert sich jede Minute.

## Ausgesperrt?

**Passwort vergessen:** Jemand anderes erzeugt unter **Einstellungen › Personen** einen Link
für ein neues. Nach fünf falschen Passwörtern ist auf dem Gerät 15 Minuten Pause, danach jedes Mal
doppelt so lang. Andere Geräte sperrt das nicht, und ein neues Passwort über einen Link hebt es auf.

**Der Anbieter antwortet nicht mehr:** `LOKALE_KONTEN=an` in die `.env`, `docker compose up -d`,
und die Anmeldung mit Passwort geht wieder, egal was in den Einstellungen steht.

**Sonst ist niemand da,** oder du hattest nie ein Passwort: am Server, neben der Compose-Datei.
In Portainer und Dockge kommt der Teil ab `node` in die Konsole des Containers `hus-hus-1`.

```sh
docker compose exec hus node --experimental-strip-types werkzeuge/konto.ts anna
```

Das beendet alle Sitzungen der Person, entfernt ihr Face ID und gibt einen Link für ein neues
Passwort aus, eine Stunde gültig. Gibt es den Namen nicht, steht da, welche es gibt.

## Eigene Zertifizierungsstelle

Kommen die Zertifikate im Haus aus einer eigenen Stelle, etwa von Caddy mit `tls internal`,
kennt Hus sie nicht und erreicht nichts, was dahinter liegt, weder Home Assistant noch den
Anbieter für die Anmeldung. Lege ihr Stammzertifikat als `ca.crt` neben die Compose-Datei (bei
Caddy liegt es unter `/data/caddy/pki/authorities/local/root.crt`) und führe dort aus:

```sh
chmod 644 ca.crt
docker compose cp ca.crt hus:/geheim/ca.crt
printf '\nNODE_EXTRA_CA_CERTS=/geheim/ca.crt\n' >> .env
docker compose up -d
```

Beim Zurückspielen einer Sicherung kommt `ca.crt` nicht mit. Auf einem neuen Rechner und nach
`docker compose down -v` wiederholst du die zweite Zeile, sobald Hus läuft, und startest es mit
`docker compose restart hus` neu.

## Alle Einstellungen

Stehen mit Erklärung in [app/src/env.ts](../app/src/env.ts) und als Vorlage in
[app/.env.example](../app/.env.example). Pflicht ist keine: `DATABASE_URL`
baut der Container aus dem erzeugten Passwort. Uhrzeiten richten sich nach der Zeitzone aus Home
Assistant, nur die nächtliche Sicherung nach Berlin. `TZ` geht überall vor.

`VM_URL` nimmt die Stromkurven aus VictoriaMetrics, wenn Home Assistant über seine
InfluxDB-Integration dorthin schreibt. Zahlen über Hus selbst gibt es unter `/metrics`
oder mit `METRIK_URL`, siehe [monitoring.md](monitoring.md).

## Aktualisieren

Im Ordner mit der `docker-compose.yml`:

```sh
docker compose run --rm sicherung jetzt &&
docker compose pull && docker compose up -d
```

Scheitert die Sicherung, bleibt es bei der alten Fassung. Mit eigener Datenbank
sicherst du dort und lässt die erste Zeile weg. Was neu ist, steht bei den
[Fassungen](https://github.com/bryggers/hus/releases).

Die Datenbank passt Hus beim Start selbst an. Zurück auf die alte Fassung geht
es nur mit der Sicherung von vorher: die alte Nummer in die `.env`, etwa
`HUS_IMAGE=ghcr.io/bryggers/hus:0.20.0`, dann
[zurückspielen](#eine-sicherung-zurückspielen). Solange die Zeile dasteht, bleibt es bei dieser
Fassung, auch beim Aktualisieren. Willst du wieder die neueste, nimmst du sie vorher heraus.

Das alte Abbild bleibt liegen, etwa 70 MB. `docker image prune -f` löscht es,
zusammen mit solchen Resten anderer Dienste auf dem Rechner. Mit einer festen
Nummer in der `.env` löschst du das alte mit
`docker image rm ghcr.io/bryggers/hus:0.20.0`.

### Von neuen Fassungen erfahren

Hus sieht nicht selbst nach, ob es etwas Neues gibt. Mit einem Konto bei GitHub bekommst du Bescheid: auf
der [Projektseite](https://github.com/bryggers/hus) oben **Watch › Custom › Releases** ankreuzen.
„Security alerts“ allein genügt nicht. Ohne Konto geht es in einem Feedreader mit
`https://github.com/bryggers/hus/releases.atom`. Die App für Home Assistant bietet neue Fassungen dort von
selbst an.

Schließt eine Fassung eine Sicherheitslücke, steht das bei ihr ganz oben. Spiel sie dann bald ein, denn Hus
öffnet Schloss und Tor. Steht in der `.env` eine feste Nummer, trägst du dafür die neue ein.

### Die Compose-Datei erneuern

In ihr steckt die nächtliche Sicherung, und das Aktualisieren ändert sie nicht. Nötig ist es nur,
wenn es bei einer Fassung dabeisteht. Eigene Änderungen an ihr kommen vorher in die `.env` oder in
eine `docker-compose.override.yml`. Dann im Ordner mit der `docker-compose.yml`:

```sh
{ test -e docker-compose.yml.vorher || cp docker-compose.yml docker-compose.yml.vorher; } &&
curl -fsSLO https://raw.githubusercontent.com/bryggers/hus/main/docker/docker-compose.yml &&
docker compose up -d
```

Die alte Datei liegt danach als `docker-compose.yml.vorher` daneben. Fehlt dir etwas Eigenes, steht
es dort. Läuft alles, löschst du sie, damit beim nächsten Mal wieder die richtige dort liegt.

## Sicherung

Mit der Standarddatei läuft ein dritter Dienst. Er sichert jede Nacht nach 3 Uhr
die mitgelieferte Datenbank und das Volume `geheim` in den Ordner `sicherungen`.
3 Uhr gilt in Berlin. Woanders trägst du deine Zeitzone in die `.env` ein, etwa
`TZ=America/New_York`. War der Rechner da aus, holt er es kurz nach dem Einschalten
nach. Er prüft jede Sicherung und löscht danach, was 30 Tage alt ist. Die sieben
jüngsten bleiben immer.
Von Hand, etwa vor einem Update, geht es mit
`docker compose run --rm sicherung jetzt`. Die Meldungen stehen in
`docker compose logs sicherung`. Ist die Platte voll, steht auch dort nichts.
Sieh deshalb ab und zu mit `ls sicherungen` nach, ob es einen Stand von heute gibt.

Ein anderer, eigener Ordner, etwa auf einer zweiten Platte, steht in der `.env`:
`SICHERUNGEN=/mnt/platte/hus`. Leg ihn vorher selbst an, sonst gehört er root. Er
ist dann überall gemeint, wo hier `sicherungen` steht. Die Platte muss eingehängt
sein, bevor Docker startet, sonst landet alles ohne Meldung auf der Systemplatte.
`findmnt -T /mnt/platte/hus` zeigt, wo es wirklich liegt. Auf einer Freigabe mit
Samba geht es genauso, mit NFS nur, wenn root dort schreiben darf
(`no_root_squash`). Probier es gleich mit `docker compose run --rm sicherung jetzt`.

Fällt mitten im Sichern der Strom aus, bleibt ein Ordner `.teil-…` liegen, den nur
`ls -A sicherungen` zeigt. Läuft gerade keine Sicherung, löscht ihn
`rm -rf sicherungen/.teil-*`.

Räume, Namen und Abläufe allein lassen sich unter **Einstellungen › Technik** als Datei sichern und
in ein anderes Hus laden, wenn Hus nicht startet [auf der Kommandozeile](einrichtung.md#ohne-laufendes-hus).
Zugangsdaten stehen nicht darin.

### Was in einer Sicherung steckt

**Behandle sie wie einen Hausschlüssel.** Der Token von Home Assistant steht im Klartext darin.
Wer ihn hat und dein Home Assistant erreicht, schließt damit auf und öffnet das Tor, ohne Face ID
und ohne dass es im Protokoll von Hus steht. Dazu kommen das Client-Secret für OpenID Connect, die
Schlüssel für Mitteilungen, dein Grundriss und wer in den letzten 90 Tagen wann geöffnet hat. Von
Passwörtern steht nur der Hash da.

Lesen darf die Dateien nur, wem der Ordner `sicherungen` gehört. Hat Docker ihn angelegt, ist das
root. Dann führst du hier einmal `sudo chown -R "$USER" sicherungen` aus, das gilt auch für die
nächsten. Auf FAT, exFAT, NTFS und Netzfreigaben hilft das nicht: Dort liest sie, wer die Platte
oder Freigabe öffnen darf.

Kopiere `sicherungen/`, deine `.env` und die Compose-Dateien, auch eine
`docker-compose.override.yml`, regelmäßig **verschlüsselt** auf einen anderen Rechner, nie offen in
eine Cloud. Auf eine zweite Platte geht es im Ordner der App mit
`cp -rf sicherungen .env docker-compose*.yml /mnt/kopie/hus/`, auch jedes weitere Mal. Den
Zielordner legst du vorher an. Für eine externe Datenbank brauchst du eine eigene Sicherung.

### Eine Sicherung ist abhandengekommen

Eine Platte ist weg, oder jemand Fremdes konnte in den Ordner sehen. Zuerst der Token, alles andere
hat Zeit:

1. **Hat die Integration den Zugang eingerichtet,** trennst du in Hus unter **Einstellungen › Technik ›
   Adresse und Token** die Verbindung. Dann wählst du in Home Assistant bei der Integration Hus
   **Konfigurieren** und **Hus mit Home Assistant verbinden**. Dabei entsteht ein neuer Benutzer, und
   der alte verschwindet samt Token. Das Trennen allein genügt nicht, bis dahin gilt er weiter.

   **Hast du den Token selbst angelegt,** löschst du in Home Assistant unter **Einstellungen ›
   Personen › Benutzer** den Benutzer für Hus, legst ihn neu an und trägst den neuen Token in Hus ein.
   War es dein eigenes Konto, löschst du in deinem Profil unter **Sicherheit** nur den Token.
2. Mit OpenID Connect erzeugst du beim Anbieter ein neues Client-Secret und trägst es in Hus ein.
   Dann nützen auch die Anmeldungen nichts mehr, die in der Sicherung stehen.
3. Wer sich mit Passwort anmeldet, setzt sich unter **Einstellungen › Konto** ein neues. Ein kurzes
   ließe sich aus dem Hash erraten.
4. Neue Schlüssel für Mitteilungen, sonst könnte jemand euren Geräten welche schicken:
   `docker compose exec hus rm /geheim/vapid.json && docker compose restart hus`. Danach schaltet jede
   Person sie auf ihren Geräten wieder ein.

Zum Schluss sicherst du neu. In den älteren Ständen steht noch der alte Token, und mit ihm fände Hus
Home Assistant nach dem Zurückspielen nicht mehr.

### Eine Sicherung zurückspielen

`ls sicherungen` zeigt, was es gibt. Hinter `zurueck` kommt, was hinter `hus-`
steht. Die zweite Sicherung eines Tages, etwa die vor einem Update, trägt auch die
Uhrzeit. Auf **demselben Rechner**:

```sh
docker compose run --rm sicherung zurueck 2027-01-15-0915 ersetzen &&
docker compose up -d --force-recreate
```

Mit `ersetzen` sichert der erste Befehl zuerst, was jetzt da steht. Der alte Stand
kommt erst an dessen Stelle, wenn er ganz eingespielt ist. Was jemand in diesen Sekunden
einträgt, geht verloren. Es braucht Platz für eine weitere Sicherung und für die
Datenbank ein zweites Mal. Fällt dabei der Strom aus, führst du beide Befehle noch
einmal aus.

**Danach meldet sich jeder einmal neu an,** auch der Bildschirm an der Wand, und offene Einladungen
gelten nicht mehr. Sonst käme ein Handy wieder herein, das seitdem jemand gesperrt hat. Personen,
Passwörter, Face ID und Schlüssel sind aber wieder die von damals. Wen du seitdem entfernt hast, den
entfernst du noch einmal. War ein Gerät verloren, setzt du Face ID dieser Person noch einmal zurück,
dann bekommt es auch keine Mitteilungen mehr. Sagt Hus, dass Home Assistant den Token nicht kennt,
verbindest du es neu.

Passt alles, sicherst du gleich noch einmal mit `docker compose run --rm sicherung jetzt`.
Sonst ist der jüngste Stand bis zur Nacht der, den du gerade verworfen hast.

**Startet die Datenbank nicht mehr, oder scheitert schon das Sichern,** gib ihr nach einem
Stromausfall zuerst ein paar Minuten, und sieh mit `df -h` nach, ob die Platte voll ist.
Dann machst du Platz, etwa mit `docker image prune -f`, und versuchst es noch einmal.
Hilft beides nicht, prüfst du die Sicherung, die du haben willst:

```sh
(cd sicherungen/hus-2027-01-15-0915 && sha256sum -c SHA256SUMS)
```

Steht hinter jeder Datei `OK`, löschst du die Datenbank mit `docker compose down -v` und
führst die beiden Befehle noch einmal aus. Alles, was seit dieser Sicherung dazukam, ist
dann weg. Der Ordner `sicherungen` bleibt liegen. Ein eigenes
[`ca.crt`](#eigene-zertifizierungsstelle) legst du danach wieder hinein.

### Eine Sicherung prüfen

Ohne `ersetzen` liest `docker compose run --rm sicherung zurueck 2027-01-15-0915`
den ganzen Stand und meldet, ob er in Ordnung oder beschädigt ist. Solange hier
Daten stehen, ändert der Befehl nichts.

**Probier sie nicht in einem zweiten Ordner auf demselben Rechner aus.** Der Name
`hus` steht fest in der Compose-Datei, deshalb gehört auch der zweite Ordner zu
deinem laufenden Hus: `docker compose up -d` übernimmt dort die echte Datenbank,
`docker compose down -v` löscht sie. Ein zweites, eigenes Hus braucht vor dem
ersten Start in seiner `.env` `COMPOSE_PROJECT_NAME=hus-zwei`, einen anderen Port,
etwa `HUS_PORT=3299`, und das passende `ORIGIN`. Steht dort `SICHERUNGEN`, nimmt
es einen anderen Ordner, sonst sichert nachts nur eins von beiden.

Aus der Sicherung hat auch das zweite den Token und schaltet dein echtes Haus, außer mit
`SCHALTEN=aus`. Mitteilungen schickt es auch dann, jede käme also doppelt. Dagegen führst du dort
nach dem Zurückspielen `docker compose exec db psql -U hus -c 'delete from push_anmeldung'` aus.

### Auf einen neuen Rechner umziehen

Läuft der alte noch, führst du dort zuerst
`docker compose run --rm sicherung jetzt && docker compose down` aus. Sonst fehlt, was seit
der Nacht dazukam, und beide schicken Mitteilungen.

Dann kopierst du die Dateien vor dem ersten Start auf den neuen. Hat Hus dort eine andere Adresse,
änderst du `ORIGIN` in der `.env`, ebenso einen Pfad in `SICHERUNGEN`. Dann spielst du den jüngsten
Stand ein:

```sh
docker compose run --rm sicherung zurueck 2027-01-15-0915 &&
docker compose up -d --force-recreate
```

**Hast du nur den Ordner `sicherungen`,** folgst du der
[Installation](#docker-compose) bis vor `docker compose up -d` und legst ihn
dann in den Ordner der App. Was sonst in der `.env` stand, trägst du neu ein.
Dann kommen die beiden Befehle darüber.

Danach meldet sich jeder einmal neu an. Bleibt die Adresse gleich, gehen Face ID und die
Mitteilungen weiter wie bisher. Bei einer neuen legst du Hus auf jedem Telefon neu auf den
Home-Bildschirm, und jede Person richtet dort Face ID und die Mitteilungen neu ein. In Home
Assistant trägst du sie bei der Integration über **Neu konfigurieren** ein, beim OIDC-Anbieter als
Rückruf-Adresse. Ein eigenes [`ca.crt`](#eigene-zertifizierungsstelle) legst du wieder hinein.

Läuft der neue, löschst du auf dem alten die Datenbank mit `docker compose down -v` und den Ordner
`sicherungen`. Auch dort steht der Token.

## Von der App in Home Assistant nach Docker

Kommt später ein eigener Rechner für Docker dazu, nimmst du mit, was in Hus steht. Umgekehrt gehen
nur Räume, Namen und Abläufe mit, als Datei unter **Einstellungen › Technik**.

Die Optionen der App trägst du neu in die `.env` ein: den Namen des Haushalts als `HAUSHALT_NAME`,
VictoriaMetrics als `VM_URL`, den Kontakt für Mitteilungen als `VAPID_SUBJECT`. Die Mitteilungen
schaltet jede Person auf ihren Geräten wieder ein, und unter einer neuen Adresse richtet sie auch
Face ID neu ein.

1. Lass Hus laufen. Leg in Home Assistant unter **Einstellungen › System › Backups** ein Backup
   an und hake bei den Apps **Hus** an. Lade das Backup herunter. Fragt Home Assistant nach dem
   Verschlüsselungscode, gib ihn ein.
2. Folge auf dem neuen Rechner der [Installation](#docker-compose) bis vor
   `docker compose up -d`. Leg das Backup als `Backup.tar` in denselben Ordner. Prüfe dort,
   ob die Datenbank für den Umzug dabei ist:

   ```sh
   tar -tf Backup.tar | grep '_hus.tar.gz$'
   tar -xOf Backup.tar 5b9ec76c_hus.tar.gz | tar -tzf - | grep -Fx data/backup/hus.dump
   ```

   Nimm in der zweiten Zeile und unten statt `5b9ec76c_hus.tar.gz` den Namen aus der ersten
   Zeile. Fehlt der Name oder erscheint danach kein `data/backup/hus.dump`, fang bei Schritt 1
   wieder an. Eine angehaltene App schreibt keinen Dump.
3. Halte die App jetzt an. Spiel die Daten ein und starte Hus. Dabei enden alle Sitzungen,
   und offene Einladungen und Links zum Zurücksetzen des Passworts verfallen.

   ```sh
   umask 077
   tar -xOf Backup.tar 5b9ec76c_hus.tar.gz | tar -xzO data/backup/hus.dump > hus.dump &&
   docker compose up -d --wait db &&
   docker compose exec -T db pg_restore -U hus -d hus --exit-on-error --single-transaction --no-owner --no-acl < hus.dump &&
   docker compose exec -T db psql -U hus -d hus -v ON_ERROR_STOP=1 -c 'DELETE FROM sitzung; DELETE FROM einladung WHERE eingeloest_am IS NULL; DELETE FROM passwort_link WHERE eingeloest_am IS NULL' &&
   docker compose up -d --wait
   ```

   Meldet er `already exists`, lief Hus hier schon einmal. Nur wenn du die Daten auf dem
   Zielrechner nicht mehr brauchst, löschst du sie mit `docker compose down -v` und führst den
   Block noch einmal aus.

4. Konten aus der Seitenleiste haben kein Passwort. Eins bekommt jede Person
   [am Server](#ausgesperrt), mit ihrem Benutzernamen aus Home Assistant.
5. In Hus unter **Einstellungen › Technik** einen Schlüssel für **Home Assistant** anlegen und unter **Freigaben** die Rückverbindung erlauben. In Home
   Assistant unter **Einstellungen › Geräte & Dienste › Hus** im Menü ⋮ **Neu konfigurieren** wählen
   und die neue Adresse und den Schlüssel eintragen. Entitäten und Automationen bleiben.
6. Unter **Konfigurieren** verbindet dieselbe Integration Hus wieder mit Home Assistant. Als App
   brauchte es das nicht.
7. Die App deinstallieren. Nur angehalten startet sie mit dem nächsten Neustart wieder, und die
   Integration wechselt zu ihr zurück. Neue Fassungen der Integration bringt danach nicht mehr die
   App, du holst sie [im Marketplace](https://github.com/bryggers/hus-homeassistant#deutsch).
8. Läuft alles, löschst du `Backup.tar` und `hus.dump`, auch das Backup unter deinen
   Downloads. Verschlüsselt ist es dort nicht mehr.

## Wenn etwas nicht geht

| Hus sagt | Was los ist | Was hilft |
|---|---|---|
| Home Assistant antwortet nicht | Es ist aus, hängt oder ist unter dieser Adresse nicht zu erreichen. Hus versucht es alle dreißig Sekunden | Läuft Home Assistant? Unter **Einstellungen › Technik** steht meist, woran es liegt, etwa ein abgelaufenes Zertifikat. Steht dort nur „Hus versucht es weiter“, dauert es meist nur noch Sekunden. Bleibt es dabei, lässt ein Proxy davor keine WebSockets durch |
| Home Assistant startet gerade | Es antwortet, aber die Hälfte der Geräte fehlt noch | Warten, je nach Rechner ein paar Minuten |
| Home Assistant kennt den Token von Hus nicht mehr | Jemand hat dort den Benutzer oder den Token gelöscht, oder es gilt wieder eine ältere Sicherung. Hus versucht es nicht weiter, sonst sperrt Home Assistant vielleicht den ganzen Rechner aus | [Einen neuen Token geben](#ein-neuer-token) |
| Hus kann Home Assistant nicht lesen | Es antwortet, aber anders, als Hus es kennt, oder es lässt Hus nicht herein. Der Grund steht unter **Technik**. Hus versucht es weiter, spätestens nach fünf Minuten wieder | Kam eben eine neue Fassung von Home Assistant, [Hus aktualisieren](#aktualisieren). Ist es zu alt, steht dort, welche Fassung Hus braucht. Bei 403 und 400 helfen die nächsten beiden Zeilen |
| Home Assistant weist Hus ab (403) | Nach zu vielen falschen Anmeldungen hat es den Rechner ausgesperrt. Steht unter **Technik** | In Home Assistant aus der Datei `ip_bans.yaml` die Zeilen mit seiner Adresse löschen und Home Assistant neu starten. Vorher hilft auch ein neuer Token nicht |
| Unter … kommt nur ein Fehler (400) | Home Assistant traut dem Proxy davor nicht, vielleicht hat der eine neue Adresse. Steht unter **Technik** | In Home Assistant unter **Einstellungen › System › Netzwerk** seine Adresse zu den vertrauenswürdigen Proxys nehmen |
| Neue Räume, Geräte und Namen kommen gerade nicht an | Die Verbindung steht, und schalten geht. Nur was in Home Assistant neu ist oder anders heißt, kann Hus nicht lesen. Steht unter **Technik** mit dem Grund | Hat Home Assistant nur viel zu tun, gibt es sich von selbst. Sonst dort neu starten und danach Hus [aktualisieren](#aktualisieren) |
| Hus kommt nicht an Home Assistant heran | So steht es bei Kindern, wenn der Token nicht gilt oder Hus nicht lesen kann | Als Erwachsener nachsehen, dort steht mehr |
| 3 Meldungen fehlen, … meldet sich nicht | Home Assistant bekommt von diesen Geräten selbst nichts: Eine Integration ist ausgefallen, ein Funkstick hängt, eine Batterie ist leer | In Home Assistant unter **Einstellungen › Geräte & Dienste** nachsehen, wo ein Fehler steht, und die Integration dort neu laden |
| Keine Verbindung beim Öffnen | Der Server antwortet nicht | [Hus versucht es selbst wieder](oberflaeche.md#wenn-der-start-hängen-bleibt). Mit „Erneut versuchen“ lädst du die Seite sofort neu |
| Keine Verbindung zu Hus | Dieses Gerät erreicht den Server von Hus nicht | WLAN oder VPN an? Sonst am Server nachsehen, ob Hus läuft: `docker compose ps` |
| wird geprüft … | Die App lag im Hintergrund und wartet auf den Stand von jetzt | Nichts, das dauert ein paar Sekunden |
| Hus läuft hier nicht | Der Browser ist zu alt, oder die Skripte von Hus kamen nicht an | [Welche Browser gehen](#welche-browser-gehen), sonst neu laden |

- **„Das hat nicht geklappt“, Fehler 500, auf jeder Seite:** Oft ist die Platte voll, das zeigt `df -h`.
  Schaffe Platz, alte Docker-Abbilder löscht `docker image prune -f`. Hus kommt danach in etwa einer
  Minute von selbst zurück. Bricht `docker compose logs` noch mit „invalid character“ ab, hilft
  `docker compose up -d --force-recreate`.
- **Ein Gerät aus Home Assistant fehlt oder heißt noch wie früher:** Hus liest Neues von selbst, meist
  nach ein paar Sekunden. Ändert sich dort ständig etwas, nur einmal in der Minute, und was es ist, steht im
  Log. Sofort geht es mit **Einstellungen › Technik › Neu lesen**.
- **Alles andere** steht meist im Log: `docker compose logs hus`, für die Datenbank `docker compose logs db`.
  Bevor du es jemandem schickst, nimm Namen und Adressen heraus.

### Ein neuer Token

Woher er kommt, hängt daran, wie Hus verbunden ist:

- **Von Hand:** in Home Assistant als der Benutzer von Hus anmelden, unter **Sicherheit** ein neues
  langlebiges Zugriffstoken erstellen und in Hus unter **Einstellungen › Technik › Adresse und
  Token** eintragen. Gibt es den Benutzer nicht mehr, [legst du ihn neu an](#home-assistant-verbinden).
- **Mit der Integration:** in Home Assistant unter **Einstellungen › Geräte & Dienste › Hus** auf
  **Konfigurieren**. Sie legt Benutzer und Token neu an.
- **Aus der `.env`** (`HA_TOKEN`): dort ersetzen, dann `docker compose up -d`. Oder in Hus eintragen, das
  geht vor.
- **Als App in Home Assistant:** die App neu starten. Einen neuen bekommt sie bei jedem Start.

Gilt der alte wieder, etwa weil du die richtige Sicherung zurückgespielt hast, genügt unter **Technik**
„Erneut versuchen“. Jeder Tipp ist eine Anmeldung. Hast du in Home Assistant eine Grenze dafür
eingestellt (`login_attempts_threshold`), zählt er mit.
