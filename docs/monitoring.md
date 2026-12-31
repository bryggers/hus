# Zahlen über Hus

Für Haushalte mit Prometheus oder VictoriaMetrics. Es geht um Hus selbst: Steht die
Verbindung, wie schnell schaltet es, hat ein Ablauf geklappt. Was im Haus an oder offen
ist, steht hier nicht, das hat Home Assistant.

## Abholen oder schicken

Eins von beiden, sonst steht alles doppelt da.

**Prometheus holt sie ab.** Dafür einen Schlüssel „nur lesen“ anlegen
(**Einstellungen › Technik**):

```yaml
scrape_configs:
  - job_name: hus
    scheme: https
    authorization:
      credentials: hus_…
    static_configs:
      - targets: [hus.example.net]
```

Im selben Docker-Netz geht auch `hus:3000` mit `scheme: http`.

**Hus schickt sie** jede Minute, wenn `METRIK_URL` in der `.env` steht. Das passt zu
VictoriaMetrics: `http://victoriametrics:8428/api/v1/import/prometheus`. Verlangt es ein
Passwort, kommen Name und Passwort davor, `http://hus:passwort@victoriametrics:8428/…`.
Sonderzeichen darin schreibst du kodiert: `%` als `%25`, `/` als `%2F`, `#` als `%23`, `?` als
`%3F` und `@` als `%40`.

## Was es gibt

| Zahl | |
|---|---|
| `hus_info{version}` | immer 1 |
| `hus_metriken_zeitstempel` | wann die Zahlen entstanden, Sekunden seit 1970 |
| `hus_home_assistant_verbunden` | 1, wenn die Leitung zu Home Assistant steht |
| `hus_home_assistant_abrisse_total` | wie oft sie seit dem Start abgerissen ist |
| `hus_raeume`, `hus_geraete`, `hus_entities` | was Hus zeigt, und wie viele Entities Home Assistant hat |
| `hus_geraete_stumm` | Geräte, die sich nicht melden |
| `hus_offene_seiten`, `hus_offene_programme` | wer gerade zuhört: Browser, und Programme wie die Integration |
| `hus_schaltungen_total{art,ergebnis}` | Handgriffe über Hus, `ergebnis` ist `ok` oder `fehler` |
| `hus_schalten_sekunden` | Histogramm: vom Auftrag bis zur Bestätigung durch Home Assistant |
| `hus_ablauf_haengt{ablauf}` | wie viele Punkte bei einem laufenden Ablauf nicht geklappt haben |
| `hus_ablauf_laeufe_total{ablauf,ergebnis}` | beendete Läufe, `ergebnis` ist `fertig` oder `haengt` |

Was auf `_total` endet, zählt ab dem Start von Hus.

## Alarme, die sich lohnen

```yaml
groups:
  - name: hus
    rules:
      - alert: HusOhneHomeAssistant
        expr: hus_home_assistant_verbunden == 0
        for: 5m
      - alert: HusMeldetKeineZahlen
        expr: time() - hus_metriken_zeitstempel > 600 or absent(hus_metriken_zeitstempel)
        for: 5m
      - alert: AblaufHaengt
        expr: hus_ablauf_haengt > 0
        for: 1m
        annotations:
          summary: "{{ $labels.ablauf }}: {{ $value }} hat nicht geklappt"
```

`HusOhneHomeAssistant` lohnt sich am meisten. Kennt Home Assistant den Token nicht mehr, kommt Hus von selbst
nicht zurück ([installation.md](installation.md#ein-neuer-token)).

`AblaufHaengt` kommt auch dann, wenn niemand Hus offen hat, und auch, wenn Siri oder ein
Taster den Ablauf gestartet hat. Wer die Integration in Home Assistant benutzt, bekommt
dasselbe dort als Ereignis und braucht den Alarm nicht.

## Ob Hus läuft

`/gesundheit` antwortet ohne Schlüssel mit `ok`, solange die Datenbank da ist, sonst mit
503. Das genügt Uptime Kuma und anderen, die nur eine Adresse abfragen.

Ob es heute eine [Sicherung](installation.md#sicherung) gibt, sagt Hus selbst nicht. Im Ordner mit
der Compose-Datei scheitert dieser Befehl, wenn keine da ist:

```sh
ls sicherungen/hus-$(date +%F)*/SHA256SUMS
```

## Stromkurven aus VictoriaMetrics

Mit `VM_URL`, etwa `http://victoriametrics:8428`, liest Hus die Kurve unter „Energie“ und die früheren
Durchgänge der Maschinen von dort statt aus Home Assistant. Name und Passwort gehen wie oben. Gebraucht
werden die Namen, die Home Assistant beim Schreiben über seine InfluxDB-Integration vergibt
(`<Einheit>_value{entity_id="…"}`, also `W_value`).
