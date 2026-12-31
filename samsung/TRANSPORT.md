# Samsung HTTPS-Transport

`window.KinoTransport.request(url, options)` liefert ein Promise mit `{status, body, url}`. `body` ist UTF-8-Text. HTTP-Fehlerstatus bleiben im Ergebnis verfügbar. `KinoTransport.text(url, options)` liefert den Text und lehnt HTTP-Status außerhalb 200–299 ab.

Für zeitkritische GET-Anfragen verwendet der Player `priority: 'playback'` und optional ein `AbortSignal` als `signal`. Zwei eigene Worker bearbeiten diese Anfragen unabhängig von Bildern und Kontozugriffen. Im Leerlauf gibt der Player sie nach 30 Sekunden wieder frei. Ein Abbruch stoppt den betroffenen Abruf. Ein bereits eingereihter abgebrochener Auftrag startet keinen Netzwerkzugriff mehr. Die übrigen Anfragen teilen sich weiterhin einen seriellen Worker.

GET unterstützt zusätzlich `responseType: 'bytes'`. Die Antwort enthält dann ein `Uint8Array`, dessen Speicher vom Worker übertragen wird. Größe, HTTPS-Hostliste, Zertifikatsprüfung und Weiterleitungsgrenzen gelten auch für diese Antworten. Der Aufrufer prüft Dateiformat und MIME-Typ vor der Anzeige. `text()` verwendet immer Textantworten.

Die Optionen enthalten `allowedHosts` mit den exakten HTTPS-Hostnamen aus einem validierten Katalog oder dem Supabase-Projekt. `method` ist `GET` oder `POST`, `headers` enthält Textwerte und `body` den POST-Text. `maxBytes` begrenzt die dekodierte Antwort, standardmäßig auf 2 MiB und höchstens 16 MiB. POST-Daten sind auf 2 MiB begrenzt. Host-, Cookie- und Verbindungsheader werden abgelehnt.

`dns` ist `automatic`, `system` oder `secure`. `false` entspricht `system`. Automatisch folgt auf einen fehlgeschlagenen Verbindungs- oder TLS-Aufbau eine verschlüsselte DNS-Abfrage. Das SDK verbindet zur ermittelten IPv4-Adresse und prüft das Zertifikat weiterhin gegen den ursprünglichen HTTPS-Hostnamen. Die Anfrage wird im Worker mit dem Samsung-Socket-Backend ausgeführt.

GET folgt höchstens fünf Weiterleitungen innerhalb der übergebenen Hostliste. Bei einem Wechsel des Ursprungs bleiben nur Accept und Range erhalten. `redirect: 'error'` lehnt Weiterleitungen ab. POST-Weiterleitungen werden abgelehnt. Kontozugriffe verwenden `dns: false` und `redirect: 'error'`.

`build-transport.sh` verwendet das Samsung Emscripten SDK und eine CA-Datei außerhalb des Repositories. `EMCC`, `EM_CONFIG`, `EM_CACHE`, `EM_PORTS` und `PYTHON` wählen die vorhandene lokale Toolchain. Die generierten Dateien stehen unter `build/transport`. `package-widget.py` nimmt diese Dateien, die explizit gelisteten Widget-Dateien und die Lizenztexte in das WGT auf.

Das ältere Fastcomp-SDK speichert lokale Pfade im Bezeichner des CA-Datenpakets sowie in Dateinamen für Diagnosemeldungen von OpenSSL und curl. `transport_paths.py` setzt den Paketbezeichner und die beiden zugehörigen Abhängigkeitsnamen auf `tizen-fetch.data`. Im Datenabschnitt des WebAssembly-Moduls ersetzt es ausschließlich die erkannten SDK-Verzeichnispräfixe. Alle Dateinamen, Zeichenkettenlängen, Speicheradressen, Abschnittsgrenzen und ausführbaren Bytes bleiben erhalten. Das Skript verarbeitet auch eine bereits kompilierte Version im Verzeichnis `samsung/build/transport`.

Der Build lässt Node.js die Binärdatei mit `WebAssembly.validate` prüfen. Der Paketbau wiederholt die Prüfung und durchsucht sämtliche Nutzdateien nach lokalen Pfaden, privaten Schlüsseln, Zugangsdaten und Kennzeichen der synthetischen Testkataloge. Bei einem Treffer oder unbekannten Format bricht er ab. Den bereits signierten Stand prüft `tests/verify-widget.py` gegen die vorherige vertrauenswürdige Version. Bei Änderungen des SDK oder des Netzwerkcodes muss dieser Vergleich nach einer eigenen Prüfung der neuen Referenz angepasst werden.

Die öffentliche Supabase-Konfiguration wird aus `app/supabase.json` übernommen. `KINOTIX_SAMSUNG_ACCOUNT_CONFIG` kann eine andere Datei angeben. Im Paket stehen ausschließlich Projektadresse und Publishable Key. Ohne diese Datei wird `{}` für den Gastmodus erzeugt.

KinoTix Together reserviert einen weiteren Worker für authentifizierte POST-Anfragen an `/rest/v1/rpc/kinotix_room` mit Weiterleitungsverbot. So wartet der Raumzustand unabhängig von Bildern, der Katalogsuche und dem Profilabgleich. Dieser Worker beendet sich wie die Player-Worker nach 30 Sekunden Leerlauf.

Für eindeutig verknüpfte VIDEOBUSTER-Trailer liest KinoTix die öffentliche Trailerseite über HTTPS. Titel, MIME-Typ und das vorgegebene CDN-Pfadmuster müssen passen. Weiterleitungen, fremde Domains und Query-Parameter sind ausgeschlossen. Die erste Bereichsanfrage liest höchstens 64 KiB, jede weitere höchstens 384 KiB. Der Worker akzeptiert dafür nur den Status 206. Ein Clip darf höchstens 96 MiB an Daten liefern. Wenn der MP4-Index am Ende steht, kann MP4Box.js zuerst dorthin springen. Über die Media Source Extensions gelangt nur die originale H.264-Bildspur in die stumme Vorschau. Die Wiedergabe endet bei einem Fokuswechsel. Es gibt keinen Dateicache und keine gespeicherten CDN-Adressen. Ein fehlerhafter oder zu langsamer Abruf lässt das Cover stehen.

Im Testbericht separat genannte DNS-Hilfen betreffen nur einzelne Prüfprozesse auf dem Entwicklungsrechner. Der ausgelieferte Worker und die DNS-Einstellung am Fernseher bleiben davon unberührt.
