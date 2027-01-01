# Räume, Geräte und Abläufe

Hus liest Räume, Etagen und Geräte aus Home Assistant. Am meisten hilft es, dort aufzuräumen: jedes Gerät in einen Bereich, jeder Bereich
in eine Etage. Umbenennen geht dort jederzeit, auch die Entitäts-ID: Was in Hus dazu eingestellt ist, zieht nach ein paar Sekunden mit um.

Etagen mit „draußen“, „Garten“, „Hof“ oder „außen“ im Namen sind das Grundstück, im Grundriss das letzte Blatt. Eine mit „Dach“ im Namen ist
das Dach darüber, solange dort nur ein Dachboden liegt. Mit mehreren Räumen oder einem Schlafzimmer ist sie eine Etage wie jede andere.

| | |
|---|---|
| [In der App](#in-der-app) | fast alles |
| [Maschinen](#maschinen) | Geräte einrichten oder eine Messsteckdose austauschen |
| [Türen zuordnen](#türen-zuordnen) | damit „Alles zu“ stimmt und kein Rollladen jemanden aussperrt |
| [Als Datei](#als-datei) | für das, was es in der App nicht gibt, zum Aufheben und für ein anderes Hus |
| [Räume](#raeume), [Geräte](#geraete), [Abläufe](#ablaeufe), [Einstellungen](#einstellungen) | was in der Datei stehen kann, mit allen [Symbolen](#symbole) |
| [Klingel und Kamera](#klingel-und-kamera) | woran Hus merkt, dass jemand klingelt oder vor der Kamera steht |
| [Nur für einen Bildschirm an der Wand](#nur-für-einen-bildschirm-an-der-wand) | Auto, Müllabfuhr, Unterwegs und Wetter |
| [Grundriss](#grundriss), [Leuchten](#leuchten), [Licht nach Ecken](#licht) | die drei großen Einstellungen |

## In der App

**„Bearbeiten“ im Raum,** oder der Raum unter **Einstellungen:** Geräte ein- und
ausblenden, umbenennen, in einen anderen Raum stecken, sagen, welche Tür vor welchem
Rollladen liegt, was eine Innentür ist, ob ein Antrieb ein Tor ist und mit welchem Schalter eine Kamera ausgeht. Oben
im Raum steht, auf welcher Etage er liegt und welcher Sensor sagt, wie warm und wie feucht es dort ist.
Was Hus nicht zeigt, ist unten eingeklappt, zuerst auch alle Kameras, Schalter, Skripte
und Kalender. Was in keinem Raum liegt, steht unter „Ohne Raum“. Die Suche findet Geräte
auch unter dem Namen aus Home Assistant. Kann Hus eins nicht zeigen, sagt sie das. Auf der Seite eines Geräts führt „Bearbeiten“ gleich zu ihm.

**Einstellungen › Bildschirme.** Hier wählst du aus, was [an der Wand](#nur-für-einen-bildschirm-an-der-wand) steht.
Jeder Bildschirm hat seine eigene Ansicht. Verbinde ihn [per Code, mit Passwort oder über einen Anbieter](installation.md#ein-bildschirm-an-der-wand).

**Reihenfolge ändern.** Tippe unter **Einstellungen** neben der Etage auf **Sortieren**.
Schiebe die Räume mit den Pfeilen nach oben oder unten und tippe auf **Sichern**.
Im Raum geht das genauso für Geräte derselben Gruppe. **Automatisch sortieren** nimmt
die eigene Reihenfolge zurück. Offene Türen bleiben vor geschlossenen.

**Symbol wählen.** Tippe im Raum unter **Bearbeiten** auf den Namen eines Geräts.
Unter **Symbol** wählst du ein passendes Zeichen. **Von selbst** nimmt wieder den Vorschlag
von Hus. Wo das Zeichen den Zustand zeigt, etwa am Schloss, bleibt es fest.
[Manche Symbole ändern auch, was Hus tut.](#symbole)

**Licht nach Ecken.** Im Raum unter **Bearbeiten** legst du fest, welche Lampen du
[gemeinsam dimmst](#licht). Das geht unabhängig davon, wo sie im Grundriss hängen.

**Einstellungen › Grundriss:** wo die Zimmer liegen, wie groß sie sind und was für welche es sind. Hus kennt nur ihre Namen und rät den Rest. Wer es
auf den Zentimeter will, trägt [die Maße](#grundriss) in der Datei ein.

**Einstellungen › Grundriss › Leuchten:** wo die Lampen hängen und wie hell sie sind. Steht das ganze Haus mit seinen Maßen in der Datei, heißt schon
die Kachel „Leuchten“. Danach richtet sich das Licht im Grundriss. Ohne Platz leuchtet eine Lampe aus der Mitte ihres Raums. Steckt mehreres
in einer Lampe, lässt sie sich aufteilen: Deckenleuchten mit mehreren Strahlern bleiben eine, Pendel
in einer Reihe hängen einzeln. Hängen umgekehrt mehrere Leuchten an einem Schalter, bekommt die Lampe
weitere Stellen. „Kurz blinken lassen“ zeigt, welche es ist.

Die **Leuchtkraft** kommt vom Hersteller, wenn Hus das Leuchtmittel kennt: aus dem Namen des Modells
(„TRADFRI bulb E14 WS candle 470lm“) oder für einige Hue-Lampen aus einer Liste
([leuchtmittel.ts](../app/src/lib/server/ha/leuchtmittel.ts)). Wer sie verstellt, kommt mit „Zurück auf 470 lm“
wieder hin. Hinter einem Schalter, einer Steckdose oder einem Treiber weiß niemand, was leuchtet. Dort
schätzt Hus nach der Bauart, bis jemand es besser weiß: mit dem Regler oder mit `angaben.lumen` in der Datei.

**Einstellungen › Abläufe:** ein Skript oder eine Szene aus Home Assistant wählen und
sagen, was danach stimmen soll. Klappt etwas davon nicht, steht es auf „Jetzt“, auch wenn
nicht Hus das Skript gestartet hat, sondern Siri, ein Taster oder eine Automation.
Kommt das Skript an ein Schloss, ein Tor, die Alarmanlage oder einen Türöffner, auch an den Taster „Tür öffnen“ einer Sprechanlage, startet
der Ablauf von selbst nur mit Face ID, und ein Programm kann ihn gar nicht starten. Genauso, wenn Home Assistant nicht sagt, was das Skript anfasst, etwa weil es nur ein
anderes aufruft. Das bleibt so, auch wenn du das Skript später umbaust. Öffnet es nichts, lässt es sich im Ablauf ausschalten.
Manches sieht Hus nicht: was das Skript neben anderem über ein zweites oder über eine Automation öffnet, was es über `scene.apply`
stellt, und dass `cover.open_cover` mit `entity_id: all` auch das Garagentor auffährt. Dann schaltet man es dort selbst ein.
Zeigst du dasselbe Skript als Knopf in einem Raum, gilt dort dasselbe, und Kinder können es dann nicht benutzen.

**Tauschst du einen Türkontakt, ein Schloss oder ein Tor** und gibst dem neuen in Home Assistant den alten Namen, zählt es wieder für
„Alles zu“, auch wenn das alte ausgeblendet oder eine Innentür war. Alles andere bleibt eingestellt.

**Einstellungen › Maschinen.** Erwachsene richten die [Maschinen](#maschinen) für alle im Haus ein. Wer wann eine Mitteilung bekommt, wählt jede Person unter **Einstellungen › Konto**.

**Was ein Schalter tut, weiß Hus nicht, und bei einem Skript sieht es nicht alles.** Öffnet eins davon eine Tür, such es
in den Einstellungen und schalte „Nur mit Face ID“ ein. Dann geht es nur noch damit, auch in
Szenen und Abläufen, und Kinder können es gar nicht schalten. Heißt ein Schalter „Türöffner“, „Kellertür öffnen“ oder bloß „Haustür“, ist
das von selbst so, und ausschalten lässt es sich dort auch. Zeigt Home Assistant ihn als Licht an, ist er für Hus keiner, als Schloss
immer. Hast du es selbst eingeschaltet, gilt es auch für das Licht oder den Antrieb, als die Home Assistant ihn zeigt. Bei Szenen und Gruppen, zu
denen ein Schloss, ein Tor, die Alarmanlage oder so ein Schalter gehört, bleibt es immer dabei. Welcher es ist, steht in ihrem Blatt. Ist in Home Assistant nur die Gruppe ein
Garagentor, gilt es auch für jeden Antrieb darin.

**Szenen aus einer anderen Integration** (Tuya, SmartThings, TaHoma) sagen nicht, was sie tun: Vielleicht geht damit das Garagentor auf.
Hus zeigt sie deshalb erst, wenn jemand sie in den Einstellungen einblendet, und dann nur mit Face ID. Wer weiß, dass eine keine Tür
öffnet, schaltet das dort aus. Szenen, die in Home Assistant selbst angelegt sind, und die von Hue und anderen, die nur Licht kennen,
sind gleich da. Eine Szene ohne Raum steht auf „Jetzt“, bis du sie ausblendest oder ihr einen Raum gibst.

„Bist du es?“ fragt Hus beim Einrichten, wenn danach etwas Neues ohne Face ID zu schalten
wäre, ein Tor keins mehr bräuchte oder „Alles zu“ eine Tür nicht mehr sähe. Das gilt auch, wenn
du die Türzuordnung änderst oder entfernst, die Warnfrist verlängerst oder die Warnung ausschaltest.

## Maschinen

Tippe unter **Einstellungen › Maschinen** auf **Maschine hinzufügen**. Wähle das Gerät, gib ihm einen Namen und wähle den Raum.
„Automatisch“ übernimmt den Raum aus Home Assistant. Sieh dir die vorgeschlagenen Sensoren an, bevor du auf **Sichern** tippst.

- **Waschmaschine, Trockner und Spülmaschine.** Wähle unter **Status** die Meldung der Maschine oder unter **Leistung** die Messsteckdose.
  Bei beidem zählt der Stromverbrauch, solange die Steckdose Werte liefert. Fehlt der Status in der Auswahl, öffne die Seite noch einmal, während die Maschine läuft.
  Kennt sie die Endzeit, wähle unter **Fertig um** den Sensor mit der Uhrzeit. Sonst kann Hus die Zeit [am Stromverbrauch schätzen](oberflaeche.md#bis-wann-eine-maschine-läuft).
- **Backofen und Dampfgarer.** Wähle unter **Heizt** den Betriebszustand oder einen Sensor, der „an“ meldet, solange das Gerät heizt.
- **Kaffeemaschine.** Soll Hus nur anzeigen, wann sie läuft, genügt ihr Status. Zum Schalten wähle den Schalter.
  Meldet die Maschine etwa, dass sie entkalkt, wähle unter **Programm** den Text dafür.
  Dazu kannst du die Endzeit und unter **Wartet auf** den nächsten Handgriff auswählen.
- **Gartenpumpe.** Wähle den Schalter. Unter **Läuft** gehört der Sensor hin, der meldet, dass der Motor arbeitet. Dann kannst du die Leistung
  anzeigen und dich nach 1 bis 48 Stunden ohne Pause warnen lassen. **Not-Aus** meldet, wenn die Pumpe sich selbst abschaltet.
  Ist der Schalter unter **Saison** aus, blendet Hus die Pumpe aus.
- **USV.** Wähle unter **Auf Akku** einen Sensor, der bei Stromausfall „an“ meldet. Dazu passen die Ladung in Prozent, die Restzeit in Minuten
  und die Uhrzeit, zu der das angeschlossene Gerät herunterfährt.

**Eine neue Messsteckdose** wählst du an der vorhandenen Maschine unter **Leistung**. So behalten alle ihre Mitteilungen und die Maschine bleibt in den Abläufen.
Zum Entfernen tippe auf die Maschine und dann auf **Maschine entfernen**. Prüft ein Ablauf die Maschine, nimm sie zuerst aus dem Ablauf.
Bei Kaffeemaschine und Pumpe löst **Zuordnung entfernen** die Verbindung zu den Sensoren. Der Schalter bleibt in Hus.
Mit **Rückgängig** holst du den Eintrag zurück. In Home Assistant ändert sich dabei nichts.

## Türen zuordnen

Wähle für Schloss, Tor und Rollladen den passenden Kontakt.

| | Wo du es sagst | Damit | Ohne |
|---|---|---|---|
| **Schloss** | in den Einstellungen nach „Türen durchgehen“ suchen, oder im Blatt des Schlosses „Tür dazu“ | schließt Hus nur ab, wenn sie zu ist | kennt Hus nur den Riegel. Es fährt ihn auch bei offener Tür aus und weiß nicht, dass sie offen steht |
| **Tor** | unter „Türen durchgehen › Torkontakte“ oder beim Tor unter „Kontakt am Tor“ | erkennt Hus auch, wenn du das Tor mit dem Handsender öffnest oder schließt | kennt Hus nur die Meldung des Antriebs |
| **Rollladen** | unter „Türen durchgehen › Rollläden“ oder im Blatt des Rollladens „Tür davor“ | bleibt er oben, solange sie offen steht, auch wenn alle anderen herunterfahren | fährt er herunter und sperrt aus, wer gerade auf der Terrasse sitzt |

Hängt am Gerät eines Schlosses ein Türkontakt, wie bei Nuki, gehört er von selbst dazu.

Wähle am Tor einen Kontakt, der nur dann „zu“ meldet, wenn das Tor ganz geschlossen ist. Prüfe das mit dem Handsender auf der Seite „Türen“.
Ein offenes Tor zählt einmal, auch wenn der Kontakt in Hus zu sehen ist. Meldet eine Seite „offen“ oder fährt das Tor, bleibt es offen.
Fehlt die Rückmeldung des Kontakts oder ist sie zu alt, gilt das Tor nie als zu. Melde dich zum Zuordnen, Wechseln oder Entfernen des Kontakts auf Nachfrage noch einmal an.

Auch für Vorhänge, Jalousien, Plissees und Rollos kannst du eine Tür wählen. Bei verschiedenen Arten steht über der Auswahl
„Sonnenschutz“. Steht die Tür offen, schließt Hus auch den Vorhang davor nicht.
Zeigt Hus etwa ein Plissee statt eines Rollos, öffne in den Einstellungen den Raum und den Antrieb. Wähle unter „Das ist“ die passende Art und tippe auf „Sichern“.
„Automatisch“ zeigt in Klammern, was Hus anhand der Angaben aus Home Assistant erkennt. Die Tür davor bleibt bei einem Wechsel zugeordnet.

Hus fragt in den ersten Schritten nach, sobald es Kontakte zur Auswahl gibt.
Die Kontakte aus demselben Raum stehen zuerst in der Liste. Hängt der Rollladen vor einem Fenster, wähle
„keine Tür“. Hus ordnet einem Rollladen nie von selbst eine Tür zu.

War „zu“ die letzte Meldung und kommt drei Tage lang keine neue, warnt Hus und
schließt das zugehörige Schloss nicht ab. Der Rollladen fährt beim Schließen aller Rollläden
nicht mit. Wenn du ihn einzeln schließen willst, schau vorher nach der Tür. Lautet die letzte
Meldung „offen“, lässt Hus ihn auch einzeln oben. Die Frist änderst du am Kontakt unter
„Ohne Meldung warnen“. [Wann die Warnung hilft](installation.md#damit-alles-zu-stimmt).

So ordnest du die Türen in der Datei zu.

```json
{ "geraete": {
	"lock.haustuer": { "angaben": { "tuer": "binary_sensor.haustuer" } },
	"cover.rollladen_terrasse": { "angaben": { "tuer": "binary_sensor.terrassentuer" } }
} }
```

**Skripte und Automationen in Home Assistant müssen die Tür selbst prüfen.** Das gilt auch,
wenn du ein Skript aus Hus startest. Prüfe die Tür, bevor das Skript einen Rollladen
senkt oder abschließt. Steht die Tür offen, fährt der Riegel ins Leere und das Schloss hält sich
für zu. Eine Bedingung direkt vor `lock.lock` verhindert das.

```yaml
- if:
    - condition: state
      entity_id: binary_sensor.garagentuer
      state: "off"
  then:
    - action: lock.lock
      target:
        entity_id: lock.garagentuer
```

### Das zeigt Hus, das nicht

| Aus Home Assistant | In Hus |
|---|---|
| Lampen, Rollläden, Markisen | von selbst, sobald sie einen Bereich haben. Ohne stehen sie in den Einstellungen unter „Ohne Raum“ |
| Tore, Schlösser | von selbst |
| Türen und Fenster | von selbst. Die von Kühlschrank, Waschmaschine, Schrank und Briefkasten nur, wenn du sie einblendest |
| Szenen | von selbst. Die [einer anderen Integration](#in-der-app) erst, wenn du sie einblendest |
| Personen | von selbst: zu Hause oder unterwegs. Ist ihnen in Home Assistant kein Handy zugeordnet, fehlen sie |
| Heizung und Klimaanlage | von selbst, sobald sie einen Bereich haben: das Ziel, dazu an und aus, wo das Gerät es kann. Keine Lüfterstufen |
| Rauch-, Gas-, Kohlenmonoxid- und Wassermelder, Alarmanlage | von selbst, aber zu sehen ist nur, wenn etwas anschlägt. Quittieren und scharf schalten geht hier nicht |
| Apple TV | von selbst, mit Fernbedienung |
| [HomePods](#homepods) | mit der Integration „Apple TV“ von selbst, auch bei Wiedergabe über Music Assistant mit zweiter Kennung |
| [Ventile](#beregnung) | wenn du sie einblendest. „Starten“ nur mit Gardena smart system, „Stopp“ auch mit anderen Ventilen |
| Andere Fernseher | von selbst: an, aus und was läuft. Ein Chromecast sagt nicht, ob er einer ist, den blendest du ein. Zwei Fernseher im selben Raum bleiben einzeln bedienbar. Nur mit gemeinsamer Gerätekennung fasst Hus zwei Einträge zusammen |
| Saugroboter | von selbst, mit „Starten“ und „Zur Station“. Keine Karte, keine Saugstufen |
| Mähroboter | von selbst, nur zum Ansehen |
| Schalter, Steckdosen, Ventilatoren, Luftbefeuchter | wenn du sie einblendest: an und aus |
| Kameras, Skripte, Kalender | wenn du sie einblendest |
| Waschmaschine, Trockner, Spülmaschine | unter [Einstellungen › Maschinen](#maschinen) |
| Temperatur und Luftfeuchte | je Raum ein Wert |
| Wetter | von selbst aus dem Wetterdienst, an der Wand und als Sonne im Grundriss |
| Strom, Sonne, Speicher | aus dem Energie-Dashboard, unter „Energie“ |
| Klingel, Personensensor der Kamera, Paketablage | unter [Einstellungen › Klingel und Kamera](#klingel-und-kamera) |
| Tank oder Akku, Müllabfuhr und wer unterwegs ist | unter [Einstellungen › Bildschirme](#nur-für-einen-bildschirm-an-der-wand) |
| Backofen, Dampfgarer, Kaffeemaschine, Gartenpumpe und USV | unter [Einstellungen › Maschinen](#maschinen) |
| Lautsprecher, Bewegungsmelder, andere Taster, Luftqualität und alles andere | nein |

**Eine Lampe an Zwischenstecker oder Relais** ist in Home Assistant ein Schalter. Dann fehlt sie im Grundriss, in der Zahl der Lichter und bei „Alle aus“,
und Kinder dürfen sie nicht schalten. Stell sie dort um: Einstellungen › Geräte & Dienste › Entitäten, die Entität öffnen, Zahnrad, **Anzeigen als** auf
**Licht**. Nach ein paar Sekunden ist sie auch hier eine Lampe, in dem Raum, in dem der Schalter hing. War der hier schon eingeblendet, steht er noch daneben, dann blende ihn aus.
`"art": "licht"` in der Datei hilft nicht: Home Assistant schaltet einen Schalter nicht als Licht.

**Gruppen** zeigt Hus nicht neben ihren Lampen. Heißen die wie die Gruppe („Esstisch 1“ bis „3“), steht nur sie da, sonst stehen die Lampen einzeln.
Hat in Home Assistant nur die Gruppe einen Bereich, steht sie für alle darin.

### Was als Tür, Tor und Fenster zählt

„Alles zu“ sagt Hus nur über das, was es kennt. Was eine Tür, ein Tor oder ein Fenster ist, sagt in Home Assistant die
Klasse. Sie steht in den Einstellungen der Entität unter „Anzeigen als“, und dort lässt sie sich auch ändern.

| Entität | Klasse („Anzeigen als“) | In Hus |
|---|---|---|
| `binary_sensor` | Tür, Fenster, Garagentor, Öffnung (`door`, `window`, `garage_door`, `opening`) | Tür oder Fenster, zählt |
| `sensor` | keine, aber er nennt seine Stellungen (`closed`, `tilted` oder `tilt`, `open`) | Fenstergriff mit „gekippt“, zählt |
| `cover` | Garagentor, Tor, Tür (`garage`, `gate`, `door`) | Tor: zählt, öffnet nur mit Face ID |
| `cover` | Fenster (`window`) | Fenster mit Antrieb: zählt, öffnet nur mit Face ID, fährt nie mit den Rollläden. Z-Wave und Somfy MyLink nennen auch Rollläden so, da entscheidet der Name |
| `cover` | Markise (`awning`) | Markise: fährt nur einzeln, zählt nicht |
| `cover` | Vorhang (`curtain`), Jalousie (`blind`), Sonnenschutz (`shade`) | Vorhang, Jalousie oder Plissee. Enthält der Name bei `shade` in Home Assistant das Wort „Rollo“, zeigt Hus ein Rollo. Sie fahren mit den Rollläden und zählen bei „Alles zu“ nicht mit |
| `cover` | alles andere | Rollladen, zählt nicht. Heißt er wie ein Tor, ist er eins (siehe unten). Kann er Lamellen drehen, wie ein Raffstore, lassen sie sich im Raum darunter stellen |

In Hus steht alles davon auf einer Seite: in den Einstellungen nach „Türen durchgehen“ suchen. Vorn steht dort, wobei Hus nicht sicher ist.

- **Fehlt einem Kontakt die Klasse,** zeigt Hus ihn nicht von selbst. Er steht im Raum unter „Bearbeiten“ und in der Suche. Blendest du ihn
  ein, zählt er. Dasselbe gilt für einen Griff, der nicht dazusagt, welche Stellungen er kennt.
- **Kühlschrank, Waschmaschine, Schrank und Briefkasten** zählen nicht, auch wenn Home Assistant dort eine Tür kennt. Hus sieht es am Namen, am Modell
  oder daran, was sonst am selben Gerät hängt. Unter „Türen durchgehen“ stehen sie für sich, falls es sich irrt. Hängt ein Sensor inzwischen woanders, gib ihm in Hus
  oder in Home Assistant einen neuen Namen: Dann zählt nur noch der.
- **Heißt ein Antrieb wie ein Tor,** erkennt Hus ihn zum Beispiel an „Hoftor“, „Kipptor“, „Schranke“, „Gate“, „Portail“, „Garageport“, „Garagepoort“, „Cancello“, „Portón“, „Portão“ oder „Brama“. Auch dann, wenn unter „Anzeigen als“ Rollladen steht, aber nicht bei Markise oder Fenster. Heißt er
  „Garage“, „Hofeinfahrt“ oder „Haustür“, gilt das nur, solange dort nichts steht oder an seinem Relais alles Rollladen heißt (Shelly). Ohne
  Klasse genügt auch, dass er in der Garage hängt: in einem Raum, der so heißt, in Home Assistant ihr Symbol trägt oder im Grundriss eine ist. Liegt es falsch, stell es in seinem Blatt unter „Das ist“ richtig.
- **Auch Türöffner** erkennt Hus an Namen und Kennungen wie „Gâche électrique“, „Døråbner“, „Deuropener“ oder „Apriporta“. Prüfe bei Schaltern und Szenen, die eine Tür öffnen, ob „Nur mit Face ID“ eingeschaltet ist.
- **Heißt ein Tor später anders,** etwa „Links“, bleibt es ein Tor, bis du dort etwas anderes sagst. Dasselbe gilt für einen Türöffner.
- **Hängt am Gerät eines Schlosses ein Türkontakt,** wie bei Nuki, gehört er von selbst dazu. Sonst wähl ihn beim Schloss unter „Tür dazu“ aus.
  Ohne ihn weiß Hus nur vom Riegel und nicht, ob die Tür zu ist.
- **Zählt eine Tür, die nur ins Nebenzimmer führt,** mach sie zur Innentür.
- **Meldet sich ein Funktor nicht zurück,** kannst du ihm [einen Kontakt zuordnen](#türen-zuordnen). Ohne Kontakt gilt es nie als zu.
  Auch mit Kontakt fragt Hus beim Schließen nach dem Passkey. Manche Antriebe öffnen und schließen mit demselben Impuls.
- **Verlangt ein Schloss einen Code,** gehört er in Home Assistant in die Einstellungen der Entität, als „Standardcode“. Hus fragt nie danach.

## Als Datei

Unter **Einstellungen › Technik** kannst du die **Einrichtung als Datei** sichern, ergänzen oder auf ein anderes Hus übertragen.
Zugangsdaten stehen nicht darin.

**Sichern, darin ändern, laden.** Oder du schreibst nur die Stelle, um die es geht: Eine Datei ergänzt, was schon da ist, und lässt alles andere in Ruhe.
Bevor sie gilt, zeigt Hus, was sich ändert, was dabei wegfällt und was es in diesem Haus nicht gibt, mit dem, was fast genauso heißt. Danach steht unten „Rückgängig“.

### Das Gerüst

```json
{
	"raeume": {
		"bad": { "name": "Badezimmer", "rang": 3 }
	},
	"geraete": {
		"light.flur": { "name": "Flurlicht", "symbol": "licht-decke" },
		"switch.brunnen": { "sichtbar": true, "symbol": "pumpe", "angaben": { "lang": "Brunnen im Garten" } }
	},
	"ablaeufe": [
		{ "id": "gute-nacht", "name": "Gute Nacht", "entity": "script.gute_nacht" }
	],
	"einstellungen": {
		"rollladen_mitte": 30,
		"wetter": "weather.zuhause"
	}
}
```

Was du nicht brauchst, lässt du weg, einer der vier Teile genügt. Jedes Beispiel auf dieser Seite ist eine ganze Datei, die Hus annimmt. Nur die Kennungen sind
aus einem erfundenen Haus. Alles auf einmal zeigt [werkzeuge/spielhaus.json](../app/werkzeuge/spielhaus.json).

**Welche Kennung ein Raum hat,** steht in Hus am Ende seiner Adresse (`/raeume/wohnzimmer`) und in Home Assistant in den
Bereichseinstellungen als „Bereich-ID“. Umlaute gibt es darin nicht, aus „Küche“ wird `kuche`. Bei einer Etage ist es die „Etagen-ID“
unter „Etage bearbeiten“. Kennt Home Assistant keine Etagen, heißt die eine, auf der dann alles liegt, `ohne`. Ein Gerät heißt wie seine
„Entitäts-ID“.

### Was eine Datei ändert

Was sie nennt, gilt danach so, wie es dort steht. Wie viel auf einmal ersetzt wird, hängt davon ab, was es ist:

| In der Datei | Ersetzt wird |
|---|---|
| `raeume`, `geraete` | jedes Feld für sich, auch jedes in `angaben`. Wer einem Schloss einen Namen gibt, nimmt ihm nicht seine Tür |
| `grundriss` | auf jeder Etage jeder Schlüssel für sich: Mit neuen `moebel` bleiben Räume und Türen. Dazu jede Art eines Zimmers und jedes Feld von `himmel`. Eine Etage mit `zeilen` gilt ganz, und ein Raum steht danach nur noch im Plan der Etage, die ihn nennt |
| `leuchten` | jede Lampe, mit allem, was an ihr steht: Nennst du nur `lumen`, verliert sie ihren Platz |
| `licht` | jeder Raum, mit allem, was an ihm steht |
| `ablaeufe` | jeder Ablauf, den die Datei nennt, mit allem, was an ihm steht. Die anderen bleiben |
| jede andere Einstellung | das Ganze |

`null` nimmt etwas weg, und es gilt wieder, was Hus von selbst nimmt. Das geht überall: mit einem ganzen Eintrag, einem Feld, einer Angabe, einer Etage oder einem Raum darauf. Steht in einem Eintrag nur `null`,
bleibt alles andere an ihm, auch wo sonst das Ganze ersetzt wird. Diese Datei nimmt weg, was zur Pumpe eingestellt ist, dem Schloss seine Namen, dem Auto den Preis und dem Grundriss das Obergeschoss:

```json
{
	"geraete": { "switch.pumpe": null, "lock.haustuer": { "name": null, "angaben": { "lang": null } } },
	"einstellungen": { "auto": { "preis": null }, "grundriss": { "etagen": { "og": null } } }
}
```

Eine Zeile nur aus der Datei zu löschen, genügt dafür meist nicht: Was für sich ergänzt wird und in der Datei fehlt, bleibt. Listen wie `tueren` gelten, wie sie dastehen. Soll eine Tür weg, schreibst du die
anderen. Einen Ablauf löscht man in der App.

**Eine gesicherte Datei** stellt wieder her, was darin steht. Was seitdem dazukam, bleibt auch hier.

Höchstens 500 Räume, 5000 Geräte und 100 Abläufe, im Grundriss 12 Etagen zu je 60 Räumen, zusammen 1 MB.

### Ohne laufendes Hus

Startet Hus nicht, geht dasselbe auf der Kommandozeile, im Ordner mit der `docker-compose.yml`:

```sh
docker compose run --rm -T hus node --experimental-strip-types werkzeuge/einrichtung.ts --lesen > einrichtung.json
docker compose run --rm -T hus node --experimental-strip-types werkzeuge/einrichtung.ts < einrichtung.json
docker compose restart hus
```

Die erste Zeile sichert, die zweite lädt, und erst nach der dritten gilt es. Geprüft wird wie in der App, aber was dabei wegfiel, steht erst danach da, und es gibt kein „Rückgängig“. Was es in diesem Haus nicht
gibt, fällt hier nicht auf. Sichere also vorher.

### `raeume`

Schlüssel ist die Kennung des Bereichs.

| Feld | Was |
|---|---|
| `sichtbar`, `name`, `rang` | zeigen, anders nennen, Reihenfolge in der Etage |
| `etage` | Kennung einer Etage, oder `dach`, `draussen`. Ohne Angabe gilt die aus Home Assistant |
| `gross` | im Grundriss über die ganze Breite, solange die Einrichtung für seine Etage keinen nennt. Der erste steht an der Wand für „drinnen“ |
| `temperatur`, `feuchte` | Sensor, wenn Hus den falschen nimmt. Ohne Angabe gilt der, der in Home Assistant am Bereich steht, sonst sucht Hus einen |

### `geraete`

Schlüssel ist die Entity.

| Feld | Was |
|---|---|
| `sichtbar`, `name`, `raum`, `rang` | zeigen, anders nennen, in welchen Raum es gehört, Reihenfolge. Was keinen `rang` hat, zählt wie 100 |
| `symbol` | eins von [diesen](#symbole) |
| `art` | was es ist, nur wo Hus es nicht oder falsch erkennt ([Tabelle](#arten)) |
| `angaben.lang` | der Name im Satz: „Garagentür“ statt „Schloss Garage“ |
| `angaben.torkontakt` | Öffnungskontakt an einem einzelnen Tor, etwa `binary_sensor.garagentor`. Bei einem Fenster mit Antrieb oder einer Torgruppe gibt es diese Wahl nicht |
| `angaben.behang` | `rollladen`, `vorhang`, `jalousie`, `plissee` oder `rollo`. Ohne Angabe erkennt Hus die Art selbst |
| `angaben.tuer` | die Öffnung vor einem Rollladen oder an einem Schloss, auch eine Gruppe ([Türen zuordnen](#türen-zuordnen)). Eine Markise hat keine. Meldet sich ein Griff doppelt, zählt sein zweiter Kontakt von selbst mit. `false` heißt „keine Tür“. Bei einem Schloss gilt dann auch der Kontakt am selben Gerät nicht |
| `angaben.meldetage` | nach wie vielen Tagen ohne Meldung Hus beim Tür- oder Fensterkontakt warnt. Möglich sind 1, 3 (Voreinstellung), 7, 14 und 30 Tage. 0 schaltet die Warnung aus |
| `angaben.form` | `fenster`, `terrasse`, `tuer` |
| `angaben.innen` | Innentür, zählt nicht zu „Alles zu“. `false`: Sie führt nach draußen, und Hus fragt nicht mehr |
| `angaben.nur_weg` | bei einer Tür oder einem Fenster, auch einem mit Antrieb: Offen fällt es nur auf, wenn alle weg sind, auch nachts. Dasselbe gilt für ein Schloss, bei dem genau diese Tür als `tuer` eingetragen ist, nur dass es klemmt, steht nachts immer da. Gut für die Tür zum Garten. Bei einer Person: Sie steht auf „Jetzt“ nur da, wenn sie unterwegs ist |
| `angaben.paket` | bei einer Tür oder einem Fenster: Dahinter legen Boten Pakete ab. Der Wert ist der Ort in einem Satz, „im Schuppen“. Klingelt es und geht sie danach kurz auf, während niemand da ist, kommt die Mitteilung „Paket im Schuppen“. Dafür muss Hus die [Klingel](#klingel) kennen |
| `angaben.paket_tuer` | was dabei aufgeht, im Satz: „danach ging der Schuppen kurz auf“. Ohne Angabe „die Tür“ |
| `angaben.zweck` | bei einem Schalter: `kameras`, `gaeste` oder `abwesend` ([was das bewirkt](#zweck)) |
| `angaben.schalter` | bei einer Kamera: der Schalter, mit dem sie an- und ausgeht. Ist er aus, zeigt Hus kein Bild |
| `angaben.person`, `angaben.ort` | bei einer Kamera: der Sensor, der „an“ meldet, wenn sie eine Person sieht (`binary_sensor.…`), und wo das ist, als Ort in einem Satz: „im Garten“. Dann kommt die Mitteilung „Person im Garten“, mit Bildern von genau diesem Moment |
| `angaben.laeuft`, `angaben.leistung`, `angaben.stoerung` | bei einem Schalter, an dem eine Maschine hängt: woran man sieht, ob sie arbeitet (`binary_sensor.…`), was sie zieht (in W, kW oder MW) und ob sie sich selbst abgeschaltet hat. Mit `stoerung` kommt dann auch eine Mitteilung: „Gartenpumpe: Not-Aus“ |
| `angaben.heizt`, `angaben.heizt_ab` | bei einem Thermostat (`climate.…`): woran Hus merkt, dass es heizt, wenn das Thermostat es nicht sagt. Ein Sensor (`binary_sensor.…`), der `on` ist, oder zusammen mit `heizt_ab` (Watt, 1 bis 10000) die Leistung am Stecker. Hus rechnet kW und MW in Watt um. Fehlt die Einheit, nimmt Hus Watt an. Dann kommt eine Mitteilung beim Anlaufen und beim Ende, und unter „Jetzt“ steht es, solange es läuft. Mit `ort` („im Büro“) heißt sie „Heizung im Büro ist an“ |
| `angaben.dauerlauf` | dazu: Nach so vielen vollen Stunden ohne Pause (1 bis 48) läuft sie zu lange. Dann kommt eine Mitteilung, und auf „Jetzt“ steht „Ausschalten“ daneben. Braucht `laeuft` |
| `angaben.leistung` | bei Spülmaschine, Waschmaschine und Trockner (`art: maschine`, `symbol` `spuelmaschine`, `waschmaschine` oder `trockner`): was die Steckdose misst, in W, kW oder MW. Daran sieht Hus, ob sie laufen und [bis wann](oberflaeche.md#bis-wann-eine-maschine-läuft), solange die Steckdose Werte liefert |
| `angaben.fertig_um` | bei denselben drei: ein Sensor mit dem Zeitpunkt, zu dem sie fertig ist (`device_class: timestamp`), wenn sie es selbst weiß |
| `angaben.programm`, `angaben.fertig_um`, `angaben.wartet` | bei einem Schalter, an dem eine Maschine hängt, die sich ab und zu selbst pflegt, etwa eine Kaffeemaschine: das Programm als Tätigkeit („entkalkt“), wann es fertig ist (`device_class: timestamp`) und auf welchen Handgriff sie wartet („Wassertank füllen“). Läuft keins, melden alle drei `unknown`. An der Wand steht das Programm [in der Mitte](oberflaeche.md#an-der-wand) |
| `angaben.fertig_um`, `angaben.zuletzt`, `angaben.liter`, `angaben.stoerung` | bei einem Ventil: Sensoren dafür, wann es wieder zugeht, wann es zuletzt lief und wie viele Liter dabei flossen, und ein `binary_sensor`, der „an“ meldet, wenn etwas nicht stimmt |
| `angaben.nur_wenn` | bei einem Schalter oder Ventil: Ist diese Entity `off`, zeigt Hus es nicht. Gut für alles, was nur eine Saison lang da ist |
| `angaben.ladung`, `angaben.rest`, `angaben.aus_um` | bei einer USV (`art: maschine`, `symbol: usv`, die Entity ist an, solange sie auf Akku läuft): Entities für die Ladung in Prozent, die Restzeit in Minuten und die Uhrzeit, zu der herunterfährt, was an ihr hängt (`device_class: timestamp`). Hängt auch Hus daran, sagt es vorher, wann es ausgeht. Ohne `aus_um` nennt es die Restzeit |
| `angaben.freigabe` | „Nur mit Face ID“, für Schalter, Skripte und Szenen. `false`: Es öffnet keine Tür, auch wenn es so klingt, das Skript an ein Schloss kommt oder niemand sagt, was die Szene tut |
| `angaben.leise` | läuft oft kurz (Zuheizer, Kaffeemaschine), steht nur im Raum |
| `angaben.lumen` | bei einer Lampe: was auf der Packung steht, 5 bis 10000. Für Leuchtmittel, die Hus nicht genau kennt: Zigbee2MQTT führt unter 9290012573A etwa Kerzen mit 470 und Birnen mit 806 lm. Kommt ein anderes hinein, das Hus kennt, gilt dessen Angabe, sonst muss die Zahl mit |
| `angaben.platz` | wo der [HomePod](#homepods) auf der Etage steht, in Metern von links und von oben. Ohne Angabe sucht Hus einen Platz im Raum |
| `angaben.radius` | wie weit die Schallwellen im Grundriss reichen, 0,5 bis 6 Meter in Zehntelschritten. Ohne Angabe 2,5 Meter |
| `angaben.musik_assistant` | die zweite Kennung desselben HomePods in Music Assistant |
| `angaben.oben` | bei einem Fernseher: Am iPhone steht er ganz oben auf „Jetzt“, `true` oder nur [zu bestimmten Zeiten](#fernseher-ganz-oben) |
| `angaben.pflege` | die Nummer des Geräts in Pleje, `false` heißt: dort gibt es dazu nichts ([unten](#pflege-aus-pleje)) |

Eine Szene in einem Raum steht auf „Jetzt“, wenn ihr `rang` unter 100 liegt, sonst in ihrem Raum. Ohne Raum steht sie immer auf „Jetzt“.

#### Arten

Kameras, Schalter, Skripte und Kalender zeigt Hus erst, wenn du sie einblendest. Welche Art das ist, weiß es dann von selbst.

| `art` | In Hus | Passt zu | Von selbst |
|---|---|---|---|
| `licht` | ein Schieber, im Grundriss sein Schein | `light`, `group` | jede Lampe in einem Raum |
| `rollladen` | hängt in der Front und fährt mit den anderen | `cover`, `group` | jeder Antrieb in einem Raum, der nichts anderes ist |
| `markise` | eine eigene Zeile, fährt nur einzeln | `cover`, `group` | mit der Klasse `awning`, in einem Raum |
| `tor` | öffnet nur mit Face ID und zählt für „Alles zu“. Mit `angaben.form` `fenster` ist es ein Fenster mit Antrieb | `cover`, `group` | siehe [Türen](#was-als-tür-tor-und-fenster-zählt) |
| `schloss` | auf- und abschließen, auf nur mit Face ID | `lock` | jedes Schloss |
| `oeffnung` | Tür oder Fenster, zählt für „Alles zu“ | `binary_sensor`, `sensor` | mit der passenden Klasse. Ohne sie macht genau das einen Kontakt zur Tür |
| `klima` | Heizung oder Klimagerät | `climate`, `group` | jedes |
| `schalter` | an und aus | `switch`, `input_boolean` und anderem, was an- und ausgeht | nach dem Einblenden, die ersten beiden |
| `szene` | ein Knopf | `scene`, `script` | Szenen aus Home Assistant, Skripte nach dem Einblenden |
| `person` | wer da ist | `person` | jede, der in Home Assistant ein Gerät zugeordnet ist |
| `maschine` | läuft oder läuft nicht. Was es für eine ist, sagt das `symbol` | alles, was an und aus kennt oder seinen Zustand nennt | nie |
| `kalender` | sein nächster Termin auf „Jetzt“ | `calendar` | nach dem Einblenden |
| `homepod` | [Musik im Raum](#homepods) | `media_player` | HomePods über „Apple TV“ |
| `tv` | ein Fernseher: an, aus und was läuft. Ein Apple TV hat dazu die Fernbedienung | `media_player`, `group` | jeder Apple TV und jeder, der in Home Assistant die Klasse Fernseher hat. Ein Chromecast nach dem Einblenden |
| `kamera` | ihr Bild im Raum und unter „Türen“ | `camera` | nach dem Einblenden |

Schlösser, Szenen und was in Home Assistant selbst Tor heißt, bleiben, was sie sind.

#### Zweck

Mit einem `zweck` steht ein Schalter auf „Jetzt“ unter „Haus“ statt in seinem Raum, und wer ihn umlegt, steht im Protokoll.

| `zweck` | Dazu |
|---|---|
| `kameras` | Er steht auch unter „Türen“ bei den Kameras, mit „an“ oder „aus“ und seit wann. Ist er aus und niemand zu Hause, meldet es „Jetzt“, mit „Einschalten“ daneben |
| `gaeste` | Gibt [Gästen](installation.md#gäste) Zugang, solange der Schalter an ist |
| `abwesend` | Was der Schalter bewirkt, steht in Home Assistant |

#### Symbole

Von selbst nimmt Hus eins nach Art und Name. Diese gibt es:

![Alle Symbole mit ihrem Namen](bilder/symbole.svg)

Manche sagen auch etwas: `muell` macht einen Kalender zum [Müllkalender](#muell), `mond` eine Lampe zum Nachtlicht, das an bleiben darf. Bei einer `maschine` richtet sich
nach dem Symbol, welches Möbel im Grundriss läuft, und nur `waschmaschine`, `trockner` und `spuelmaschine` melden sich, wenn sie fertig sind.

#### Beregnung

**Eine Zone der Beregnung** ist ein Ventil. Hus zeigt es erst, wenn man es einblendet. „Starten“ gibt es nur mit der Integration
`gardena_smart_system`: Sie nimmt eine Dauer an, und das Ventil schließt danach selbst. Alle anderen lassen sich in Hus nur schließen.

```json
{ "geraete": { "valve.beet": { "sichtbar": true, "name": "Beet", "raum": "garten", "angaben": {
  "fertig_um": "sensor.beet_watering_end", "stoerung": "binary_sensor.beet_stoerung",
  "nur_wenn": "input_boolean.pumpe_saison" } } } }
```

**Regner** setzt man in der App (Einstellungen › Räume › Garten › „Regner im Grundriss“). In der Datei stehen sie unter
`einstellungen` als `regner`, eine Liste. Sie brauchen einen Garten im [Grundriss](#grundriss). Eine Datei mit einer Regnerliste ersetzt alle bisherigen Regner. Die Vorschau nennt jeden, der wegfällt.

```json
{ "einstellungen": { "regner": [
  { "id": "r1", "modell": "t380", "ventil": "valve.beet", "raum": "garten", "ort": [0.1, 0.9], "richtung": 45, "form": "kreis", "weit": 8, "winkel": 90 },
  { "id": "r2", "modell": "os140", "raum": "garten", "ort": [0.7, 1], "richtung": 0, "form": "eck", "vor": 7, "hinter": 0, "breit": 6 }
] } }
```

`modell` ist `os140`, `t380` oder `anderer`. `ort` ist der Anteil in Breite und Tiefe des Gartens, `richtung` sind Grad: 0 ist oben auf dem Blatt,
90 rechts. Alles andere sind Meter und Grad.

**Eine Gartenpumpe** ist ein Schalter mit Begleitern. Den Helfer für die Saison schaltet eine Automation in Home
Assistant, im Winter verschwindet sie damit von selbst:

```json
{ "geraete": { "switch.pumpe": { "sichtbar": true, "symbol": "pumpe", "raum": "garten", "angaben": {
	"laeuft": "binary_sensor.pumpe_laeuft", "leistung": "sensor.pumpe_leistung",
	"stoerung": "binary_sensor.pumpe_not_aus", "dauerlauf": 3, "nur_wenn": "input_boolean.pumpe_saison"
} } } }
```

#### Weitere Beispiele

**Eine Waschmaschine** trägst du in der App ein: Einstellungen › Maschinen › Maschine hinzufügen. Misst ihre Steckdose, steht danach das hier in der Datei:

```json
{ "geraete": { "sensor.waschmaschine_leistung": { "sichtbar": true, "art": "maschine", "symbol": "waschmaschine", "name": "Waschmaschine", "angaben": { "leistung": "sensor.waschmaschine_leistung" } } } }
```

Wählst du dazu einen **Status**, steht davor die Entity, die meldet, ob die Maschine läuft, etwa `binary_sensor.waschmaschine`. Sie gilt nur, wenn sich die Steckdose nicht meldet.

**Ohne Messung** geht es auch, wenn die Maschine selbst sagt, was sie tut, etwa über Home Connect, Miele, SmartThings, LG, Whirlpool oder Electrolux. Dann ist die Entity ihr Betriebszustand („run“, „finished“).
Kennt Hus ein Wort nicht, steht es so da, statt „aus“. Ein eigener Sensor, der nur an und aus kennt, genügt ebenso, sie ist dann drei Minuten nach „aus“ fertig. Die Mitteilung kommt auch so. Kennt sie die Endzeit, steht die an der Wand:

```json
{ "geraete": { "sensor.waschmaschine_operation_state": { "sichtbar": true, "art": "maschine", "symbol": "waschmaschine", "name": "Waschmaschine", "angaben": { "fertig_um": "sensor.waschmaschine_program_finish_time" } } } }
```

Für eine Schätzung aus dem Stromverbrauch braucht Hus mindestens fünf frühere Durchgänge. Mit `VM_URL` ([installation.md](installation.md)) liest es sie aus den letzten 200 Tagen, sonst aus den zehn, die Home
Assistant aufhebt, und lernt ab da dazu, bis es neu startet.

Die [Hus-Integration für Home Assistant](https://github.com/bryggers/hus-homeassistant) legt für jede dieser Maschinen einen Sensor an, etwa „Waschmaschine fertig um“.
Du kannst ihn im Dashboard anzeigen oder als Zeitauslöser verwenden. Die Vorhersage kann sich ändern. Soll eine Automation erst laufen, wenn die Maschine aufhört, warte beim Attribut `running` auf den Wechsel von `true` zu `false`.
Gib den Sensor in Home Assistant unter „Einstellungen › Sprachassistenten“ für Assist frei. Dann kannst du fragen „Wann ist die Waschmaschine fertig?“ oder „Wann ist der Trockner im Keller fertig?“

**Eine Kaffeemaschine**, die über Home Connect mehr sagt als an und aus. `laeuft` ist an, solange sie brüht: Dann fällt sie im Grundriss auf (Möbel `kaffeemaschine`).

```json
{ "geraete": { "switch.kaffeemaschine": { "sichtbar": true, "symbol": "kaffee", "angaben": { "leise": true,
	"laeuft": "binary_sensor.kaffee_arbeitet", "programm": "sensor.kaffee_programm",
	"fertig_um": "sensor.kaffee_fertig_um", "wartet": "sensor.kaffee_wartet_auf"
} } } }
```

So deutlich sagt es keine von selbst. Die Sensoren dahinter sind Vorlagen in Home Assistant, etwa für das Programm:

```yaml
template:
  - sensor:
      - name: Kaffee Programm
        state: "{{ {'Descale': 'entkalkt', 'Clean': 'reinigt sich'}.get(states('select.kaffee_programm')) }}"
```

**Kameras** zeigt Hus erst, wenn sie jemand einblendet, hier oder in den Einstellungen
ihres Raums. Dort steht auch der Schalter („An mit“). Meldet Home Assistant dieselbe Kamera mehrfach, etwa
UniFi Protect in drei Auflösungen, nimm die mittlere: Aus ihr kommt das Livebild, und 720p genügen am
Telefon.

```json
{ "geraete": { "camera.garten": { "sichtbar": true, "name": "Garten", "raum": "garten", "angaben": { "schalter": "input_boolean.kameras" } } } }
```

#### HomePods

Richte den HomePod in Home Assistant über „Apple TV“ ein. Hus erkennt ihn am Modell und übernimmt seinen Raum.
Fehlt das Modell im Geräteregister, kannst du für die passende `media_player`-Entity `"art": "homepod"` eintragen.

Öffne in Hus den Raum, tippe auf „Bearbeiten“ und dann auf den Namen des HomePods. Unter „Platz im Grundriss“
tippst du auf seinen Platz. Mit den Pfeiltasten verschiebst du ihn um jeweils zehn Zentimeter.
Ziehe am Regler „Radius“, bis die Wellen so weit reichen, wie du möchtest. Die Vorschau bleibt stumm.
„Sichern“ übernimmt beides. „Platz und Radius zurücksetzen“ stellt die Vorgaben wieder her.
Bei einem Raumwechsel behält der HomePod seinen Radius und bekommt einen neuen Platz.

Hat derselbe HomePod in Music Assistant eine zweite Kennung, trage sie beim Eintrag aus „Apple TV“ ein.
Dann erscheint er auch bei Wiedergabe über Music Assistant [einmal im Raum](oberflaeche.md#musik).

```json
{ "geraete": {
  "media_player.bad": {
    "name": "HomePod", "raum": "bad",
    "angaben": { "lang": "Bad", "platz": [11.58, 2.48], "radius": 1.8, "musik_assistant": "media_player.radio_bad" }
  }
} }
```

#### Fernseher ganz oben

Am iPhone kann ein Fernseher [über dem Grundriss](oberflaeche.md#fernseher-ganz-oben) stehen, für alle, die gerade selbst zu Hause sind:

```json
{ "geraete": {
	"media_player.wohnzimmer": { "angaben": { "oben": true } },
	"media_player.schlafzimmer": { "angaben": { "oben": { "von": 19, "bis": 2, "licht": true } } }
} }
```

`von` und `bis` sind volle Stunden und gehören zusammen, auch über Mitternacht. `licht` heißt: nur, solange in seinem Raum eine Lampe brennt, oder dort etwas läuft, und
danach noch eine halbe Stunde. Die Stunden und das Licht gehen auch einzeln. In der Reihe steht links, wer den kleineren `rang` hat.

Damit Hus weiß, wer zu Hause ist, muss das Konto so heißen wie die Person in Home Assistant, der Vorname genügt, und Hus muss die Person zeigen. Sonst zählt, ob überhaupt jemand
da ist. Gemeint sind Apple TVs mit Fernbedienung, an anderen Fernsehern und an einem HomePod bewirkt es nichts.

#### Pflege aus Pleje

Ist in Home Assistant auch die Integration [pleje](https://github.com/bryggers/pleje-homeassistant) eingerichtet, steht auf der Seite eines Geräts, was daran
zu pflegen ist. Mehr braucht es nicht, keine Adresse und keinen Schlüssel. Es sehen alle Erwachsenen, oder nur eine Gruppe
beim OIDC-Anbieter (`OIDC_GRUPPEN_PFLEGE`, [installation.md](installation.md)).

Welches Gerät dasselbe ist, weiß Hus nicht von selbst. Heißt in Pleje eins genauso, fragt es auf der Seite des Geräts, und zwar einmal. Heißt es dort anders,
wählt man es unter **Einstellungen › Raum › Gerät › Pflege**. Zur Wahl steht, was in Pleje eine Aufgabe oder Material hat. In der Datei ist es die Nummer aus Pleje,
sie steht dort in der Adresse des Geräts (`/geraete/3`):

```json
{ "geraete": { "binary_sensor.waschmaschine": { "angaben": { "pflege": 3 } } } }
```

Material zeigt Hus, wenn Pleje es diesem Gerät zuordnet und jemand es gezählt hat. Eine ältere Fassung der Integration nennt nur, was an einer Aufgabe hängt.
Sind in Home Assistant zwei Pleje eingerichtet, weiß Hus nicht, welches gemeint ist: Es fragt dann nach keinem Gerät, und an schon zugeordneten steht, dass sich die
Pflege gerade nicht lesen lässt.

### `ablaeufe`

Ein Skript oder eine Szene aus Home Assistant und was danach stimmen soll. In der App stehen sie unter **Einstellungen › Abläufe**.

```json
{ "ablaeufe": [ {
	"id": "losgehen",
	"name": "Alle gehen",
	"titel": "Bis später",
	"neben": "Tor zu, Licht aus",
	"symbol": "personen",
	"entity": "script.alle_gehen",
	"von": 7,
	"bis": 9,
	"pruefungen": [
		{ "soll": "zu", "text": "Garagentor zu", "ids": ["cover.garagentor"], "frist": 30 },
		{ "soll": "licht_aus", "text": "Flur aus", "raeume": ["flur"], "nach": 120 }
	]
} ] }
```

Nötig sind `id`, `name` und `entity`. Ohne `titel` heißt er wie sein `name`. Zwischen `von` und `bis` steht er groß oben auf „Jetzt“, sonst bei den
Szenen. `soll` ist `zu` (Tor, Türen), `ab` (Schloss), `licht_aus` (alle Lampen der
Räume), `an` oder `aus`. `nach` sind Sekunden, die das Skript selbst wartet (bis dahin bleibt der Punkt offen, auch wenn er schon stimmt),
`frist`, ab wann es als hängend gilt (sonst 20). `freigabe` heißt „Nur mit Face ID“: `true` immer, `false` nur, wenn das
Skript selbst darauf steht. Ohne Angabe fragt Hus, sobald es an ein Schloss, ein Tor oder die Alarmanlage kommt, auch wenn es
dort nur schließt. Ab dann steht in der gesicherten Datei `true`.

### `einstellungen`

| Name | Was |
|---|---|
| `rollladen_mitte` | der mittlere Knopf unter den Rollläden, in Prozent offen, ohne Angabe 50 |
| `strom` | [andere Sensoren](#strom) als im Energie-Dashboard |
| `nur_zeigen` | was Hus nicht schaltet: `oeffnen`, `heizung`, `schalter`, `fernseher`, `musik`, etwa `["oeffnen"]`. `schalter` gilt auch für Kameras, Beregnung und Saugroboter. In der App unter **Technik** |
| `ha_namen` | `an` gibt Namen für Programme ohne eigene Freigaben weiter. Standardmäßig aus. Die Integration hat eigene Freigaben pro Zugang unter **Technik**. |
| `apps` | welche [Apps in der Fernbedienung](#apps) stehen |
| `klingel` | woran Hus merkt, [dass es klingelt](#klingel) |
| `muell`, `auto`, `unterwegs`, `wetter` | für einen [Bildschirm an der Wand](#nur-für-einen-bildschirm-an-der-wand) |
| `grundriss` | [wo die Zimmer liegen](#grundriss) |
| `leuchten` | [wo die Lampen hängen](#leuchten) |
| `regner` | [wo die Regner stehen](#beregnung) |
| `licht` | [welche Lampen zusammen gedimmt werden](#licht) |

#### `strom`

Von selbst nimmt Hus die Leistungssensoren aus dem Energie-Dashboard von Home Assistant.

```json
{ "einstellungen": { "strom": { "netz": "sensor.zaehler_leistung", "sonne": ["sensor.dach_sued", "sensor.dach_west"], "speicher": "sensor.akku_leistung" } } }
```

`netz` ist beim Einspeisen negativ, `speicher` beim Laden. Sie messen in W, kW oder MW. Bis auf `haus` darf jedes auch eine Liste sein, dann zählen sie zusammen. `haus` ist ein Sensor für den
ganzen Verbrauch, ohne ihn rechnet Hus ihn aus den anderen aus.

Meldet sich ein alter Zähler nicht mehr, den Home Assistant noch führt, nimm ihn dort aus dem
Dashboard oder nenn hier die richtigen: Ohne ihn weiß Hus die Summe nicht.

#### `apps`

Aussuchen geht in der App, unter „Bearbeiten“ in der [Fernbedienung](oberflaeche.md#apps-in-der-fernbedienung). In der Datei sieht es so aus:

```json
{ "einstellungen": { "apps": { "gross": ["com.google.ios.youtube", "com.apple.TVMusic"], "klein": ["com.apple.podcasts", "Twitch"] } } }
```

`gross` nennt höchstens drei, `klein` höchstens vier, jede App nur einmal. Statt der Kennung geht auch der Name, den sie in Home Assistant hat. Was es auf keinem Apple TV gibt,
steht nirgends.

## Klingel und Kamera

Unter **Einstellungen › Klingel und Kamera** wählst du als Erwachsener einmal für das ganze Haus die Geräte aus Home Assistant aus.
Unter **Einstellungen › Konto** entscheidet jeder für sich, welche Mitteilungen aufs Handy kommen. Öffne Hus dafür über die eigene HTTPS-Adresse.

- **Klingel.** Wähle den Taster. Meldet er mehrere Ereignisse, nimm das fürs Klingeln, etwa `ring`. Bei „jedes“ kann auch eine Bewegung die Klingel auslösen.
  Bei einem Kontakt wählst du „geht an“ oder, wenn er in Ruhe an ist, „geht aus“. Wähle als Taster keinen Türkontakt, der eine echte Türöffnung melden soll.
  Unter „Tür dazu“ kannst du den Kontakt der Haustür wählen. Dann verschwindet das Klingeln von der Wand, sobald jemand öffnet.
  Im Konto kannst du für den Fall, dass jemand zu Hause ist, „nach 20 Sekunden“ wählen. Öffnet jemand vorher, bleibt dein Handy still.
- **Person vor der Kamera.** Blende die Kamera zuerst in ihrem Raum ein. Tippe unter „Klingel und Kamera“ auf die Kamera und wähle den Sensor, der nur bei Personen angeht.
  Trägst du als Ort „im Garten“ ein, heißt die Mitteilung „Person im Garten“. Nur Erwachsene sehen die Bilder. Ist jemand zu Hause, meldet Hus Personen nur von 21 bis 6 Uhr
  und nur, wenn in den zehn Minuten davor keine Tür aufging. Weiß Hus nicht, ob jemand da ist, meldet es keine.
- **Paketablage.** Richte zuerst die Klingel ein. Wähle unter „Ablageort hinzufügen“ den Kontakt einer sichtbaren Außentür oder eines Fensters.
  Trage als Ort etwa „im Schuppen“ ein und unter „Was aufgeht“ auf Wunsch „die Schuppentür“. Wenn niemand zu Hause ist und die Tür innerhalb von fünf Minuten nach dem Klingeln
  aufgeht und weniger als zwei Minuten offen bleibt, meldet Hus „Paket im Schuppen“. Bleibt die Tür länger offen, meldet Hus die Türöffnung.

Mit „Zuordnung entfernen“ löst du die Verbindung in Hus. Mit „Rückgängig“ holst du sie zurück. Ohne Klingel bleiben die Ablageorte gespeichert und die Paketmeldungen pausieren.

Die [Einrichtungsdatei](#als-datei) enthält dieselben Angaben. An der Kamera stehen `angaben.person` und `angaben.ort`, am Kontakt `angaben.paket` und `angaben.paket_tuer` ([Geräte](#geraete)).

### `klingel`

Home Assistant kennt dafür kein eigenes Gerät. Mal ist sie ein Ereignis:

```json
{ "einstellungen": { "klingel": { "entity": "event.haustuer_klingel", "bei": "ring", "tuer": "binary_sensor.haustuer" } } }
```

Mal ist sie ein Kontakt am Taster:

```json
{ "einstellungen": { "klingel": { "entity": "binary_sensor.klingel", "bei": "off", "tuer": "binary_sensor.haustuer" } } }
```

`bei` ist, was sie dann meldet: bei einem Ereignis dessen Art, ohne Angabe jede, bei einem Kontakt `on` oder `off`, ohne Angabe `on`. Mancher Kontakt
meldet in Ruhe „an“, dann gehört dort `off` hin. Geht `tuer` danach auf, hat jemand aufgemacht.

## Nur für einen Bildschirm an der Wand

„Biomüll rausstellen“, das Auto und das Wetter über den Tag stehen nur auf der Ansicht `/wand`, für einen [Bildschirm an der Wand](oberflaeche.md#an-der-wand). Klingelt es, steht das auch dort. Am Telefon siehst du davon
nichts, bis auf zweierlei: „Jetzt“ zeigt den Kalender mit den [Abfuhren](#muell), und nach dem [Wetter](#wetter) richtet sich, ob im Grundriss die Sonne scheint.

Unter **Einstellungen › Bildschirme › Bildschirm verbinden** richtest du [ein Tablet oder einen Monitor](installation.md#ein-bildschirm-an-der-wand) ein.
Tippe danach auf seinen Namen. Oben wählst du die Ansicht. Je nach Ansicht kannst du die Etage, den Raum für die Temperatur,
einzelne Maschinen, Auto, Strom, Müllabfuhr und Personen auswählen. „Automatisch“ zeigt die erste Etage. Auf dem
Küchenmonitor sind es alle. Die Temperatur kommt normalerweise aus dem großen Zimmer.

- **Nachts nur Uhr und Temperatur** wechselt zu den angegebenen vollen Stunden in der Zeitzone des Hauses.
  Die Zeiten dürfen über Mitternacht gehen. Alarm, Klingeln und länger offene Fenster oder Türen bleiben sichtbar.
- **Bedienung** gibt es im Lichtplan und im Wohnzimmer. Wähle die Lampen und Rollläden einzeln aus.
  Ein Tipp auf einen Raum schaltet die ausgewählten Lampen darin. Gruppen und Nachtlichter mit Mondsymbol sind ausgenommen.
  Bei der ersten Freigabe merkt sich Hus die Etage. Wechselst du die Etage oder wählst eine Ansicht ohne Bedienung,
  entfallen die Freigaben. Über **Alle Freigaben aufheben** stellst du den Bildschirm wieder auf reines Anzeigen.
- **Sichern** übernimmt die Auswahl auf dem Bildschirm. Mit **Einstellungen › Personen › Aus Hus entfernen**
  beendest du die Anmeldung und löschst die Freigaben. Die Auswahl gehört zum Konto und steht nicht in der Einrichtungsdatei.

**Jeder am Bildschirm kann die freigegebenen Geräte bedienen.** Tor, Schloss, Kameras und Hausaktionen sind gesperrt.

Unter **Einstellungen › Bildschirme** richtest du als Erwachsener das Auto, die Erinnerung an die Müllabfuhr und „Unterwegs“ ein.
Die Angaben aus einer geladenen Datei stehen dort schon. Du kannst einen Eintrag entfernen, auch wenn Home Assistant nicht erreichbar ist.
Mit **Rückgängig** holst du ihn zurück, solange niemand die Auswahl geändert hat.

### `muell`

Blende in den Einstellungen des Raums den Abfuhrkalender ein und wähle für ihn das Symbol **Müll**.
Öffne unter **Bildschirme** die **Müllabfuhr**. Wähle den Sensor oder Schalter und ob „an“ oder „aus“ bedeutet, dass die Tonnen draußen stehen.
Ein Helfer in Home Assistant genügt. Stellst du ihn von Hand um, setze ihn nach der Abfuhr wieder zurück. Hus liest nur mit.

Die Abfuhren kommen aus allen Kalendern mit dem Symbol `muell`. Von selbst zeigt Hus keinen Kalender, also gehört `sichtbar` dazu. Welche Tonne es ist, liest Hus aus dem Namen des Termins:

```json
{ "geraete": { "calendar.abfuhr": { "sichtbar": true, "symbol": "muell" } } }
```

Das genügt, damit auch „Jetzt“ die nächste Abfuhr nennt, ganz ohne Bildschirm an der Wand. Für heute steht sie dort nur bis mittags, danach steht die Tonne wieder drin. In allen anderen Kalendern zählt ein Termin, bis er vorbei
ist. Auf der Seite eines Ablaufs mit dem Symbol `mond` steht abends, was morgen kommt, auch wenn heute noch etwas läuft.

Am Tag vor der Abholung steht an der Wand ab 16 Uhr „Biomüll rausstellen“, bis zum Ende des Tages. Damit es vorher weggeht, nennt man einen
Sensor oder Schalter, der sagt, dass alles draußen steht: einen Helfer zum Antippen, oder eine Aufgabe, die abgehakt ist.

```json
{ "einstellungen": { "muell": { "entity": "input_boolean.muell_offen", "bei": "off" } } }
```

`bei` ist, was er dann meldet, ohne Angabe `on`. Schweigt er, bleibt der Hinweis stehen.

### `auto`

Tippe unter **Bildschirme** auf **Auto**. Gib dem Auto einen kurzen Namen und wähle den Sensor für Tank oder Akku.
Hus bietet dafür Sensoren in Prozent an. Für die Reichweite brauchst du Kilometer, für den Kraftstoffpreis Euro pro Liter.
Unter **Letzte Meldung** kannst du einen Zeitstempel wählen. Diese drei Angaben kannst du auch weglassen.

Unten rechts steht, wie weit es noch kommt, wie voll es ist und auf Wunsch, was Kraftstoff kostet. Woher Home Assistant das weiß, ist egal, etwa aus der Integration des Herstellers.

```json
{ "einstellungen": { "auto": {
	"entity": "sensor.kombi_tank", "name": "Kombi", "symbol": "zapfsaeule",
	"reichweite": "sensor.kombi_reichweite", "stand": "sensor.kombi_zuletzt_gemeldet", "preis": "sensor.tankstelle_diesel"
} } }
```

- `entity` ist ein Sensor in Prozent, danach richtet sich der Strich. Nennt er eine andere Einheit, zeigt Hus ihn nicht.
- `name` steht darüber, höchstens 16 Zeichen, mit einem Symbol davor 13, mit einem `preis` dahinter 8 und mit beidem 7.
- `symbol` kann fehlen: `zapfsaeule`, beim Akku etwa `energie`. Mit einem `preis` steht es vor ihm statt vor dem Namen.
- `reichweite` kann fehlen: ein Sensor in Kilometern. Ohne ihn, und solange er nichts sagt, stehen die Prozent da.
- `stand` kann fehlen: ein Sensor mit dem Zeitpunkt, zu dem sich das Auto zuletzt gemeldet hat. Ist das länger als eine Woche her, wird die Anzeige blass.
- `preis` kann fehlen: ein Sensor in Euro je Liter, etwa der einer Tankstelle aus der Integration „Tankerkönig“. Nennt er eine andere Einheit, zeigt Hus ihn nicht. Er braucht `state_class: measurement`:
  Sonst führt Home Assistant keine Langzeitstatistik, und Hus weiß weder, ob der Preis günstig ist, noch, ob der Sensor steht. Auch mit ihr wird er erst grün, wenn es an sieben Tagen Preise gab.

Türen und Fenster des Autos lässt Hus bei vielen Integrationen von selbst weg. Steht trotzdem eine Autotür unter „Türen“, blendest du sie in Home Assistant aus: Dort sieht sie aus wie eine des Hauses.

### `unterwegs`

Unter **Bildschirme › Unterwegs › Person hinzufügen** wählst du eine Person aus Home Assistant. Die Vorschau zeigt den Ausschnitt an der Wand.
Mit **Zoom** vergrößerst du das Bild. Danach kannst du den Ausschnitt verschieben. Auch die Helligkeit lässt sich ändern. Das Original bleibt erhalten.
Wähle die Person anschließend beim jeweiligen Bildschirm aus. Jeder davor sieht Bild und Aufenthaltsort. Frag die Person vorher.
Bestehende Küchenmonitore ohne eigene Auswahl zeigen alle hier eingetragenen Personen. Neue Bildschirme starten ohne Personen.

Tippe auf eine eingetragene Person, um ihren Platz von links zu ändern oder sie zu entfernen.
Unter **Ortsnamen › Ort umbenennen** wählst du eine Zone oder trägst ihren Namen genau wie in Home Assistant ein.
Der kurze Name gilt für alle Personen. Ohne ihn erscheint der volle Zonenname. Entfernst du die letzte Person, löscht Hus auch die eigenen Ortsnamen.

**Frag die Personen vorher.** Jeder vor dem Bildschirm sieht, wer wo und seit wann [unterwegs ist](oberflaeche.md#an-der-wand).
Ohne Eintrag erfährt die Wand nur, ob jemand da ist.

```json
{ "einstellungen": { "unterwegs": {
	"personen": [
		{ "entity": "person.anna" },
		{ "entity": "person.ben", "ausschnitt": { "x": 20, "y": 0, "breit": 60 }, "hell": 1.5 }
	],
	"orte": { "Supermarkt am Markt": "Einkaufen" }
} } }
```

- `personen`: höchstens vier, in dieser Reihenfolge von links. Das Bild ist das der Person in Home Assistant. Liegt es woanders, etwa bei einem fremden Dienst, holt Hus es nicht.
- `ausschnitt` kann fehlen: welcher Teil vom Bild zu sehen ist, `x` und `y` von links oben und `breit`, alles in Prozent. Aus der Ferne erkennt man nur ein Gesicht.
- `hell` kann fehlen: wie viel heller ein dunkles Bild werden soll, von 0,5 bis 3.
- `orte` kann fehlen: wie eine Zone an der Wand heißt, höchstens 20 Zeichen. Bis neun stehen sie in voller Größe da.

### `wetter`

Eine Entity wie `weather.zuhause`. Daraus kommt, was oben an der Wand über den Tag steht. Auch am Telefon richtet sich danach, ob im Grundriss die [Sonne](#sonne) scheint. In der App wählst du es
unter **Einstellungen › Technik**.

```json
{ "einstellungen": { "wetter": "weather.zuhause" } }
```

Ohne Angabe gilt `himmel.wetter` aus dem Grundriss, sonst sucht Hus: die einzige, sonst die von Met.no, sonst die erste, die ganze Tage vorhersagt.

## `grundriss`

Ohne ihn teilt Hus selbst auf und setzt Türen, Fenster und Möbel. Unter **Einstellungen › Grundriss** schiebst du die Zimmer dorthin, wo sie liegen, und in der Datei steht danach, was du geschoben hast.
Von Hand gibt es drei Stufen, auch je Etage verschieden.

### Was für ein Zimmer

Wenn der Name es nicht verrät. Dann stehen dort passende Möbel.

```json
{ "einstellungen": { "grundriss": { "arten": { "ida": "kind", "emil": "kind" } } } }
```

Es gibt `schlafen`, `kind`, `ankleide`, `bad`, `wanne`, `wc`, `flur`, `buero`, `hwr`, `wohnen`,
`essen`, `kueche`, `keller`, `garage`, `garten`, `schuppen`, `dachboden`, `leer`.

### In Zeilen, ohne Maße

Von oben nach unten, je Spalte die Kennung eines Bereichs. Steht
einer mehrfach da, ist das Zimmer so groß, auch um die Ecke. `-` lässt ein Feld frei. Für draußen gibt es das nicht.

```json
{ "einstellungen": { "grundriss": { "etagen": {
	"og": { "zeilen": ["bad flur_oben ida", "bad flur_oben emil"], "hoehen": [2, 1] }
} } } }
```

**Ohne `spalten` sind es drei,** links, Mitte und rechts wie 3,4 zu 2,2 zu 3,4: In der Mitte liegt meist der Flur. Jede Zeile nennt dann drei Felder. Liegen nur zwei Zimmer nebeneinander oder vier, sagst du es
mit einer Zahl je Spalte, bis zu sechs. Es sind Verhältnisse, `[2, 1]` heißt links doppelt so breit wie rechts:

```json
{ "einstellungen": { "grundriss": { "etagen": {
	"eg": { "spalten": [2, 1], "zeilen": ["wohnzimmer kueche", "wohnzimmer flur"] }
} } } }
```

`spalten` gilt für diese Etage. Neben `etagen` gilt es für alle, die selbst keine nennen. Eine, die schon da ist und andere Felder je Zeile hat, behält ihre. `hoehen` ist dasselbe für die Zeilen, ohne sind alle gleich hoch.

### Mit Maßen, aus dem Bauplan

Alles in Metern, gemessen von links und von oben, immer
`[links, oben, Breite, Tiefe]`. Richtungen heißen `n`, `o`, `s`, `w`: oben, rechts, unten,
links auf dem Blatt.

```json
{ "einstellungen": { "grundriss": {
	"wand": 0.3,
	"etagen": {
		"eg": {
			"raeume": {
				"flur": { "feld": [[0.3, 0.3, 2, 4]] },
				"wohnzimmer": { "feld": [[2.45, 0.3, 5, 4.15], [0.3, 4.45, 7.15, 3]], "text": [4, 2, 2.5, 1], "licht": [[5, 2.2], [3, 6]] }
			},
			"tueren": [
				{ "feld": [0.8, 0, 1, 0.3], "band": "w", "auf": "s", "id": "binary_sensor.haustuer" },
				{ "feld": [2.3, 3.3, 0.15, 0.9], "band": "s", "auf": "o" }
			],
			"fenster": [{ "feld": [7.45, 1, 0.3, 1.6], "fluegel": 2, "id": "cover.rollladen_1" }],
			"treppen": [{ "feld": [0.3, 1.2, 0.9, 2.6], "nach": "s" }],
			"moebel": [["sofa", 3, 6.5, 2.2, 0.9, "s"], ["esstisch", 4.5, 4.6, 1.8, 0.9]]
		}
	}
} } }
```

| Feld | Was |
|---|---|
| `himmel` | damit die [Sonne](#sonne) in den Plan scheint |
| `wand` | Stärke der Außenwand. Wände zeichnet Hus selbst: Sie sind, was um die Räume und zwischen ihnen übrig bleibt |
| `raeume` | je Bereich `feld`, die Innenmaße. Mehrere Rechtecke, die sich berühren, sind ein Raum um die Ecke. Dazu gehen `text` (wo der Name steht, bei einem rechteckigen Raum auch daneben), `wert` (wo Temperatur und Licht stehen, wenn beim Namen kein Platz ist), `licht` (von wo die Lampen leuchten, die keinen eigenen Platz haben), `wand` (eigene Stärke), `boden` (der Garten, auf dem alles andere steht. Er ist der Ausschnitt: Ein Dach oder Pflaster darf über ihn hinausragen und ist am Rand abgeschnitten) und `dach` (`quer` oder `laengs`, wie der First läuft), auf Wunsch mit `ziegel` `rot` statt `schiefer`. `hoehe` ist die Höhe eines Baus für seinen Schatten, bei einem Dach `[Traufe, First]` |
| `tueren` | `feld` ist das Loch in der Wand, `band` das Ende, an dem sie hängt, `auf`, wohin sie aufgeht, `id` der Kontakt. Ohne `auf` ist es ein Durchgang. Eine Schiebetür hat statt `band` ein `schiebt`: wohin sie beim Öffnen fährt. `auf` ist dann die Seite, auf der sie vor der Wand läuft |
| `fenster` | genauso. `id` ist der Rollladen davor, sonst der Kontakt. `fluegel` 1 oder 2. `hoehe` sind Unter- und Oberkante über dem Fußboden, sonst rechnet Hus mit `[0.9, 2.1]`, bei Türen mit `[0, 2.1]` |
| `tore` | wie Türen, `id` ist das Tor |
| `treppen` | `feld`, `nach` (wo es hinaufgeht), `stufen` |
| `moebel` | [Name](#möbel), links, oben, Breite, Tiefe und die Seite mit der Wand. Steht es schräg in einer Ecke, ist das `no`, `so`, `sw` oder `nw`: Breite und Tiefe sind dann seine eigenen, und gedreht wird es um seine Mitte |
| `kameras` | `id` (`camera.…`), `ort` von links und von oben, `blick` in Grad: 0 ist oben, 90 rechts, 180 unten, 270 links. `weite`: so viele Meter weit ist der Blick gezeichnet, sonst 6. Wände und Häuser halten ihn auf |
| `bildschirme` | ein Schirm, von dem nur der Schein zu sehen sein soll, etwa eine Anzeige hoch über einer Tür: `id`, woran Hus sieht, ob er an ist (`switch.…`, `input_boolean.…`, `media_player.…`), `ort`, die Mitte der Scheibe an der Wand, `breite` in Metern (27 Zoll sind 0,60) und `nach`, wohin er schaut. Hus muss das Gerät zeigen, sonst bleibt es dunkel |
| `maeher` | wo die Karte eines [Mähroboters](#mähroboter) liegt |
| `leer` | was niemand betritt, etwa hinter der Abseite |
| `fliesen`, `pflaster` | gefliester Boden; Terrasse und Einfahrt |
| `seiten` | an welcher Seite ihres Zimmers Fenster und Haustür sitzen (`n`, `o`, `s`, `w`), je Kontakt oder Rollladen, `haustuer` für eine Haustür ohne Kontakt. Zählt nur, solange `fenster` und `tueren` fehlen |

Fehlen `tueren`, `fenster` oder `moebel` ganz, setzt Hus selbst welche. `[]` heißt keine. Eine Treppe setzt es nur, wenn eine Etage nichts nennt als `raeume` und
`seiten`, und nur, wenn das für mindestens zwei Etagen gilt. Genau das sichert auch die App, wenn man den Grundriss dort zurechtrückt. Wer von Hand weiterschreiben will, fängt am
besten so an: einmal in der App schieben, dann die Datei sichern. Nennt eine Etage danach auch Türen oder Möbel, ändert man sie nur noch in der Datei.

Der Schlüssel für draußen ist `draussen`. Ein einzelner Dachboden gehört mit `dach` dorthin. Eine Etage unterm Dach darf auch `dach` heißen.

**Nennt eine Etage nur Zimmer,** in `zeilen` oder als `raeume` mit nichts als `feld`, sagt der Plan, wo sie liegen, und nicht, auf welcher Etage: Ein Raum, der in
Home Assistant woanders liegt, steht nur dort, und wer neben ihm lag, rückt nach. Soll er hierher, bekommt er unter [`raeume`](#raeume) seine `etage`. Hat die Etage auch
Türen, Fenster oder Möbel, bleibt alles genau so, wie es in der Datei steht.

Wird eine Etage in Home Assistant gelöscht und neu angelegt, oder gibt es dort erst später welche, gilt so ein Plan weiter, solange er genau die Räume der neuen Etage
nennt. In der Datei steht er dann noch unter seinem alten Namen, bis jemand in der App etwas verschiebt.

Ein Raum, den der Plan nicht nennt, steht unter dem Haus. Stimmt am Plan etwas nicht, sagt Hus
beim Laden, was. Nennt er einen Raum, den es nicht gibt, bleibt der leer, und das steht vorher auch da. Ein ganzes Haus zum Abschauen ist
[werkzeuge/spielhaus.json](../app/werkzeuge/spielhaus.json).

### Sonne

`himmel` steht neben `etagen` und braucht nur `norden`: so viele Grad weiter rechts als oben liegt Norden, links
davon negativ.

```json
{ "einstellungen": { "grundriss": { "himmel": { "norden": 12, "solar": { "kwp": 8.4, "neigung": 35, "nach": "s" }, "wetter": "weather.zuhause" } } } }
```

Ob sie gerade scheint, liest Hus an den Solarmodulen ab. `nach` ist die Seite des Blatts, zu der sie zeigen. Ohne `solar`, und
wenn die Sonne hinter dem Dach steht, zählt das [Wetter](#wetter). Die Module sind genauer: Ein
Wetterdienst sagt oft „bewölkt“, während die Sonne scheint.

**Norden bestimmen:** Die Pfeile in Bauplänen sind oft nur ungefähr. Genauer geht es an einem klaren Tag. Fällt die Sonne gerade
durch ein Fenster unten auf dem Blatt, also im rechten Winkel zur Wand, dann ist `norden` 180 minus ihre Richtung. Die steht in
Home Assistant an `sun.sun` als `azimuth`.

### Mähroboter

`maeher` steht beim Blatt für draußen und sagt, wo seine Karte liegt. Das geht mit der Integration `dreame_mower` (Dreame und Mova). Der `boden` muss
den ganzen Rasen zeigen.

```json
{ "einstellungen": { "grundriss": { "etagen": { "draussen": {
	"raeume": { "garten": { "feld": [[-8, -2, 21, 14.2]], "boden": true } },
	"maeher": [{ "id": "lawn_mower.rasmus", "ort": [-2.6, 4.6], "drehung": 90 }]
} } } } }
```

| Feld | Was |
|---|---|
| `ort` | wo der Nullpunkt seiner Karte liegt, von links und von oben. Dort steht er meist kurz vor der Station |
| `drehung` | um so viele Grad ist sie nach rechts gedreht. Ohne liegt sie so, wie seine App sie zeigt |
| `karte` | welche das ist, wenn er mehrere hat (`map_id`). Mäht er auf einer anderen, fehlt er im Plan, statt am falschen Platz zu stehen |

Hat er mehrere Karten, bekommt jede ihren eigenen Eintrag mit derselben `id` und ihrer `karte`. Jede hat ihren eigenen Nullpunkt. Steht die Station auf beiden, liegt
die zweite richtig, wenn die Station an derselben Stelle steht und in dieselbe Richtung schaut wie auf der ersten.

Am schnellsten geht es, während er mäht oder gleich danach: erst die Station an ihren Platz schieben, dann drehen, bis der Rasen an einer geraden Kante liegt, etwa
an einem Weg. Eine Kante weit weg vom Haus verrät am meisten. Andere Mäher stehen in ihrem Raum und auf „Jetzt“, nur nicht im Plan.

### Möbel

`bett`, `doppelbett`, `nachttisch`, `schrank`, `regal`, `kommode`, `sideboard`,
`garderobe`, `schreibtisch`, `stuhl`, `sofa`, `ecksofa`, `sessel`, `couchtisch`, `esstisch`, `kicker`,
`fernseher`, `pflanze`, `kaminofen`, `schornstein`, `zeile`, `kuechenzeile`, `hochschrank`, `kuehlschrank`,
`backofen`, `doppelofen`, `spuelmaschine`, `kaffeemaschine`, `spuele`, `kochfeld`, `muldenluefter`, `wc`, `waschbecken`, `dusche`, `wanne`,
`vorwand`, `waschmaschine`, `trockner`, `speicher`, `wechselrichter`, `usv`, `schaltschrank`, `netzwerkschrank`, `auto`,
`fahrrad`, `werkbank`, `kisten`, `baum`, `hecke`, `teich`, `gartentisch`, `ueberdachung`, `pumpe`, `dachfenster`,
`solar`, `klappe`.

`waschmaschine`, `trockner`, `spuelmaschine`, `kaffeemaschine` und `speicher` sind kräftiger gezeichnet, solange im selben Raum eine Maschine mit
dem passenden Symbol läuft (bei der `kaffeemaschine` heißt es `kaffee`, beim `speicher` `warmwasser`), der `wechselrichter`, solange die Sonne etwas liefert. Hängt
sie an einem Schalter, zählt `angaben.laeuft`: Eine Kaffeemaschine, die nur an ist, fällt nicht auf. Am
`backofen` glüht dann nur die Scheibe. Öfen sind von vorn gezeichnet, nach hinten umgelegt. `doppelofen` sind zwei übereinander:
Der obere, das ist der mit dem kleineren `rang`, liegt an der Wand, der untere davor. Eine `usv` steht meist im
Netzwerkschrank, dann legt man sie auf ihn. Ihr Akku wird orange, solange sie den Strom hält. Ein Gerät ohne Anschluss erkennt Home Assistant am Messstecker, etwa mit einem
Template-Sensor „über 300 W, aus nach fünf Minuten“.

`zeile` ist eine Arbeitsplatte. Stoßen mehrere aneinander, auch über Eck, sind sie eine, und was darauf steht, ist so hell wie sie. Eine Küche als U besteht also
aus drei `zeile`. `spuele` und `kochfeld` stehen in der Liste danach.

`pumpe` ist ein Brunnen von oben. Er ist nur zu sehen, solange Hus im selben Raum einen Schalter mit dem Symbol `pumpe` zeigt.
Beim `kicker` zählen die Griffe zum Maß. `muldenluefter` ist ein Kochfeld mit Abzug in der Mitte,
`ueberdachung` ein offenes Dach: an der Seite mit der Wand hängt es, gegenüber stehen die Pfosten.
`solar` ist das ganze Feld. Wie viele Module es sind, folgt aus dem Maß: eins ist etwa einen Meter breit und
von oben gesehen 1,26 m hoch. Liegen sie nicht im Rechteck, etwa um ein Dachfenster herum, nimm mehrere Felder.
Was sie liefern, steht in der Mitte von allen.

## `leuchten`

Setzen und einstellen geht in der App, unter **Einstellungen › Grundriss › Leuchten**. In der Datei ist der Schlüssel die Lampe in Home Assistant, oder ein Teil von ihr, wenn sie eine Gruppe ist.

```json
{ "einstellungen": { "leuchten": {
	"light.esstisch": { "ort": [0.45, 0.8], "lumen": 1200 },
	"light.kuechenzeile": { "ort": [0.5, 0.05], "bis": [1, 0.05], "weite": 1.4 },
	"light.garten": { "raum": "garten", "ort": [0.2, 0.7], "weitere": [[0.4, 0.8], [0.6, 0.8]] }
} } }
```

| Feld | Was |
|---|---|
| `ort` | der Anteil in Breite und Tiefe des Raums: `[0, 0]` ist die Ecke oben links, `[1, 1]` die unten rechts. Bei einem Raum um die Ecke zählt das Rechteck um ihn herum. Etwas daneben geht auch, etwa im Durchgang |
| `raum` | in welchem Raum sie hängt, wenn es nicht der ist, zu dem sie in Hus gehört. An ihm ist der Platz gemessen |
| `bis` | das andere Ende, dann ist sie ein Band |
| `weitere` | noch mehr Stellen, wenn an ihrem Schalter mehrere Leuchten hängen |
| `lumen` | eine andere Leuchtkraft als die von selbst, bei voller Helligkeit, 5 bis 10000, bei mehreren Stellen für jede |
| `weite` | wie weit der Schein reicht, 0,5 bis 6 Meter |

Fehlt `lumen`, gilt die Angabe des Herstellers, `angaben.lumen` oder ein Vorschlag nach dem Symbol der
Lampe, in dieser Reihenfolge. `weite` schlägt Hus nach Symbol und Leuchtkraft vor. Am Raum gemessen
bleibt eine Lampe an ihrem Platz, auch wenn sich der Grundriss ändert.

**Gruppen:** Steht der Platz an der Gruppe, leuchtet sie als eine. Steht er stattdessen an dem, was in ihr
steckt, leuchtet jedes für sich, mit dem, was es selbst meldet. Gibt es für einen Teil einer
Gruppe eine eigene Gruppe, zählt die: Acht Strahler können zwei Deckenleuchten sein.
Zeigt Hus eine Gruppe und dazu alles, was in ihr steckt, leuchten nur die einzelnen.

## `licht`

Öffne im Raum **Bearbeiten › Licht nach Ecken**. Jede Lampe hat zuerst ihren eigenen Regler.

- **Ecke hinzufügen** fasst zum Beispiel die Stehlampe und das Licht am Sofa unter „Lesen“ zusammen.
  Gib der Ecke einen Namen, wähle die Lampen und tippe auf **Fertig**. Im Raum dimmst du beide
  zusammen. Über den Pfeil an der Ecke kommst du weiter an jede einzeln.
- **Lampen zusammenfassen** gibt mehreren Lampen einen gemeinsamen Regler, etwa den drei Pendeln
  über dem Esstisch. Lege fest, ob er zu einer Ecke gehört. **Nur an und aus** nimmt die Lampen
  vom Dimmen aus.
- Tippe auf den Namen einer Ecke oder eines Reglers, um die Auswahl zu ändern. Beim Entfernen
  einer Ecke bleiben gemeinsame Regler erhalten. **Regler auflösen** trennt die Lampen wieder.
  Eine einzelne Lampe kannst du hier auch ausblenden. Im Grundriss bleibt sie bedienbar.
- Unter **Aus anderen Räumen** kannst du eine Lampe dazunehmen. Sie bleibt auch in ihrem
  eigenen Raum. **Aus diesem Raum entfernen** nimmt nur den zusätzlichen Regler weg.
- Unter **Licht in anderen Räumen** wählst du bis zu sechs Räume, in denen du von hier aus
  das Licht ausmachen willst. Ein Nachtlicht bleibt dabei an.

Mit **Sichern** übernimmst du alle Änderungen. Beim Einrichten schaltet Hus keine Lampen.
[So bedienst du die Regler](oberflaeche.md#licht-nach-ecken).

In der Datei ist der Schlüssel der Bereich in Home Assistant.

```json
{ "einstellungen": { "licht": {
	"wohnzimmer": {
		"ecken": [
			{ "name": "Lesen", "regler": ["light.leselampe", { "name": "Regale", "lampen": ["light.regal_links", "light.regal_rechts"] }] },
			{ "name": "Fernsehen", "regler": ["light.stehlampe", "light.tv_licht"] }
		],
		"nebenan": ["ida", { "raum": "treppenhaus", "name": "Treppe" }]
	},
	"bad": { "regler": [{ "name": "Spiegel", "lampen": ["light.spiegel_links", "light.spiegel_rechts"] }] },
	"keller": { "ohne": ["light.keller_decke"] }
} } }
```

| Feld | Was |
|---|---|
| `ecken` | höchstens acht, jede mit einem Namen bis 16 Zeichen und ihren `regler`. Sie stehen zeilenweise zu zweit nebeneinander, am besten so, wie sie im Raum liegen |
| `regler` | eine Lampe, oder mehrere mit einem gemeinsamen `name`: `{ "name": …, "lampen": […] }`. Mit `"schalter": true` geht er nur an und aus, auch wenn man seine Ecke dimmt. Außerhalb einer Ecke stehen sie darunter. Eine Lampe darf auch aus einem anderen Raum sein |
| `ohne` | Lampen, die hier keinen Schieber bekommen, etwa weil sie von selbst schalten. Im Grundriss lassen sie sich weiter antippen |
| `nebenan` | bis zu sechs andere Räume, in denen man von hier aus das Licht ausmacht. `name` ist eine kürzere Fassung, bis 14 Zeichen. Ein Nachtlicht bleibt dabei an: jede Lampe mit dem Symbol `mond`, das von selbst bekommt, was „Nachtlicht“ heißt |

Jede Lampe steht in einem Raum nur einmal. Was nirgends steht, bekommt einen eigenen Schieber. Eine Lampe, die es gerade nicht gibt oder die Hus
nicht zeigt, fehlt einfach, bis sie wieder da ist.
