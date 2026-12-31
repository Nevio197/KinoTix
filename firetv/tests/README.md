# Fire-TV-Prüfungen

Verwende zwei eigene, leere Android-TV-Emulatoren. Die Tests erzeugen ein lokales Gastprofil und synthetische Kataloge. Der Mehrgeräte-Test trennt vorübergehend das WLAN des zweiten Emulators. Die Android-Instrumentierung ist ein eigenes Testpaket. Das signierte Release enthält weder Testzugänge noch einen Einstieg zur Instrumentierung.

## Bauen und installieren

Erforderlich sind JDK 17, Android Platform 34, Build-Tools 35.0.0, adb, Python 3, FFmpeg mit libvpx, libopus und libx264 sowie die beiden gestarteten Emulatoren. Setze JAVA_HOME und ANDROID_SDK_ROOT. Für die optische Messung wird Android ab API 26 benötigt. Der Referenzlauf verwendete Android TV 12, API 31. Befehle ab Projektwurzel mit den eigenen Emulatornummern ausführen.

    firetv/tests/build.sh
    for tv in emulator-5574 emulator-5576; do
        adb -s "$tv" install -r --no-incremental dist/firetv/KinoTix-$(cat firetv/version.txt)-FireTV-Test.apk
        adb -s "$tv" install -r --no-incremental dist/firetv-qa/runner.apk
    done

Die Tests verwenden eine lokale Wegwerfsignatur. Verwende für ein echtes Upgrade eine eigene Emulatorinstallation mit einer Veröffentlichungssignatur. Installiere diese Test-APK nur auf den leeren Testgeräten. Für parallele Versionsprüfungen lässt sich das Verzeichnis von Testdaten, runner.apk und Messprotokollen mit KINOTIX_FIRETV_QA_DIR ändern. Verwende dann auch bei der Installation des Prüfprogramms denselben Ordner.

## Einzelprüfungen

    for role in offline identity-filters catalog-identity conflict-ui discovery extras tracks automatic cancel trailer; do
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
