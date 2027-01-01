<p align="center">
  <img src="docs/bilder/symbol-rund.svg" width="88" alt="Hus-Symbol">
</p>

<h1 align="center">Hus</h1>

*Hus* ist Dänisch und heißt Haus. Hus zeigt es als Grundriss, Etage für Etage. Man sieht, wo Licht brennt, wie weit die Rollläden unten sind und welche Tür offen steht. Ein Tipp aufs Zimmer öffnet es.
Darunter steht, was gerade zu tun ist, jeweils mit dem Knopf dazu. Geschaltet wird über Home Assistant.

Bei uns läuft die App seit Dezember 2026. Ein fertiges Produkt ist sie nicht, und die Oberfläche gibt es nur auf Deutsch.

<table align="center">
  <tr>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/jetzt-dunkel.png">
        <img src="docs/bilder/jetzt-hell.png" width="150" alt="Jetzt: der Grundriss vom Erdgeschoss mit Licht und offener Terrassentür, darunter, was offen ist und läuft">
      </picture><br><b>Jetzt</b>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/raum-dunkel.png">
        <img src="docs/bilder/raum-hell.png" width="150" alt="Ein Raum: sein Stück vom Grundriss mit den Lampen zum Antippen, darunter das Licht nach Ecken, wo oben noch Licht brennt, und die Rollläden">
      </picture><br><b>Räume</b>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/tueren-dunkel.png">
        <img src="docs/bilder/tueren-hell.png" width="150" alt="Türen und Fenster nach Etage">
      </picture><br><b>Türen</b>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/bilder/energie-dunkel.png">
        <img src="docs/bilder/energie-hell.png" width="150" alt="Energie: Stromkurve und welches Gerät wann lief">
      </picture><br><b>Energie</b>
    </td>
  </tr>
</table>

## Abends

1. Oben steht „Fenster Ida gekippt, 12 Lichter an“, darunter ein Knopf: Ins Bett gehen.
2. Home Assistant schließt das Garagentor, schließt ab, macht unten das Licht aus und schaltet die Kameras ein.
3. Hus liest nach, was davon stimmt. Die Lampe in der Garage hat nicht reagiert, das steht jetzt oben, mit „Erneut versuchen“.
4. Das Fenster bleibt gekippt. „Lassen“, und gut.

## Und sonst

- Um jede Lampe liegt im Grundriss ihr Schein, gedimmt schwächer. Wo sie hängt und wie hell sie ist, stellt man auf dem Plan ein.
- In einem Raum kannst du [Licht nach Ecken](docs/einrichtung.md#licht) einrichten. Dimme alle Lampen am Sofa zusammen oder nur die Stehlampe.
- Verbinde [Tablets und Monitore](docs/installation.md#ein-bildschirm-an-der-wand) per Code mit Hus. Wähle für jedes Gerät eine Ansicht und entscheide, welche Lampen und Rollläden sich dort bedienen lassen.
- Fenster sind zu, gekippt oder offen, wenn der Griff das meldet.
- Steht eine Terrassentür offen, fährt der Rollladen davor nicht herunter. [Welche Tür das ist](docs/einrichtung.md#türen-zuordnen), sagt man Hus einmal.
- Schloss und Garagentor öffnen nur mit Face ID, Fingerabdruck oder einem anderen [Passkey](docs/installation.md#face-id-fingerabdruck-und-andere-passkeys). Schließen geht ohne, außer der Antrieb oder das Schloss meldet seinen Stand nicht zurück. Wer geöffnet hat, steht im Protokoll.
- Mit einem [Kontakt am Tor](docs/einrichtung.md#türen-zuordnen) erkennt Hus auch, wenn du es mit dem Handsender schließt.
- Schlägt ein Melder für Rauch, Wasser oder Gas an, steht nur noch das ganz oben, und an der Wand auch.
- Der Mähroboter fährt im Grundriss, wo er wirklich ist, und der Rasen wird hell, wo er schon war. Findet er nicht heim, steht es ganz oben.
- Im Garten zeigt der Grundriss blau, welche Fläche der Regner gerade bewässert. Mit Gardena lässt sich die [Beregnung](docs/einrichtung.md#beregnung) für ein paar Minuten starten.
- Läuft ein Fernseher, leuchtet er im Grundriss ins Zimmer.
- Spielt ein [HomePod](docs/einrichtung.md#homepods), gehen im Grundriss feine Wellen von ihm aus. Ein Tipp darauf führt zu Titel und Lautstärke. Pausieren und fortsetzen geht schon auf „Jetzt“.
- Kameras stehen in ihrem Raum und unter „Türen“. Ein Tipp zeigt sie groß und live. Kinder sehen sie nicht.
- Kinder schalten Licht, Rollläden und Szenen, sonst nichts.
- [Gäste](docs/installation.md#gäste) kommen nur herein, solange der Gäste-Modus in Home Assistant an ist.
- Hus meldet, wenn die Wäsche oder das Geschirr fertig ist. Unter [Maschinen](docs/einrichtung.md#maschinen) wählst du den Status des Geräts oder eine Steckdose, die den Stromverbrauch misst.
- Die Stromkurve zeigt auch kurze Spitzen, keine Mittelwerte. Darunter steht, welches Gerät wann lief.
- Apple TV wecken, schlafen legen und steuern, mit Wischen, Tastatur und den Apps, die man ausgesucht hat. Andere Fernseher gehen an und aus.
- Der Saugroboter fährt los und zurück zur Station. Karte und Saugstufen bleiben in seiner eigenen App.
- Sind alle weg, steht statt der Szenen da, wer wo ist und ob die Kameras laufen.
- Hängt beim Ins-Bett-Gehen etwas, merkt Hus es auch, wenn Siri oder ein Taster den Anfang gemacht hat.
- Ist in Home Assistant auch [Pleje](https://github.com/bryggers/pleje) eingerichtet, steht auf der Seite eines Geräts, was daran zu pflegen ist. Abhaken geht gleich dort.
- Mit der [Integration](https://github.com/bryggers/hus-homeassistant) erfährt Home Assistant, ob wirklich alles zu ist, was bei einem Ablauf hängt und wer aufgeschlossen hat. Assist kann dir auch sagen, wann die Waschmaschine fertig ist.

## Was man braucht

Home Assistant mit Räumen und Etagen. Lampen, Rollläden, Schlösser, Heizung, Fenster, Szenen, HomePods und Personen findet Hus selbst und sortiert sie nach Raum. Daraus zeichnet Hus einen Grundriss mit Türen, Fenstern und Möbeln. Der ist geraten. In der App schiebst du die Zimmer dorthin, wo sie wirklich sind. Wer es genau haben will, trägt die Maße aus dem [Bauplan](docs/einrichtung.md#grundriss) ein.

Was anders heißen oder gar nicht auftauchen soll, änderst du im Raum unter **Bearbeiten**. Was Hus zeigt und was nicht, etwa Lautsprecher, steht in [einer Tabelle](docs/einrichtung.md#das-zeigt-hus-das-nicht).

Ab welcher Fassung von [Home Assistant](docs/installation.md#home-assistant-verbinden) und in welchen [Browsern](docs/installation.md#welche-browser-gehen) es geht, steht in der Anleitung. Ein iPad, das bei iOS 15 stehen geblieben ist, reicht nicht.

Siri und das Kontrollzentrum kannst du mit HomeKit weiter benutzen. Hus liest den Stand aus Home Assistant.

## Installieren

**In Home Assistant OS** läuft Hus als App mit eigener Datenbank und ist sofort mit Home Assistant verbunden. Wie das geht, steht in [hus-homeassistant](https://github.com/bryggers/hus-homeassistant).

**Mit Docker** ab 24 und Compose ab 2.20, auf amd64 und arm64:

```sh
mkdir -p hus/sicherungen && cd hus
curl -LO https://raw.githubusercontent.com/bryggers/hus/main/docker/docker-compose.yml
echo 'ORIGIN=http://192.168.1.20:3200' >> .env   # Adresse dieses Rechners
chmod 600 .env
docker compose up -d
```

Öffne diese Adresse und leg das erste Konto an. Auf „Jetzt“ findest du unter **Erste Schritte** den Link **Mit Home Assistant verbinden**. Stimmt `ORIGIN` nicht mit ihr überein, klappt das Anmelden nicht. Auf demselben Rechner ist es `http://localhost:3200`.

Schloss und Tor öffnen, Mitteilungen und die App auf dem Home-Bildschirm brauchen [HTTPS](docs/installation.md#https).

## Anleitungen

- [Installation, HTTPS, OpenID Connect und Sicherung](docs/installation.md)
- [Damit „Alles zu“ stimmt](docs/installation.md#damit-alles-zu-stimmt): was Home Assistant dafür wissen muss
- [Räume, Geräte und Abläufe einrichten](docs/einrichtung.md)
- [Schnittstelle für eigene Skripte](docs/api.md)
- [Zahlen für Prometheus](docs/monitoring.md)
- [Aufbau und Sicherheit](docs/architektur.md)

## Entwickeln

Gebaut mit SvelteKit und PostgreSQL. Zum Entwickeln gibt es ein nachgespieltes Home Assistant samt Haushalt. Wie das geht, steht in [CLAUDE.md](CLAUDE.md#entwickeln), und alles zu den Tests in [docs/tests.md](docs/tests.md).

## Lizenz

[AGPL-3.0-or-later](LICENSE), dazu die [Lizenzen der Abhängigkeiten](docs/lizenzen.md).

Apple TV, Face ID, HomeKit, HomePod und Siri sind Marken der Apple Inc., Home Assistant gehört der Open Home Foundation, und Hus ist von beiden unabhängig.
