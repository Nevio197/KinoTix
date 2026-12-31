# KinoTix für Samsung TV

Die eigenständige Web-App ist für Samsung-Fernseher ab Tizen 9.0 eingerichtet. Kataloge und Videos lädt der Fernseher selbst über HTTPS. Die Fernbedienung steuert Mediathek, Kategorien, Suche, Merkliste, Profile, Einstellungen und Wiedergabe. Während der Wiedergabe blenden sich Titel und Bedienelemente nach vier Sekunden aus. OK oder die Pfeiltaste nach oben blendet sie ein. Bei Pause bleiben sie sichtbar.

Bei ausgeblendeter Leiste springt ein kurzer Druck auf **Links** oder **Rechts** zehn Sekunden zurück oder vor. Halte die Richtung gedrückt, um schneller zu spulen. Die Vorschau zeigt die Zielzeit. Lass los, um dorthin zu springen. Bei sichtbarer Leiste wählst du mit kurzem Links oder Rechts weiter die Schaltflächen aus. Auch **OK** auf **−10 s** oder **+10 s** sowie die Spultasten einer klassischen Fernbedienung unterstützen das Gedrückthalten.

Beim Start läuft der lokale KinoTix-Startfilm mit Ton. **OK** oder **Zurück** überspringt ihn. Unter **Einstellungen → KinoTix-Startfilm** kannst du ihn für künftige Starts abschalten. Die Einstellung für das Überspringen von Serienintros und Abspännen bleibt unabhängig davon.

Über **Kategorien** öffnest du die Rubriken deiner eingerichteten Kataloge. Wähle mit den Pfeiltasten eine Rubrik und drücke **OK**, um die Titel zu sehen. Eine Rubrik zeigt die ersten Treffer sofort und lädt weitere Titel in dieselbe Liste. Scrolle mit der Fernbedienung nach unten, um weiterzustöbern. **Zurück** aus den Filmdetails bringt dich zu deinem zuletzt ausgewählten Poster.

Die Suche nutzt eine deutsche QWERTZ-Tastatur. Ab zwei Zeichen erscheinen bis zu fünf Titel aus den eingerichteten Quellen. Am rechten Ende einer Tastenreihe führt die Pfeiltaste nach rechts zu den Vorschlägen. OK öffnet den gewählten Titel. Über **Suchen** erreichst du die vollständige Ergebnisliste.

Unter **Einstellungen → Google-Konto** lässt sich die Anmeldung mit dem Handy starten. Verwende dasselbe Google-Konto wie auf den anderen KinoTix-Geräten. Kataloge, portable Videolinks und der Wiedergabestand von **Mein Profil** werden über Supabase synchronisiert. Weitere Profile und ihre Merklisten sowie der Gastverlauf liegen auf dem Fernseher. Die Anmeldung wird im geschützten Tizen-Schlüsselspeicher gesichert. [Konten und Synchronisierung](../docs/SUPABASE.md)

## Filmabend mit KinoTix Together

1. Meldet euch mit unterschiedlichen Konten an und wählt jeweils **Mein Profil**. Jede Person braucht einen eigenen Katalog, in dem derselbe Film oder dieselbe Folge verfügbar ist.
2. Öffne den Titel und wähle **Together starten**. Für eine bestimmte Episode wählst du **Folge für Together auswählen** und dann die gewünschte Folge.
3. Teile den zwölfstelligen Code oder den QR-Code privat. Der QR-Code enthält einen Einladungslink. Auf dem zweiten TV unter **Together** den Code mit den Tasten 0–9 und A–F eingeben oder den Link ins Feld einfügen. Dann **Beitreten** wählen.
4. Die gastgebende Person wählt zuerst **Ich bin bereit**. Die weiteren Gäste bestätigen nach der Prüfung ihrer eigenen Quelle. Bei einer fehlenden oder abweichenden Fassung weist der Raum darauf hin. Am TV kannst du den Titel im eigenen Katalog erneut suchen.
5. Sobald alle bereit sind, startet die gastgebende Person über **Countdown starten**. Pause, Fortsetzen und Sprünge gelten für die Gruppe. Im Player öffnet **Together** die Teilnehmerliste. Dort kannst du **Nur ich darf steuern** einschalten. Ein Folgenwechsel prüft die nächste Folge bei allen erneut.

Bei längerem Verbindungsverlust pausiert die betroffene Wiedergabe. Nach einem Neustart findest du einen noch aktiven Raum über **Together → Raum fortsetzen**. Mit **Raum verlassen** steigst du bewusst aus. Der Raumdienst erhält Steuerdaten, Titelkennungen, Folgenangaben und die Laufzeit. Medien und private Quelladressen bleiben bei den einzelnen Playern.

Kehrst du vor dem Countdown über die Raumliste oder mit einem Einladungscode zurück, prüft KinoTix deine Quelle erneut. Dasselbe gilt, wenn die Verbindung in der Startansicht länger als 15 Sekunden unterbrochen war. Bestätige anschließend noch einmal **Ich bin bereit**. Läuft der Film bereits, prüft der TV die Fassung und synchronisiert sich mit dem laufenden Film.

**Film-Match** öffnet eine Runde für zwei Personen. Ladet die zweite Person wie oben ein. KinoTix gleicht bis zu 200 Filmkennungen je Person ab. Auf dem Poster bedeutet **←** Nein, **→** Ja und **OK** Später. Alternativ gibt es eigene Tasten für die drei Antworten. Einzelstimmen bleiben verdeckt. Bei zwei Ja-Stimmen erscheint der Film unter **Eure Treffer**. Wählt **Zusammen starten** oder bewertet weitere Titel. Bei leerer Schnittmenge könnt ihr nach einer Katalogänderung **Auswahl abgleichen** wählen.

## Mediathek und Suche

* **Startseite anpassen** in der Mediathek oder unter Einstellungen öffnet die Reihen Weiterschauen, Neue Folgen, Meine Merkliste, Für dich und Neu im Katalog. Mit ↑ und ↓ verschiebst du die Reihen. Du kannst sie ausblenden und über **Standard wiederherstellen** zurücksetzen. Das Hauptprofil gleicht die Anordnung mit deinem Konto ab. Gast und weitere Profile speichern getrennt auf diesem TV.
* Lässt du den Fokus etwa zwei Sekunden auf einem Titel stehen, startet ein verfügbarer, eindeutig zugeordneter Trailer stumm. Die Ladezeit kommt hinzu. Bei fehlender Vorschau bleibt das Cover stehen. Unter **Einstellungen → Trailer automatisch abspielen** kannst du das ausschalten. **Trailer ansehen** in den Details bleibt verfügbar, wenn ein Trailer bekannt ist.
* In den Details passen sich Farben dem Bild an. Bei erkannten Filmreihen siehst du die verfügbaren weiteren Teile in Reihenfolge. **Das könnte dir auch gefallen** enthält eigene Vorschläge aus deinen Katalogen.
* Widersprechen sich die Angaben zu Film, Kennung oder Erscheinungsjahr, kannst du den Titel einzeln abspielen. Die Vorschau und **Together starten** bleiben für diesen Titel ausgeblendet. Er wird keiner Filmreihe zugeordnet.
* Unter **Suche** kannst du einen Wunsch eingeben und **KI-Suche** wählen, etwa „Sowas wie Interstellar, aber weniger kompliziert, auf Deutsch und höchstens zwei Stunden“. Der TV vergleicht Bedeutungen mit einem kompakten, lokal gespeicherten Modell. Für feste Grenzen müssen Laufzeit und Tonsprache belegt sein. **Suchen** bleibt die klassische Titelsuche. Es gibt keinen kostenpflichtigen KI-Zugriff. Auch „mit deutscher Tonspur“, „kein Deutsch“, „höchstens 1h30min“ und „mehr als 90 Minuten“ lassen sich kombinieren. Die Originalsprache oder ein Untertitel allein belegt keine Tonspur.

Du kannst auch nach „Serien auf Englisch mit deutschen Untertiteln“, „zwischen 90 Minuten und 120 Minuten“ oder „weder Deutsch noch Englisch“ suchen. Der TV prüft bei festen Zeitgrenzen, Tonspuren und Untertiteln die Detailseiten von bis zu zwölf vorrangigen Kandidaten erneut. Eine aktuelle Angabe auf der Detailseite hat Vorrang vor der Filmkarte. Der Ausschluss „kein Deutsch“ benötigt eine bestätigte andere Tonspur. Meldet eine Serie getrennte Angaben für einzelne Folgen, müssen alle Folgen die Vorgaben erfüllen. Bei nicht erreichbaren Details kann die Trefferliste kürzer sein.

Widersprechen sich Filmkarte und Detailseite, lässt sich der Titel weiterhin einzeln starten. Vorschau, Filmreihe und Together bleiben für denselben Katalogeintrag auch über Suchindex und Neustart gesperrt. Die App merkt sich lokal nur einen Prüfwert und die Art des Widerspruchs. Nach erfolgreicher Korrektur im Katalog hebt die nächste bestätigte Prüfung die Sperre auf.

## Reise und Jahresrückblick

**Mediathek → Reisemodus** öffnet die Planung. Stelle Dauer, Speicher in GB und Wunschqualität ein. Optional kannst du bis zu zehn Filme oder Serien bevorzugen. Wähle **Paket vorschlagen** und ersetze bei Bedarf Einträge über **Tauschen**. Ein ≈ kennzeichnet eine Schätzung. Die Planung meldet erkennbare Lücken in einer Staffel.

Über **Für Computer speichern** übergibst du im angemeldeten Hauptprofil die Titelkennungen, Folgen und gewünschten Qualitäten. Öffne das Paket am Windows-PC oder Mac mit demselben Konto, prüfe die Auswahl und bestätige dort den Download. Der Samsung TV hat keine lokale Downloadwarteschlange. Als Gast oder im weiteren Profil bleibt der Plan auf diesem Fernseher.

**Mediathek → Wrapped** zeigt Jahreskarten ab dem ersten gemessenen Wiedergabeintervall. Blättere mit **←**, **→** oder **OK**. **Abschlusskarte teilen** zeigt auf Wunsch einen QR-Code mit der Zusammenfassung. Frühere Abspielpositionen liefern keine verlässliche Sehdauer. Unter **Einstellungen → Wrapped-Statistik** schaltest du die Erfassung für das aktuelle Profil ab. Messwerte aus dem Hauptprofil werden beim nächsten erfolgreichen Abgleich nachgetragen.

## Wiedergabe in Version 0.4.5

Bei Treffern aus der KI-Suche bevorzugt der Player die angefragte Tonspur und die gewünschten Untertitel. Dazu braucht er entsprechende Angaben aus dem Katalog oder der Videodatei. Im Qualitätsmenü erkennst du unterschiedliche Sprachfassungen und Schnitte an den zusätzlichen Angaben. Die Automatik wechselt nur zwischen passenden Fassungen. Erkennt der Player beim Laden einer neuen Stufe, dass die gewählte Spur fehlt, kehrt er zur vorherigen Stufe zurück.

Für Together gilt die Schnittfassung des tatsächlich gewählten Videos. Fehlt diese Angabe, gelten die geprüfte Detailseite und zuletzt die bestätigte Katalogkarte. Aus der Fassung wird lokal ein Prüfwert berechnet. Bei zwei unterschiedlichen Fassungen mit identischer Laufzeit kann der Raum so den gemeinsamen Start verhindern.

Together prüft jede Quelle auf eine Videospur, bevor die Bereitschaft im Raum bestätigt werden kann. Der Standardplayer benötigt positive Bildabmessungen. Der Samsung-Player prüft die Spur- und Streamlisten und kann kurz auf verspätete Angaben warten. Bleibt die Bildspur unbestätigt, versucht KinoTix den Standardplayer und verfügbare Ersatzquellen. Ein stummer Film bleibt zulässig.

**Ladepause in Together.** Hält ein Aussetzer mindestens 600 Millisekunden an, bittet KinoTix den Raum um eine gemeinsame Pause. Dein TV meldet die letzte sichere Abspielposition, wenn sie bekannt ist. Wer den Raum steuern darf, kann so die Gruppe an der stehen gebliebenen Stelle anhalten. Der Dienst berücksichtigt nur aktuelle Meldungen innerhalb der letzten drei Sekunden und respektiert die letzte gewählte Abspielstelle. Auf den anderen Geräten kann sich deshalb ein kurzer Abschnitt wiederholen. Darfst du den Raum gerade nicht steuern, gilt die vom Dienst erreichte Position. Nach dem Laden setzt dein Player dort fort. Eine Ersatzquelle wird erneut auf Videospur und Laufzeit geprüft.

**Schneller starten.** KinoTix lädt Videoquellen unabhängig von Covern. Sobald eine passende Variante verfügbar ist, kann der Player starten. Weitere Varianten erscheinen nach und nach im Menü. **Zurück** schließt zuerst die offene Auswahl für Qualität, Ton, Untertitel oder Schlaftimer. Ein weiterer Druck führt aus dem Player.

**Qualität auswählen.** Unter **Beste Qualität** findest du die bisher verfügbare höchste Auflösung, **Automatisch** und die einzelnen Varianten. Die Automatik berücksichtigt Puffer, Datendurchsatz und Ladepausen. Bei einzelnen Videodateien wechselt sie nur zwischen zugehörigen Stufen derselben Quelle und prüft die Laufzeit. Adaptive Streams regelt der jeweilige Player. Unter **Einstellungen → Qualität pro Serie merken** legst du fest, ob die Auswahl für weitere Folgen gilt. Fehlt die manuell gewählte Stufe, kannst du eine Alternative auswählen.

**Ton und Untertitel.** Der Standardplayer verwendet HTML5 und bevorzugt, wenn möglich, die deutsche Tonspur. Über **Ton & Untertitel** kannst du verfügbare Spuren auswählen oder Untertitel ausschalten. **Weitere Spuren mit Samsung-Player prüfen** öffnet die aktuelle Stelle mit [Samsung AVPlay](https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html). Über **Zum Standardplayer** wechselst du zurück. Falls der Samsung-Player den Stream nicht öffnen kann, kehrt die App selbst zurück. Welche Spuren auswählbar sind, hängt von Video und TV ab. Die Auswahl wird auf dem Gerät pro Titel und Profil gespeichert.

**Ausfälle während der Wiedergabe.** KinoTix merkt sich pro Profil, wie schnell und zuverlässig Quellen zuletzt gespielt haben. Die Bewertung bleibt auf dem TV und enthält keine Adressen oder Zugangsdaten. Bei Fehlern prüft KinoTix weitere passende Quellen und anschließend andere eingerichtete Kataloge. Für den Wechsel braucht es einen eindeutigen passenden Titel und dieselbe Staffel und Folge. Die App behält die ursprüngliche Titel-ID, den Wiedergabestand und eine gesetzte Pause. Mit **Zurück** kannst du die Suche abbrechen.

**Weiterschauen.** Nur eine bestätigte Folge wird als nächste Folge angezeigt. Eine abgeschlossene Serie landet unter **Merkliste → Gesehen und ausgeblendet**. Die Mediathek prüft ältere Einträge im Hintergrund auf neue Folgen. Über **Erneut abspielen** kannst du die letzte Folge bewusst wiederholen. Auf der Titelseite entfernt **Aus Weiterschauen ausblenden** einen Eintrag von der Startseite. Der Stand bleibt erhalten. Du kannst den Eintrag unter **Gesehen und ausgeblendet** öffnen und wieder einblenden.

## Version 0.2.9

Nach einer Weiterleitung lädt KinoTix relative Cover- und Playerlinks von der Zieladresse. Die bisherige Titel-ID bleibt für den Wiedergabestand erhalten. Bei übereinstimmender Titel-ID übernimmt die Suche die Serienangabe und den Titel aus Merkliste und Verlauf des aktiven Profils.

## Aus dem Quellcode bauen

Für den Netzwerk-Worker wird das Samsung Emscripten SDK 1.39.4.7 mit aktivierter Fastcomp-Toolchain verwendet. Seine Intel-Werkzeuge benötigen auf Apple Silicon Rosetta. Python 3.9 bis 3.11, Tizen Studio mit TV-Erweiterung und Samsung Certificate Extension werden ebenfalls benötigt. Das SDK und eine aktuelle CA-Datei liegen außerhalb des Repositories. Die Lizenztexte der eingebundenen Laufzeitkomponenten stehen unter `licenses/`. [Samsung WebAssembly SDK](https://developer.samsung.com/smarttv/develop/extension-libraries/webassembly/download.html) · [CA-Datei von curl](https://curl.se/docs/caextract.html)

Die SDK-Konfiguration sowie `EM_CACHE` und `EM_PORTS` müssen zur aktivierten Samsung-Toolchain gehören. `samsung-sdk-cxx17.patch` wird einmalig auf das unveränderte SDK angewendet. Für die WebAssembly-Prüfung beim Kompilieren und Verpacken muss Node.js als `node` verfügbar sein. Die folgenden Befehle werden im Repository-Root ausgeführt.

```sh
sdk='/Pfad/zum/Samsung-SDK/emsdk'
patch -d "$sdk/fastcomp/emscripten" -p1 < samsung/samsung-sdk-cxx17.patch
EMCC="$sdk/fastcomp/emscripten/emcc.py" PYTHON=python3 \
  samsung/build-transport.sh '/Pfad/zur/cacert.pem'
python3 samsung/package-widget.py --unsigned \
  dist/samsung/KinoTix-0.4.5-Samsung-unsigned.wgt
```

`package-widget.py` übernimmt aus `app/supabase.json` ausschließlich Projektadresse und öffentlichen Publishable Key. `KINOTIX_SAMSUNG_ACCOUNT_CONFIG` kann eine andere Konfigurationsdatei auswählen. Ohne Konfiguration ist der Gastmodus verfügbar. Der Netzwerk-Worker entsteht unter `samsung/build/transport`. [Transport-Schnittstelle](TRANSPORT.md)

Erstelle im Samsung Certificate Manager ein Profil mit Autoren- und Distributionszertifikat für das Testgerät. Signiere Updates mit demselben Autorenzertifikat.

```sh
python3 samsung/package-widget.py --profile 'Mein-TV-Profil' \
  --tizen '/Pfad/zu/tizen-studio/tools/ide/bin/tizen' \
  dist/samsung/private/KinoTix-0.4.5-Samsung.wgt
tizen install -n KinoTix-0.4.5-Samsung.wgt -t '<TV-Ziel>' -- dist/samsung/private
```

Der Fernseher muss über den Entwicklermodus als autorisiertes Ziel verbunden sein. Für das Upgrade der bisherigen KinoGER-Installation bleiben Paket- und App-ID erhalten. Der Anzeigename ist KinoTix, die Versionsnummer ist 0.4.5. [Samsung Zertifikate](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html) · [Samsung TV als Testgerät](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html)

## Updates

Das öffentliche WGT ist unsigniert. Persönliche Samsung-Entwicklerzertifikate können Kontakt- und Gerätekennungen enthalten. Bewahre signierte Pakete daher privat auf. Ein vorhandenes WGT lässt sich im Downloadordner direkt mit dem bisherigen Autorenprofil und dem für diesen Fernseher gültigen Distributionszertifikat signieren. Lass die bisherige Installation für das Update bestehen.

```sh
mkdir -p privat
tizen package -t wgt -s 'Mein-TV-Profil' -o "$PWD/privat" -- "$PWD/KinoTix-0.4.5-Samsung-unsigned.wgt"
mv privat/KinoTix-0.4.5-Samsung-unsigned.wgt privat/KinoTix-0.4.5-Samsung.wgt
tizen install -n KinoTix-0.4.5-Samsung.wgt -t '<TV-Ziel>' -- "$PWD/privat"
```

Ein neues WGT aus GitHub wird bei dieser Entwicklerinstallation über einen verbundenen Rechner installiert. Die App besitzt keine öffentliche Berechtigung, ihr eigenes WGT zu installieren. Ein Download oder eine Versionsprüfung allein führt deshalb noch keine Installation durch. Für Updates unmittelbar am Fernseher bietet Samsung seinen Store oder ein genehmigtes Beta-Programm. [Samsung Package API](https://developer.samsung.com/smarttv/develop/api-references/tizen-web-device-api-references/package-api.html) · [Samsung Beta-FAQ](https://developer.samsung.com/tv-seller-office/faq/beta-test.html)

[Prüfstand und bekannte Grenzen](STATUS.md) · [Tests wiederholen](tests/README.md)
