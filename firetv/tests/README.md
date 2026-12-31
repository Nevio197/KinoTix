# Fire-TV-Prüfungen

Verwende ausschließlich eigene, leere Android-TV-Emulatoren. Die Tests erzeugen ein lokales Gastprofil und synthetische Kataloge. Der Mehrgeräte-Test trennt vorübergehend das WLAN des zweiten Emulators. Die Android-Instrumentierung ist ein eigenes Testpaket. Das signierte Release enthält weder Testzugänge noch einen Einstieg zur Instrumentierung.

## Bauen und installieren

Erforderlich sind JDK 17, Android Platform 34, Build-Tools 35.0.0, adb, Python 3, FFmpeg mit libvpx, libopus und libx264 sowie ffprobe. Starte für Einzelprüfungen einen leeren Testemulator, für Mehrgeräteprüfungen zwei. Setze JAVA_HOME und ANDROID_SDK_ROOT. Für die optische Messung wird Android ab API 26 benötigt. Der Referenzlauf verwendete Android TV 12, API 31. Befehle ab Projektwurzel mit den eigenen Emulatornummern ausführen.

    firetv/tests/build.sh
    for tv in emulator-5574 emulator-5576; do
        adb -s "$tv" install -r --no-incremental dist/firetv/KinoTix-$(cat firetv/version.txt)-FireTV-Test.apk
        adb -s "$tv" install -r --no-incremental dist/firetv-qa/runner.apk
    done

Die Tests verwenden eine lokale Wegwerfsignatur. Verwende für ein echtes Upgrade eine eigene Emulatorinstallation mit einer Veröffentlichungssignatur. Installiere diese Test-APK nur auf den leeren Testgeräten. Für parallele Versionsprüfungen lässt sich das Verzeichnis von Testdaten, runner.apk und Messprotokollen mit KINOTIX_FIRETV_QA_DIR ändern. Verwende dann auch bei der Installation des Prüfprogramms denselben Ordner.

## Einzelprüfungen

    for role in offline identity-filters catalog-identity conflict-ui discovery extras tracks automatic cancel room-video room-buffer-switch room-buffer-hls room-buffer-return trailer; do
        adb -s emulator-5574 shell am instrument -w -e role "$role" \
            de.kinotix.firetv.qa/de.kinotix.firetv.TvChecks
    done

Jeder Durchlauf muss eine Zeile mit result=ok ausgeben. Die letzte Zahl von am instrument allein bestätigt keinen erfolgreichen Test.

| Rolle | Gegenstand |
|---|---|
| offline | Gastmodus, Kennungen, Einladungslinks, Kontowechsel, einmalige Kennzeichnung des Wiedereinstiegs, Uhrabweichungen, Zeitkorrektur, Profilwechsel |
| identity-filters | Widersprüchliche IMDb-Kennungen, vorhandene falsche Filmzuordnungen, Reiseübergabe, Quellen- und Untertitelsprachen, Negation, Zeitspannen und Grenzwerte |
| catalog-identity | Statischer HTML-Katalog mit Sitemap, widersprüchliche Detailseite, gespeicherte Sperre, korrigierte oder entfernte Listen, alte Suchtreffer, parallele Aktualisierung, Tonspuren und erneute Freigabe |
| conflict-ui | Hinweis in den Titeldetails, lokale Merkliste und Wiedergabe mit der Fernbedienung, Korrektur des Titels, erneutes Laden mit erhaltenem Wiedergabestand |
| discovery | Filmdaten und Modell, bestätigte Filmreihe, Ausschluss von Dubletten, IMDb für Matching, Filter und Farben |
| extras | Startseite, Reisepakete, Serienlücken, Wiedergabeintervalle, Jahreswechsel, Statistik, Qualitätsentscheidungen, Quellen |
| tracks | 720p und 360p mit zwei Tonspuren und Untertiteln, manuelle Wahl bei Pause, Weiterschauen |
| automatic | Zwei simulierte Pufferereignisse führen zum echten Auflösungswechsel. Eine zweite, zeitlich unpassende Variante muss zum Rückfall führen. |
| cancel | Fernbedienung während eines fehlgeschlagenen HTTPS-Ladevorgangs, anschließende Wiedergabe |
| room-video | Videospur im Wartezimmer, Austausch einer Audiodatei, Ersatzquelle, falsche Sprache, stummer Film, manueller Wechsel |
| room-buffer-switch | Kontrollfall mit einem pausierten WebM-Decoder, künstlich ausgelöster Puffermeldung und echtem Wechsel der Variante |
| room-buffer-hls | Nativer HLS-Player mit vorenthaltenen Segmenten, verzögerter Raumantwort und Wechsel auf eine zweite verfügbare Quelle |
| room-buffer-return | Derselbe HLS-Player erhält die fehlenden Segmente wieder und setzt ohne Quellenwechsel fort |
| trailer | Videobuster-Vorschau zu Askaban über das Internet, Fokusverlust, Verlauf und Abschalten |
| visual | Optionaler Beispielkatalog für den manuellen Rundgang mit dem Steuerkreuz |

## Katalogmigration von 0.2.1 auf 0.2.2

Auf einem leeren Testgerät mit der instrumentierten 0.2.1 und dem Prüfprogramm aus 0.2.2 erzeugt die Rolle catalog-legacy zwei Testfilme. Einer hat einen Widerspruch, der andere eine nur von der Seitensprache abgeleitete Tonspur. Die Rolle bestätigt vor dem erzwungenen Prozessende, dass Android beide Einstellungsdateien geschrieben hat. Nach dem Upgrade muss catalog-upgrade die erhaltene Merkliste und die Korrektur der Filmdaten bestätigen. Die Katalogtests verwenden einen lokalen HTTPS-Adapter ausschließlich im Prozess des Prüfprogramms. Die HTML- und XML-Antworten stammen aus FixtureCatalog.java.

    adb -s emulator-5574 shell am instrument -w -e role catalog-legacy \
        de.kinotix.firetv.qa/de.kinotix.firetv.TvChecks
    adb -s emulator-5574 install -r --no-incremental dist/firetv/KinoTix-0.2.2-FireTV-Test.apk
    adb -s emulator-5574 shell am instrument -w -e role catalog-upgrade \
        de.kinotix.firetv.qa/de.kinotix.firetv.TvChecks

## Kontodienst über das Internet

Verwende ausschließlich zwei kurzlebige Testkonten mit getrennten IDs. Pro Konto wird eine private JSON-Datei mit den Feldern id und access und den Dateirechten 0600 außerhalb des Projekts benötigt. access enthält den Zugriffstoken ohne Präfix. Das bestehende öffentliche Konto-Setup im Build muss auf das Projekt mit den Raum- und Profilschnittstellen zeigen.

Für die HLS- und MP4-Prüfungen mit echtem Raumdienst genügt ein einzelner isolierter KinoTix-Emulator. Die zweite Kennung beobachtet den Raum über den Dienst. Sie spielt kein eigenes Video ab. Nur die beiden Testkonten verwenden. Der Rechner überträgt die Raumaktionen per HTTPS und hält die Anmeldedaten außerhalb der TV-App. Nach dem Test werden die temporären Dateien im Emulator entfernt und die beiden Teilnehmer verlassen den Raum.

    PYTHONDONTWRITEBYTECODE=1 python3 firetv/tests/buffer.py emulator-5574 "$QA_A" "$QA_B"
    PYTHONDONTWRITEBYTECODE=1 python3 firetv/tests/buffer.py emulator-5574 "$QA_A" "$QA_B" --video
    PYTHONDONTWRITEBYTECODE=1 python3 firetv/tests/buffer.py emulator-5574 "$QA_A" "$QA_B" --anchor

Falls der verwendeten Python-Installation die Stammzertifikate fehlen, kann auf dem Mac mit vorhandenem Systemzertifikatsspeicher dem Befehl SSL_CERT_FILE=/etc/ssl/cert.pem vorangestellt werden. Die HTTPS-Zertifikatsprüfung bleibt aktiv.

Mit --video prüft das zweite Konto die fehlende Bereitschaft einer reinen Audiodatei im Wartezimmer und den späteren Start nach Austausch gegen ein Video. Der Dienst muss den vorzeitigen Start ablehnen. Der Player muss nach der Korrektur des Inhalts unter derselben Adresse per **Erneut prüfen** bereit werden und nach dem Countdown ein Videobild ausgeben.

Mit --anchor prüft der Gastgeber die Rückkehr zur selben HLS-Quelle. Der Test verzögert die Puffermeldung um 650 ms, damit sich der tatsächliche Stillstand von der weiterlaufenden Raumuhr unterscheiden lässt. Die Revision muss unverändert sein. Bei einer Differenz von 0,2 bis 3 Sekunden müssen beide Konten die gemeldete Playerposition auf eine Millisekunde genau als Pausenposition sehen. Nach Freigabe der Segmente muss der Player ohne Quellenwechsel und ohne korrigierenden Zeitsprung weiterlaufen.

Die drei MP4-Dateien im Prüfprogramm sind jeweils 90 Sekunden lang. Sie enthalten H.264 mit AAC, nur AAC oder nur H.264. Der Build prüft das mit ffprobe, der laufende Test noch einmal mit dem Android-Player. Der lokale Testadapter liefert alle drei als video/mp4 aus. Die Auflösungsangabe in der Medienliste und die Dateiendung sind bewusst für Audio und Video gleichartig. Bei einem manuellen Wechsel hält die Probe die Antwort der neuen Quelle zunächst zurück und kontrolliert den Bereitschaftsstatus während des Ladens.

Die drei lokalen Pufferproben verwenden eine kontrollierte Antwort des Raumdienstes. Bei den HLS-Prüfungen spielt der Android-Player ein synthetisches Video ab. Der Adapter im Prüfprogramm hält nach zwölf Sekunden Videomaterial die nächsten Segmente der ersten Quelle zurück. Während der Meldung an den Raum bleibt die Bestätigung über 1,6 Sekunden aus. Der Test misst die Position vor und nach der Freigabe und prüft auf unerwünschte Positionssprünge und übernommene Puffermeldungen. Ab Android 10 lässt sich auch der weiter aktive 25-Sekunden-Timer direkt prüfen.

Die Wechseltests öffnen den regulären Auswahldialog und bedienen ihn mit den Richtungstasten und OK. Die blockierte HLS-Quelle bleibt bis zum Abschluss der Prüfung gesperrt. Beim Vergleich mit der instrumentierten 0.2.2 dasselbe Prüfprogramm verwenden. Die Fälle room-buffer-switch und room-buffer-hls sollen auf der alten Version die Fehler nachweisen und nach dem Upgrade auf die instrumentierte 0.2.3 erfolgreich sein.

Die übrigen Prüfungen des Kontodienstes benötigen zwei Emulatoren.

    export PYTHONDONTWRITEBYTECODE=1
    python3 firetv/tests/profile.py emulator-5574 emulator-5576 "$QA_A"
    KINOTIX_QA_FORMAT=optical python3 firetv/tests/live.py \
        emulator-5574 "$QA_A" emulator-5576 "$QA_B"

profile.py verwendet ein Testkonto an zwei Geräten. live.py verwendet je ein eigenes Konto an zwei Geräten und lehnt reale Geräte ab. Der Test hält die lokale Quellenprüfung beim Wiedereinstieg aus der Raumliste, per Code und nach 16,5 Sekunden ohne Raumabfrage kurz an. Der Gast muss erneut geprüft werden und der Gastgeber muss mit dem Start warten. Im dritten Fall fehlt die frühere Datei, bis die Testquelle wiederhergestellt wird.

Bei lokaler DNS-Störung kann ausschließlich der Testprozess mit KINOTIX_QA_PROXY_PORT einen eigenen HTTP-CONNECT-Proxy auf dem Emulatorhost verwenden. Die TLS-Prüfung bleibt beim Client. Für den Trailer-Einzeltest ist die entsprechende optionale Angabe -e proxyPort PORT. Die Produktiv-App hat diese Funktion nicht.

## Auswertung

Die Dateien unter dist/firetv-qa/ enthalten ausschließlich Messdaten und die Namen der Prüfschritte. measurements-progress.json wird nach jeder Phase ersetzt. measurements-optical.json liegt nach einem vollständigen Lauf vor, auch bei einer Grenzwertüberschreitung. measurements.json wird ausschließlich bei einem Erfolg aktualisiert.

Der Modus optical erzeugt ein 90-sekündiges H.264/AAC-Video mit 15 Bildern pro Sekunde. Eine helle und eine dunkle Kontrollmarkierung sowie elf Bits codieren die laufende Bildnummer. PixelCopy liest sie aus der tatsächlich ausgegebenen Videofläche. Beide Player beziehen jeweils ihre lokale Kopie. Die Steuerbefehle und die maßgebliche Raumuhr kommen über das Internet.

Die ersten drei Sekunden jeder Phase stehen separat im Protokoll. Danach folgen zehn Wertepaarungen je Phase. frame_delta vergleicht die Bilder unter Berücksichtigung der Abfragezeitpunkte. Eine Bildprobe darf höchstens 380 ms alt sein. native_delta vergleicht die Android-Positionsmeldungen direkt. drift_ms vergleicht die vom Player verwendeten Positionen unter Berücksichtigung der Abfragezeitpunkte. Eine fehlende gültige Bildprobe, mehr als 1000 ms Unterschied bei Bild oder Playerzeit oder mehr als zwei unterbrochene Proben nach dem Einpendeln lassen die Phase scheitern. Die Modi webm und mp4 prüfen die Positionsmeldungen ohne Bildcode.
