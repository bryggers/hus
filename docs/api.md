# Schnittstelle von Hus

`/api/v1/` ist die versionierte JSON-Schnittstelle für die
[Integration in Home Assistant](https://github.com/bryggers/hus-homeassistant) und
für eigene Skripte. Aufbau und Schreibweise wie in Pleje und Vink: deutsche
Feldnamen, Zeiten als ISO 8601 in UTC, Fehler als `{"fehler": "…"}`.

Den Zustand einzelner Geräte gibt es hier nicht, den hat Home Assistant selbst. Hier
steht, was nur Hus weiß: ob alles zu ist, ob ein Ablauf wirklich geklappt hat und
wer etwas geöffnet hat.

## Anmeldung

`Authorization: Bearer hus_…`. Schlüssel gibt es unter **Einstellungen ›
Technik**; Hus speichert nur den SHA-256 und zeigt den Schlüssel einmal.

| Bereich | In der App | Erlaubt |
|---|---|---|
| `haushalt` | schalten und lesen | alles unter `/api/v1/`, `GET /metrics` |
| `lesen` | nur lesen | nur `GET`, auch `/metrics` |

Bei einem **Home Assistant**-Schlüssel sind die `freigaben` aus `GET /api/v1/info`
maßgeblich. Die Tabelle gilt für gewöhnliche Programmschlüssel (`freigaben: null`).
Neue Integrationsschlüssel haben nur `lesen`. Die Bestätigung gilt für genau eine
Anfrage. Unter **Einstellungen › Technik › Freigaben** kann ein Erwachsener die
Auswahl ändern. Erweiterungen verlangen eine Bestätigung. Hus trennt die offenen
Ereignisströme dieses Zugangs, damit Home Assistant die Rechte neu lädt.

| Freigabe | Wirkung |
|---|---|
| `lesen` | Haus und Abläufe lesen, einschließlich Statusereignissen. Ohne Leserecht bleiben nur Info, der Ereigniskanal und eine freigegebene Rückverbindung. |
| `ablaeufe` | Ungeschützte Abläufe starten und nachholen |
| `rolllaeden` | Nur `pos` für `haus` oder `raum:…` |
| `sicherheit` | Protokollereignisse außer Passkey-Änderungen |
| `passkeys` | Nur Protokollereignisse der Art `face_id`. Keine Schlüssel oder Anmeldedaten. |
| `namen` | Das Feld `wer` in Abläufen und freigegebenen Ereignissen |
| `verbinden` | Rückverbindung unabhängig von Leserecht und Aktionen einrichten, ändern und trennen |

Für Aktionen, Namen und Ereignisse braucht die Integration auch `lesen`.
Ein Integrationsschlüssel gewährt keinen Zugriff auf `/metrics`. Beim Aktualisieren
behalten bereits gekoppelte Haushaltsschlüssel die Freigabe für Abläufe und Rollläden.
Für andere Skripte ist ein eigener Programmschlüssel vorgesehen.

Ein Schlüssel öffnet nur `/api/` und `/metrics`, keine Seite. Umgekehrt gilt hier keine
Sitzung aus dem Browser.

**Aufschließen und Tor öffnen gehen mit keinem Schlüssel**, dafür braucht es Face ID
in Hus. Dasselbe gilt für Szenen, zu denen ein Schloss, ein Tor oder die Alarmanlage gehört,
und für alles, was in Hus auf „Nur mit Face ID“ steht, auch hinter einem Ablauf. Ein Skript steht als Ablauf und als Knopf von
selbst darauf, sobald es an ein Schloss, ein Tor oder die Alarmanlage kommt oder Home Assistant nicht sagt, was es
anfasst, und bleibt es, bis das in Hus jemand ausschaltet. Einem Schalter hört Hus nur am Namen an, dass er eine Tür öffnet.

| Status | Bedeutung |
|---|---|
| 400 | Eingabe nicht lesbar, oder das geht bei diesem Gerät nicht |
| 401 | Schlüssel fehlt oder gilt nicht mehr |
| 403 | Schlüssel darf nur lesen, es ginge nur mit Face ID, oder auf dem Server ist Schalten ausgestellt (`SCHALTEN=aus`) |
| 404 | Das gibt es nicht (mehr) |
| 409 | Geht so gerade nicht |
| 413 | Die Anfrage ist zu groß oder kam nicht ganz an |
| 422 | Unter der angegebenen Adresse antwortet kein Home Assistant, oder es ist [zu alt](installation.md#home-assistant-verbinden) |
| 502 | Home Assistant hat es nicht angenommen |
| 503 | Hus ist gerade nicht mit Home Assistant verbunden |

## Home Assistant verbinden

`POST /api/v1/home-assistant` nimmt JSON ohne Anmeldung an.
Mit `{"action":"start","app":"hus"}` erhält die Integration eine sechsstellige
Zahl (`user_code`), einen geheimen `device_code` und die Frist `expires_in` in
Sekunden. Nur die Zahl steht im Link `/home-assistant?code=123456`.
Den Zugriff bestätigt ein Erwachsener in Hus.

Mit `{"action":"redeem","app":"hus","device_code":"…"}` erhält die Integration
einmalig `api_key` mit den bestätigten Freigaben. Bis zur Freigabe antwortet die
App mit 202. Bei fehlender Berechtigung oder vollem Schlüsselspeicher gilt 409,
bei Ablehnung, Ablauf oder erneutem Abruf 410 und bei zu vielen Starts 429.
Offene Anfragen verfallen nach fünf Minuten und bei einem Neustart.
Verwende HTTPS oder ein vertrautes privates Netz.

## `GET /api/v1/info`

```json
{ "app": "hus", "version": "0.2.0", "instanz_id": "uuid", "haushalt_name": null,
  "link": "https://hus.example.net", "ha_pfad": null, "bereich": "haushalt",
  "funktionen": { "home_assistant": true, "schalten": true, "metriken": false, "oidc": false } }
```

`link` ist die Adresse für Browser oder `null` (nur über Home Assistant erreichbar).
`ha_pfad` ist die Seite in Home Assistant, wenn Hus dort als App läuft
(`/app/<slug>`), sonst `null`. Bei der Integration beschreibt `bereich` nur grob, ob Schaltaktionen erlaubt sind.
`funktionen` sagt, was eingerichtet ist, nicht ob es gerade antwortet; ohne `schalten`
zeigt Hus nur an.

## `GET /api/v1/haus`: ist alles zu?

```json
{ "stand": "verbunden",
  "alles_zu": false, "abgeschlossen": true,
  "offen": [ { "id": "sensor.fenster_ida", "name": "Fenster Ida", "art": "fenster", "stand": "gekippt", "raum": "Ida", "seit": "2026-12-22T14:32:00.000Z" } ],
  "schloesser": [ { "id": "lock.garagentuer", "name": "Garagentür", "stand": "zu", "tuer": "zu", "raum": "Garage", "seit": null } ],
  "lichter": [ { "id": "light.esstisch", "name": "Esstisch Wohnzimmer", "raum": "Wohnzimmer" } ],
  "maschinen": [ { "id": "binary_sensor.waschmaschine", "name": "Waschmaschine", "art": "waschmaschine", "raum": "Keller", "laeuft": true, "fertig_um": "2026-12-22T16:20:00.000Z", "ungefaehr": false } ],
  "stumm": [ { "id": "light.garage_decke", "name": "Decke Garage", "art": "licht", "innen": false, "raum": "Garage" } ],
  "ungewiss": [],
  "zahlen": { "raeume": 14, "geraete": 83, "offen": 1, "gekippt": 1, "lichter_an": 1, "stumm": 1 } }
```

| Feld | |
|---|---|
| `stand` | Leitung zu Home Assistant: `verbunden`, `startet`, `getrennt`, `aus`. `getrennt` heißt es auch, wenn Home Assistant den Token nicht mehr kennt oder Hus es nicht lesen kann. Außer bei `verbunden` ist der Rest der letzte bekannte Stand oder leer |
| `alles_zu` | `true`: Tore, Türen und Fenster nach außen sind zu, und alle melden sich. `false`: etwas ist offen oder gekippt. `null`: Offenes ist nicht bekannt, aber etwas meldet sich nicht oder nie zurück, es gibt keine Verbindung oder gar nichts, was offen sein könnte |
| `abgeschlossen` | `true`: Alle Riegel sind draußen, und keine Tür daran steht offen. Ob sie zu sind, steht bei jedem Schloss unter `tuer`: Hat eins keinen Kontakt, weiß Hus es nicht. `false`: Ein Schloss ist auf, oder die Tür daran steht offen. `null`: weiß niemand |
| `offen` | `stand` ist `offen` oder `gekippt`, `art` ist `tor`, `tuer`, `terrasse` oder `fenster`, auch bei einem Fenster mit Antrieb. Ist der Kontakt an einem Schloss in Hus ausgeblendet, steht die Tür hier mit der Kennung `tuer:<Schloss>`. Innentüren zählen nicht. Was zu Hause offen stehen darf (`angaben.nur_weg`), steht immer dabei, auch für `alles_zu`. Das Wichtigste zuerst |
| `schloesser` | `stand` ist `zu`, `offen` oder `null` (unbekannt), das ist der Riegel. `tuer` ist die Tür dazu: `zu`, `offen`, `gekippt`, oder `null`, wenn sie keinen Kontakt hat oder sich einer nicht meldet |
| `lichter` | was brennt |
| `maschinen` | Waschmaschinen, Trockner und Spülmaschinen, auch wenn sie ruhen. `art` ist `waschmaschine`, `trockner` oder `spuelmaschine`. `raum` kann `null` sein |
| `stumm` | Geräte, die sich nicht melden. Dazu gehört ein Tür- oder Fensterkontakt, dessen letzte Meldung „zu“ älter als die [eingestellte Frist](einrichtung.md#türen-zuordnen) ist. Ein altes „offen“ bleibt unter `offen`. `art` ist `licht`, `rollladen`, `markise`, `tor`, `tuer`, `terrasse`, `fenster`, `schloss`, `klima`, `schalter`, `szene`, `maschine`, `sauger`, `ventil`, `tv`, `homepod` oder `kamera`. Ein Melder für Rauch oder Wasser steht hier nie, ein Fernseher nur, wenn er ein Apple TV ist: Andere sind über Nacht oft ganz aus. `innen`: eine Innentür, sie zählt bei `alles_zu` nicht mit. Ist der Kontakt an einem Schloss in Hus ausgeblendet, steht die Tür hier mit der Kennung `tuer:<Schloss>`. Eine Gruppe steht hier, sobald sich eins ihrer Tore oder Fenster nicht meldet und die anderen zu sind |
| `ungewiss` | Tore und Schlösser ohne verlässliche Rückmeldung, auch bei fehlendem Torkontakt. Sie zählen nie als zu |
| `seit` | `null`, wenn es niemand weiß |

`zahlen.offen` zählt Gekipptes mit. Ein Tor mit [eigenem Kontakt](einrichtung.md#türen-zuordnen) steht nur einmal unter `offen`.
Der Kontakt kann ein geschlossenes Tor bestätigen, auch wenn der Antrieb unter `stumm` steht.

Bei einer Maschine heißt `laeuft` entweder `true` oder `false`. Kennt Hus den Zustand nicht oder ist die Verbindung unterbrochen, steht dort `null`.
`fertig_um` nennt das erwartete Ende in UTC. Bei einer groben Schätzung ist `ungefaehr` wahr. Die Angabe der Maschine hat Vorrang vor der Schätzung aus dem Stromverbrauch.
Ruht sie, fehlt die Vorhersage oder ist die Zeit verstrichen, ist `fertig_um` gleich `null`. Auch beim Verstreichen der Zeit sendet Hus das Ereignis `haus`.
Ob die Maschine tatsächlich aufgehört hat, erkennst du am Wechsel von `laeuft` von `true` auf `false`.

## Abläufe

Ein Ablauf ist ein Skript oder eine Szene in Home Assistant, deren Wirkung Hus danach
prüft. Hus merkt auch, wenn ihn jemand anders startet, etwa Siri, ein Taster oder
eine Automation.

**`GET /api/v1/ablaeufe`** → `{ "ablaeufe": [Ablauf] }`, **`GET /api/v1/ablaeufe/{id}`** → `{ "ablauf": Ablauf }`

```json
{ "id": "losgehen", "name": "Alle gehen", "titel": "Bis später", "neben": "Tor zu, Licht aus",
  "entity": "script.alle_gehen", "pfad": "/ablauf/losgehen",
  "stand": "haengt", "gestartet_am": "2027-03-08T06:52:30.000Z", "wer": "Anna", "wartet": 1,
  "punkte": [
    { "text": "Garagentor zu", "stand": "haengt", "geraete": ["Garagentor"], "stumm": false },
    { "text": "Küche aus", "stand": "gut", "geraete": [], "stumm": false },
    { "text": "Flur aus", "stand": "wartet", "geraete": ["Decke Flur"], "stumm": false }
  ],
  "zuletzt": { "stand": "fertig", "gestartet_am": "2027-03-05T07:04:15.000Z", "haengt": [] },
  "nur_in_hus": false }
```

| Feld | Werte |
|---|---|
| `stand` | `ruht`, `laeuft` (es fehlt noch etwas, nichts hängt), `haengt` (mindestens ein Punkt hat nicht geklappt), `fertig` (alles stimmt) |
| `punkte[].stand` | `offen` (Ablauf ruht), `wartet`, `gut`, `haengt` |
| `punkte[].geraete` | was noch nicht stimmt |
| `punkte[].stumm` | eins davon meldet sich gar nicht |
| `wartet` | Punkte, die noch nicht feststehen. Bei `0` ist das Ergebnis endgültig, solange niemand nachhilft. In den ersten Sekunden nach dem Start zählen alle |
| `wer` | wer ihn in Hus gestartet hat, oder der Name des Schlüssels. `null`, wenn er anders gestartet wurde oder Hus keine Namen nennen soll |
| `nur_in_hus` | `true`: Er fragt nach Face ID, mit einem Schlüssel startet er nicht (**403**). `null`: Ohne Verbindung zu Home Assistant weiß es niemand |
| `zuletzt` | Ergebnis des Laufs davor, `null` nach einem Neustart von Hus. `haengt` nennt die Punkte, die nicht geklappt haben, als Text |

Eine Viertelstunde nach dem Start (oder nach dem letzten Punkt) ruht er wieder. Die Liste
ist auch vollständig, solange Home Assistant nicht verbunden ist.

- **`POST /api/v1/ablaeufe/{id}/starten`** → `{ "ablauf": Ablauf }`
- **`POST /api/v1/ablaeufe/{id}/nachholen`** versucht noch einmal, was hängt →
  `{ "versucht": ["Garagentor"], "ablauf": Ablauf }`. `versucht` nennt nur, wofür ein Auftrag
  hinausging. Ging keiner hinaus, kommt der Grund als Fehler, etwa **403** für etwas, das nur
  mit Face ID geht. **409**, wenn nichts hängt.

## `POST /api/v1/schalten`

```json
{ "id": "raum:wohnzimmer", "was": "pos", "wert": 0 }
```

Dieselben Handgriffe wie in der App, mit denselben Regeln: Vor einer offenen Tür fährt
kein Rollladen herunter, wenn sie [an ihm eingetragen](einrichtung.md#türen-zuordnen) ist, ein Schloss schließt nur ab, wenn alle Kontakte an seiner Tür „zu“ sagen oder
es keinen hat, und ein Tor, das zu ist, bekommt weder `zu` noch `stopp` (**400**). Bei einer Gruppe
geht beides nur an die Tore, die offen sind, `stopp` an jedes einzeln. An einen Antrieb, der schon steht,
geht kein `stopp` mehr hinaus und an ein Tor, das gerade schließt, kein `zu`, die Antwort ist trotzdem `ok`.
Dasselbe gilt fünf Sekunden lang für ein `zu`, das eben erst hinausging, solange das Tor sich dazu nicht gemeldet hat:
Manches kennt nur einen Impuls, und der zweite hielte es an. Nach einem `stopp` oder einem Fehler geht `zu` gleich wieder. Hat Home
Assistant auf das erste noch nicht geantwortet, wartet das zweite und bekommt dieselbe Antwort. Meldet sich ein Tor
gar nicht, geht auch `stopp` nicht (**503**): Home Assistant reichte es nicht weiter.

| `id` | `was` |
|---|---|
| `haus` | `licht_aus`, `pos` (alle Rollläden), `neigung` (alle, die Lamellen haben) |
| `raum:<Kennung des Bereichs>` | `licht_an`, `licht_aus`, `pos`, `neigung` |
| eine Entity, die Hus zeigt | Licht `an`, `aus`, `hell`, und wenn sie es kann `weiss` und `farbe`; Rollladen und Markise `pos`, `stopp`, ein Rollladen mit Lamellen auch `neigung`; Tor und Fenster mit Antrieb `zu`, `stopp`; Schloss `ab`; Heizung `soll` oder, wenn sie zwei Grenzen hat, `spanne`, und wenn sie es kann `an`, `aus`; Ventil `giessen`, `stopp`; Schalter `an`, `aus`; Szene `an`; Saugroboter `start`, `heim`; Fernseher `an`, `aus`, am Apple TV auch `app`, `taste` und `text`. Ein Melder und die Alarmanlage sind nur zum Ansehen da |
| [HomePod](einrichtung.md#homepods) | `pause`, `fortsetzen`, `voriger`, `naechster`, `leiser`, `lauter` |

Beim HomePod gilt die Kennung aus Hus, auch wenn gerade Music Assistant spielt. `pause`, `voriger` und `naechster`
gehen während der Wiedergabe, `fortsetzen` nur nach einer Pause. `leiser` und `lauter` ändern die gemeldete
Lautstärke um fünf Prozentpunkte bis 0 oder 100, ohne `wert`. Fehlt eine Taste, lehnt Hus den Auftrag ab (**400**).

Meldet sich ein Tor oder Schloss nicht zurück (`ungewiss`), geht auch `zu`, `stopp` und `ab` nicht mit einem Schlüssel (**403**): Kennt der
Antrieb nur einen Impuls, öffnet `zu` ein geschlossenes Tor. Der Schutz bleibt bei einem Funkantrieb auch mit Torkontakt bestehen. Kann ein Antrieb nicht unterwegs anhalten, ist `stopp` ein **400**.

`wert` ist bei `pos` und `hell` Prozent (100 = offen, hell, bei einer Markise ganz ausgefahren), bei `neigung`, wie weit die Lamellen offen sind (100 = offen, 0 = zu), bei `soll` Grad in der Einheit von Home Assistant, bei `weiss` Kelvin und bei `farbe` der Farbton von 0 bis 360 (0 = rot, 120 = grün, 240 = blau).
`text` nennt bei `app` die App, so wie der Fernseher sie nennt: `{ "id": "media_player.wohnzimmer", "was": "app", "text": "Netflix" }`.
Bei `taste` nennt es die Taste: `hoch`, `runter`, `links`, `rechts`, `ok`, `ok_lang`, `zurueck`, `tv`, `spielen`, `vor`, `rueck`, `lauter`, `leiser`. Bei `was` `text` ist es, was in das offene Eingabefeld kommt, höchstens 200 Zeichen. Ist keins offen, ist es ein **400**.
Weiter, als eine Lampe kann, geht `weiss` nicht. Bei `spanne` stehen beide Grenzen in `werte`: `{ "von": 20, "bis": 24 }`.

`neigung` dreht nur die Lamellen. Der Rollladen bleibt, wo er ist, und deshalb geht es auch vor einer offenen Tür. Kennt der Antrieb sie nur ganz auf und
ganz zu, ist alles dazwischen ein **400**, ebenso `neigung` an einem ohne Lamellen. Gibt es an ihm nichts als Lamellen, meinen `pos` und `stopp` sie.

Bei `giessen` sind es ganze Minuten von 1 bis 60. Nur Gardena smart system kann die Dauer übernehmen. Fehlt sie oder unterstützt das Ventil sie nicht, antwortet Hus mit **400**.

→ `{ "ok": true, "hinweis": "Rollladen 2 bleibt oben, die Tür steht offen.", "ausgelassen": [ { "id": "cover.rollladen_2", "name": "Rollladen 2 Wohnzimmer", "grund": "tuer_offen" } ] }`

`hinweis` sagt, was wegen einer Tür oben bleibt oder keine Stellung dazwischen kennt, sonst ist er `null`. `grund` ist `tuer_offen`, `tuer_stumm`
(kein Kontakt an der Tür davor meldet sich oder seine Meldung ist überfällig, das gilt nur für `haus` und `raum:…`), `nur_ganz` (er kennt keine
Stellung dazwischen) oder `stumm` (der Antrieb selbst). Ein Rollladen, der sich nicht meldet, steht nur in `ausgelassen`, ein Tor aus einer Gruppe auch im `hinweis`.

Hält jemand das Gerät im selben Augenblick an oder bleibt es unterwegs stehen, geht das vor: **409**, und es ist nichts geschehen.

## `GET /api/v1/ereignisse`: zuhören

Server-Sent Events, alle 25 Sekunden `: herzschlag`.

| Ereignis | Nutzlast | Wann |
|---|---|---|
| `haus` | `{}` | an `GET /haus` ist etwas anders |
| `ablaeufe` | `{}` | an `GET /ablaeufe` ist etwas anders |
| `verbund` | `{}` | die Verbindung zu Home Assistant wurde eingerichtet, geändert oder getrennt |
| `protokoll` | siehe unten | jemand hat über Hus etwas geöffnet, geschlossen oder geschaltet, was im Protokoll steht |
| `ablauf` | siehe unten | ein Ablauf beginnt, hängt oder ist fertig |

```json
{ "id": 812, "art": "aufgeschlossen", "geraet": { "id": "lock.garagentuer", "name": "Garagentür" },
  "text": "Garagentür aufgeschlossen", "wer": "Anna", "am": "2027-03-08T14:26:45.000Z" }
```

`art` ist `aufgeschlossen`, `abgeschlossen`, `geoeffnet`, `geschlossen`, `angehalten` (ein Tor),
`eingeschaltet`, `ausgeschaltet` (Kameras, Gäste-Modus und was nur mit Face ID geht),
`ablauf` (gestartet, auch eine Szene mit Schloss oder Tor) oder `face_id` (ein Passkey: eingerichtet,
entfernt, zurückgesetzt). `geraet` ist bei `face_id` `null`.
`wer` ist die Person oder der Name des Schlüssels, und `null`, wenn Hus keine Namen
nennen soll (**Einstellungen › Technik**). `geoeffnet`, `geschlossen`, `aufgeschlossen`, `abgeschlossen` und `angehalten`
kommen erst, wenn das Tor oder Schloss es selbst meldet: `geoeffnet`, sobald es aufgeht, `angehalten` nur, wenn alles still steht. Fährt
es weiter oder sagt niemand, wie es ausging, kommt nichts. `abgeschlossen` heißt: Der Riegel ist draußen, und hat die Tür einen Kontakt, sagt der „zu“. Nach „Tür öffnen“ an einem Schloss kommt auch `geoeffnet`.
Bei allem anderen endet `text` auf „nicht bestätigt“, wenn der Auftrag hinausging, aber Home Assistant nicht mehr antwortete.

```json
{ "id": "losgehen", "name": "Alle gehen", "stand": "haengt",
  "haengt": [ { "text": "Garagentor zu", "geraete": ["Garagentor"], "stumm": false } ],
  "wer": "Anna", "gestartet_am": "2027-03-08T06:52:30.000Z" }
```

`stand` ist `gestartet`, `haengt` oder `fertig`. `haengt` kommt, sobald ein weiterer
Punkt nicht klappt, und nennt immer alles, was gerade hängt. `fertig` kommt einmal,
wenn alles stimmt und jeder Punkt dran war, auch nach dem Nachholen.

Nach dem Verbinden einmal alles laden: Verpasstes wird nicht nachgereicht. Wird der
Schlüssel widerrufen, endet die Verbindung. Bei der Integration bleiben `wer` und die
beiden Arten von Protokollereignissen ohne ausdrückliche Freigabe privat. Bei
gewöhnlichen Programmschlüsseln gilt für Namen die Einstellung „Sagen, wer es war“.
Diese Schlüssel bekommen keine Passkey-Ereignisse.

## Verbindung zu Home Assistant

Damit niemand einen Token kopieren muss, kann die Integration Hus den Zugang geben.

- **`GET /api/v1/verbund`** → `{ "home_assistant": { "stand": "verbunden", "url": "http://…", "fest": false } }`.
  `stand` ist `verbunden`, `aus` oder `fehler`. `fest`: Hus läuft als App in Home
  Assistant und ist von selbst verbunden. Kennt Home Assistant den Token nicht mehr, bleibt
  es bei `fehler`, ohne dass Hus ihn dort noch einmal zeigt. Beim einrichtenden
  Schlüssel kommen `eigener_zugang: true` und `nur_lesen` hinzu.
- **`POST /api/v1/verbund`** mit `{ "app": "home_assistant", "url": "http://…", "schluessel": "<Token>", "ersetzen": false, "nur_lesen": true }`
  → `{ "app": "hus", "instanz_id", "version", "link", "ha_pfad" }`.
  Hus fragt unter `url` nach und speichert nur, wenn dort Home Assistant antwortet,
  sonst **422**. **409**, wenn schon ein Zugang da ist. `ersetzen: true` löst nur
  einen ab, dessen Token Home Assistant nicht mehr kennt, sonst bleibt es bei **409**.
  Ist Home Assistant umgezogen, also erst mit `DELETE` trennen und dann neu verbinden.
- Bei `nur_lesen: true` nutzt die Integration die Lesegruppe in Home Assistant und
  Hus blockiert Dienstaufrufe. Kalender und Wetter werden über die Lese-API abgefragt.
  Der einrichtende Schlüssel kann den Modus mit `POST /api/v1/verbund` und
  `{"app":"home_assistant","nur_lesen":true}` oder `false` ohne Tokenwechsel melden.
  Die Integration ändert auch die Gruppe des Systemkontos.
- **`DELETE /api/v1/verbund/home_assistant`** trennt, was derselbe Schlüssel verbunden
  hat → `{ "app": "home_assistant", "getrennt": true }`. **409**, wenn den Zugang jemand
  in Hus eingetragen hat oder ein anderer Schlüssel, den es noch gibt.

## `GET /metrics`

Zahlen über Hus im Textformat von Prometheus, siehe [monitoring.md](monitoring.md).

## `GET /gesundheit`

Ohne Schlüssel. `ok` mit Status 200, solange die Datenbank antwortet, sonst 503.

## Verlässlichkeit

Unter `/api/v1/` kommen Felder dazu, vorhandene bleiben. Wer Antworten liest,
übergeht unbekannte Felder.
