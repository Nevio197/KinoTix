# Samsung TV reproduzierbar prüfen

## Widget und Fernbedienung

Die Tests brauchen Node.js mit `node:test`, npm, Playwright und FFmpeg mit libvpx und libx264. Sie erzeugen kurze, neutrale Testbilder als WebM und MP4. Alle Befehle beginnen im Repository-Stamm. Die Umgebung kann über `CHROME_BIN` einen vorhandenen Chromium-Browser verwenden.

```sh
npm ci --prefix samsung/tests
(cd samsung/tests && npx playwright install chromium)
npm test --prefix samsung/tests
```

Ohne weitere Variablen laden die Tests `samsung/widget` mit einem synthetischen Katalog. Die Oberflächentests ersetzen die Tizen-spezifische HTTPS-Schnittstelle und simulieren AVPlay separat. Playwright steuert die echte Widget-Oberfläche mit Pfeiltasten, OK und Zurück. Die HTML-Mediendateien dekodiert Chromium. Mit `KT_TEST_OUT` lassen sich ausgewählte Ansichten in ein lokales Verzeichnis sichern.

`player-regression.test.cjs` führt die zehn Wiedergabeprüfungen der Version 0.3.0 mit lokal erzeugten 40-Sekunden-Dateien in 1080p und 360p aus. Der Fall `stalledManual` prüft die für 0.4.0 geforderte feste manuelle Auflösung. Nach 22 Sekunden simulierter Ladepause muss die App anhalten und einen neuen Versuch anbieten. Beim erneuten Start muss die gewählte Auflösung bestehen bleiben. Erst die Wahl von „Automatisch“ darf die Auflösung wieder freigeben.

Für einen gezielten Durchlauf des geänderten Falls genügt der folgende Befehl.

```sh
node --test --test-name-pattern=stalledManual samsung/tests/player-regression.test.cjs
```

`account.test.cjs` lädt zusätzlich die unveränderten Konten- und Transportmodule des Widgets. Ein nachgebildeter Tizen-Schlüsselspeicher und Worker prüfen, ob der Raumdienst bei blockiertem Profilabgleich weiterläuft, die Sitzung einmal erneuert wird, eine Weiterleitung scheitert und verspätete Antworten nach der Abmeldung verworfen werden.

`transport-worker.test.cjs` lädt die echte Worker-Datei, die CA-Daten und das WebAssembly-Modul. Chromium startet den Worker und übergibt eine unzulässige HTTP-Adresse und eine unvollständige HTTPS-Adresse. Die eingebundene curl-Bibliothek muss beide vor dem Netzwerkzugriff ablehnen und über die Binär- und Textschnittstellen antworten. Ohne `WIDGET_DIR` lädt der Test das kompilierte Verzeichnis `samsung/build/transport` oder wird bei fehlendem Build übersprungen. Für einen Release-Lauf ist `WIDGET_DIR` zu setzen. Die nativen Samsung-Sockets erfordern ein zugelassenes Gerät.

Die folgenden Tests prüfen mit synthetischen Modulen die Pfadbereinigung, die Ablehnung unbekannter Pfade und beschädigter WebAssembly-Dateien.

```sh
python3 samsung/tests/test_transport_paths.py
```

Für eine Prüfung der gepackten Version die eigenen vertrauenswürdigen WGT-Dateien jeweils in einen leeren Ordner entpacken. `WIDGET_DIR` und `KT_PRIOR_WIDGET_DIR` benötigen absolute Pfade. Der zusätzliche Upgradetest lädt zunächst die bisherige App, richtet zwei Profile mit Merklisten und einem Wiedergabestand ein und ersetzt anschließend nur die Widget-Dateien im selben Browserspeicher.

```sh
export WIDGET_DIR="$PWD/dist/samsung/qa/widget"
export KT_PRIOR_WIDGET_DIR="$PWD/dist/samsung/qa/prior"
node --test --test-concurrency=1 samsung/tests/*.test.cjs
```

Mit `KT_TEST_LIVE=1` prüft dieselbe Testreihe zusätzlich die aktuell erreichbare deutsche Vorschau von Harry Potter 3. Dabei gehen HTTPS-Anfragen an die zugeordnete Trailerseite und den öffentlichen Videoanbieter. Die übrigen Filmquellen bleiben rein lokal. Der separate MP4-Test dekodiert auch offline einen Clip mit Index am Dateiende und prüft Abbruch sowie Antwortgrößen.

## Zwei Konten und echter Raumdienst

Für diesen ausdrücklich eingeschalteten Test zwei verschiedene, vorübergehende QA-Konten im zugelassenen Projekt verwenden. Der Test schreibt Layout, Abspielintervalle und Reisepakete in das erste Konto und öffnet private Räume für beide. Keine persönlichen Profile verwenden. Jede geschützte Sitzungsdatei enthält ein JSON-Objekt mit `id` und `access`. Dateien außerhalb des Repositories ablegen und nach dem Test entfernen. Kurzlebige Zugänge nutzt ausschließlich der Node-Prozess für die erlaubten HTTPS-RPCs. Die beiden Browserkontexte erhalten zufällige lokale Identitäten.

```sh
KT_TEST_LIVE=1 KT_TEST_A='/geschützter/Pfad/a.json' KT_TEST_B='/geschützter/Pfad/b.json' \
  node samsung/tests/live.cjs
```

Als letztes Argument ist ein einzelner Test möglich. Verfügbar sind `profile`, `watch`, `episode`, `buffer`, `version`, `missing`, `match`, `no-overlap` und `later`. Der Test erfasst zwölf Positionspaare nach dem Countdown sowie Unterschiede nach Verbindungsverlust, simuliertem Nachladen und spätem Einstieg. Die Differenz muss jeweils unter einer Sekunde bleiben. Das verifiziert Raumdienst und Verhalten der TV-Oberfläche auf einem Rechner. Für Aussagen zu WAN-Verbindungen, AVPlay und dem Tizen-Schlüsselspeicher ist ein weiterer Durchlauf auf autorisierten Geräten in getrennten Netzwerken erforderlich.

## Pakete und Signatur

Der Vergleich benötigt Python mit `lxml` und `cryptography` ab 42. Nur eigene vertrauenswürdige Pakete verwenden. Der erste Dateiname steht für den bisher freigegebenen Referenzstand. Der Vergleich prüft beide XML-Signaturen, die Dateihashes, Zertifikatsketten, das Gültigkeitsfenster des Updates, die App-Kennung, das öffentliche Projekt und die Übereinstimmung mit dem unsignierten Paket. Freigabe und Sperrstatus des Fernsehers sind davon getrennt.

```sh
python3 samsung/tests/verify-widget.py \
  '/privat/Bisheriges-Paket.wgt' \
  '/privat/Neues-signiertes-Paket.wgt' \
  dist/samsung/KinoTix-0.4.0-Samsung-unsigned.wgt
```

Mit `node samsung/tests/build-preview.cjs` lässt sich die gebündelte MP4Box.js-Datei samt Lizenz aus den festgelegten npm-Versionen neu erzeugen. Das ändert die Widget-Quelldateien. Danach das Paket neu bauen und alle Prüfungen wiederholen.
