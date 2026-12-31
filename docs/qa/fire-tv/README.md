# Gemeinsamer Test von Fire TV und macOS

31. Dezember 2026. Fire TV 0.2.0 in Android TV 12 auf einem isolierten Emulator und der macOS-Client 0.5.0 unter Electron 45.3.2 liefen mit getrennten, temporären Testkonten. Beide Clients verwendeten das produktive Konto- und Raumsystem über reguläres HTTPS. Die Testhülle übernahm die Anmeldung anhand der gültigen temporären Sitzungen. Eigene lokale Datenordner, kein Zugriff auf persönliche Profile. Der Desktop-Updater, der Startfilm und die automatischen Zeitmarken waren für den Test ausgeschaltet. Der Test lief auf einem Mac und nutzte dieselbe Internetverbindung.

In der instrumentierten TV-APK entsprachen classes.dex, Modell, Filmdaten und öffentliche Kontokonfiguration bytegenau dem signierten GitHub-Paket. Die am Mac ausgeführten 54 JavaScript-, HTML- und JSON-Dateien der obersten App-Ebene stimmten bytegenau mit dem App-Archiv im Build mac-universal für 0.5.0 überein. Das Paketmanifest und die Abhängigkeitssperrdatei waren von diesem Vergleich ausgenommen.

## Matching und Together

Zwei vollständige Läufe mit jeweils 21 erfolgreichen Prüfungen. In beiden Richtungen blieb die Schnittmenge der beiden bestätigten IMDb-IDs für Gravity und Interstellar erhalten. Nur lokal am Desktop vorhandene Titel erschienen nicht in der gemeinsamen Auswahl. Die TV-Stimme „Später“, das „Nein“ am Desktop und eine einzelne Ja-Stimme waren jeweils privat. Wiedereinstieg am TV behielt die vorhandene Bewertung bei. Das zweite Ja führte zu einem Treffer. Im ersten Durchlauf startete der Gast am Mac Together, im zweiten der Gast am TV. Die Raum-ID blieb beim Übergang gleich. Der Film hatte die passende IMDb-Kennung, Staffel und Folge standen auf null.

Die Medien waren ausschließlich synthetische, unabhängig auf beiden Geräten abgelegte H.264/AAC-Testvideos von 90 Sekunden. Die gewählten Filmtitel dienten als Metadaten. Beide Player meldeten die Laufzeit vor dem Countdown. Geprüft wurden Start, TV-Pause, Sprung am Desktop bei Pause, Weiterschauen, Abschalten des Emulator-WLANs, Sprung des Desktops während dieses Ausfalls, erneuter Beitritt zur Wiedergabe, Gastgeber-Sperre, Übernahme durch den verbliebenen Teilnehmer und Abmeldung. Die mitprotokollierten Kontrollwerte für die Nutzdaten der Desktop-Raumaufrufe belegten keine mitgesendeten Quelladressen oder Testzugänge. Die temporären Sitzungsdaten und Einladungen gehören nicht ins Protokoll.

| Gastgeber | Bildmaximum beim Start | Nach Sprung und Fortsetzung | Nach Wiederverbindung | Median aller 30 Paare |
|---|---:|---:|---:|---:|
| Fire TV | 200 ms | 264 ms | 390 ms | 222 ms |
| Desktop | 455 ms | 573 ms | 625 ms | 211,5 ms |

Die Werte verwenden je zehn Bildpaare nach drei Sekunden Einpendeln. PixelCopy las die laufende Bildnummer in der Android-Ausgabefläche. Canvas las dieselbe Codierung aus dem aktuellen dekodierten Videobild des Desktop-Players. Die jeweiligen Abfragezeitpunkte wurden mit den Client-Schätzungen der Raumzeit verrechnet. 60 von 60 Bildpaaren nach dem Einpendeln waren gültig, mit 216,5 ms Median und 625 ms Maximum. Die zeitkorrigierte Differenz der gemeldeten Playerpositionen betrug dabei 258 ms im Median und 598 ms maximal. Bei 84 früheren Abfragen waren 82 Bildpaare auslesbar, mit höchstens 723 ms Abstand. Die anderen beiden Abfragen lagen vor einem gültigen Videobild. Die Rohmessungen für [TV als Gastgeber](tvhost-break-1.json) und [Mac als Gastgeber](deskhost-break-1.json) sowie die [Zusammenfassung](aggregate.json) sind beigefügt. Die Zeitwerte in den JSON-Dateien sind Millisekunden.

## Reise und Profile

Der macOS-Client las in einem eigenen frischen Testprofil die zuvor vom Fire TV abgelegte Reiseplanung desselben temporären Testkontos. Reihenfolge und ausgeblendete Reihe wurden erkannt. Wiederholte Abrufe erhöhten weder die Anzahl der Wiedergabeereignisse noch die Wrapped-Sehzeit.

Die Aktion „Plan aus dem Konto“ übernahm sechs Stunden und 15 GB. Ein per Titel-Jahr-Hash bestimmter Testfilm wurde auf dem Computer anhand der dortigen Medienliste zugeordnet. Mit der passenden 720p-Datei meldete die Offlineprüfung Erfolg. Eine nur in 180p vorhandene lokale Kopie war ebenfalls abspielbar und löste eine sichtbare Auflösungswarnung aus. Ein fehlender Titel erschien als nicht verfügbar und führte zu einem leeren Vorschlag. Es wurde kein Download ausgelöst und kein neuer Reiseplan zurückgeschrieben.

## Grenzen

Kein echter Fire TV, keine getrennten Internetanbieter, kein Windows-Lauf und kein Nachweis der Wiedergabe eines vollständigen Spielfilms in diesem Test. Der Mac-Test lief über die instrumentierte Electron-Sitzung, die Android-App über eine Testsignatur. Die unabhängig davon erfolgte Paket- und Updateprüfung ist im [Fire-TV-Zweig](https://github.com/Nevio197/KinoTix/blob/codex/fire-tv/firetv/STATUS.md) dokumentiert.
