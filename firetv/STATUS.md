# KinoTix für Fire TV 0.2.0

## Paketstand

Die Android-App trägt weiterhin die ID de.kinotix.firetv. Die Versionsnummer steigt von 0.1.7 mit Code 1007 auf 0.2.0 mit Code 2000. Der Stand enthält den zuvor lokal vorbereiteten Startfilm mit Überspringen. Mindestversion ist Android API 25. Die APK ist für Android-basierte Fire-TV-Geräte bestimmt.

Das signierte Paket KinoTix-0.2.0-FireTV.apk umfasst 21.325.004 Byte. Seine SHA-256-Prüfsumme ist 4cda2cef37e41c09767f05cd008b4970e762a4238cc24d6552007eff1cf04bf8. Die APK-Signaturen v2 und v3 stimmen beim Zertifikat mit der von GitHub bezogenen 0.1.7 überein. Zertifikat SHA-256 a13dfdab9821d663becaf2de9b68dbfce39d735a3d801311ff2b93d1c6d7520a.

Das direkte Update einer vorhandenen 0.1.7 auf das signierte Paket lief in Android TV 12 erfolgreich. Das zweite lokal angelegte Profil blieb aktiv. Nach dem Wechsel zum ersten Profil waren der Testfilm in der Merkliste und der Stand von zwei der fünf Sekunden erhalten. Die Startanimation ließ sich überspringen. Das Release enthält die drei abgestimmten Datendateien und keinen Testzugang.

## Veröffentlichtes Update vom 31. Dezember 2026

Die [GitHub-Vorabversion firetv-v0.2.0](https://github.com/Nevio197/KinoTix/releases/tag/firetv-v0.2.0) ist mit der [signierten APK](https://github.com/Nevio197/KinoTix/releases/download/firetv-v0.2.0/KinoTix-0.2.0-FireTV.apk) veröffentlicht. Das öffentliche GitHub-Verzeichnis enthielt die richtige Version, Dateigröße und SHA-256-Prüfsumme. Ein separater Download war bytegleich mit dem lokal gebauten Paket und bestätigte beide Signaturen.

Der eingebaute Updater lief auf einer zweiten, getrennten Installation von 0.1.7 im Android-TV-12-Emulator. Die installierte Ausgangsdatei entsprach dem veröffentlichten Paket von 0.1.7 mit SHA-256 73356c1484aabd411ee0d53ad4fb5afba32e48ceccbb916ad7211fdf8b3d02b0. Beim ersten Start unmittelbar nach dem Hochfahren meldete die App einen fehlgeschlagenen GitHub-Abruf. Über **Einstellungen → Jetzt prüfen** fand sie anschließend 0.2.0, lud das Update und prüfte es selbst.

Mit dem Steuerkreuz wurden **Update installieren**, die einmalig erforderliche Freigabe von KinoTix als Installationsquelle im Testemulator und die Bestätigung im Android-Installer ausgeführt. Nach **Öffnen** lagen der Testfilm in der Merkliste und der Fortschritt von zwei der fünf Sekunden weiterhin vor. Android bestätigte Version 0.2.0, Code 2000, den System-Paketinstaller und dieselbe Erstinstallationszeit. Die installierte APK hatte die oben dokumentierte SHA-256-Prüfsumme. Beim nächsten Start meldete die App **KinoTix ist aktuell**. Die Freigabe als Installationsquelle wurde im Emulator anschließend auf den Ausgangszustand zurückgesetzt.

Eine weitere, frisch eingerichtete 0.1.7 startete erst nach der erfolgreichen Netzwerkprüfung von Android. Die App lud 0.2.0 beim Start automatisch herunter und zeigte ohne manuelle Updatesuche **Version 0.2.0 ist bereit zur Installation**. Auch hier führte die Bestätigung im Systeminstaller zu Version 0.2.0 mit identischer Prüfsumme. Der überspringbare Startfilm wurde angezeigt. Beide eingebauten Updateprüfungen liefen direkt über GitHub ohne den DNS-Hilfsdienst der Raumtests.

## Funktionen und Prüfungen

Der abschließende Lauf der [TV-Prüfungen](tests/README.md) umfasste 141 Einzelprüfungen, 25 Prüfungen am produktiven Profilabgleich und 29 Prüfungen für Together und Matching. Alle bestanden. Die Prüfung mit der Fernbedienung umfasste die Größen 960 × 540 und 1920 × 1080 im Emulator.

| Funktion | Ergebnis und Grenzen |
|---|---|
| 01 Trailer | Die deutsche Askaban-Vorschau lief stumm nach Verweilen auf der Karte. Plausibilitätsprüfung von Titel, Typ und HTTPS-Ziel, tatsächlicher Videostart, Abbruch, Abschalten und Ausschluss aus dem Verlauf wurden geprüft. 39 deutsche Trailerseiten sind zugeordnet. Bis zum ersten Videobild oder bei fehlender Zuordnung bleibt das Cover stehen. |
| 02 Startseite | Fünf Reihen, Umsortieren, Ein- und Ausblenden, Standard, nächste ungesehene Folge und getrennte Profile geprüft. Synchronisiert wird das angemeldete Hauptprofil. |
| 03 Filmreihen | Über die Suche und die Detailansicht im Testkatalog zeigte Askaban die Teile 1, 2, 4, 5, 6, 7 und 8 in dieser Reihenfolge. Darunter standen separate Empfehlungen. Reihen erfordern bestätigte Daten und lokal vorhandene Titel. |
| 04 Farben | Dominante Farbe, Mindestkontrast und Rückfall auf die Standardfarben bei transparentem Bild geprüft. Die App speichert berechnete Paletten zwischen. |
| 05 Qualität | Echter Wechsel zwischen H.264/AAC mit 720p und 360p. Der manuelle Wechsel per Steuerkreuz erhielt Pause, Zeit, englischen Ton und deutsche Untertitel. Zwei simulierte Pufferereignisse führten zur automatischen Herabstufung. Eine 55-Sekunden-Ersatzfassung für 30 Sekunden führte zurück zur ursprünglichen Variante. Die Aufstiegsentscheidung ist mit Messwerten getestet. Adaptive Streams bleiben beim nativen Player. |
| 06 Reise | Sechs Stunden und 15 GB, Vorrang für ungesehene Folgen, Lücken, Schätzungen, Austauschen und zu knapper Speicher geprüft. Das TV-Hauptprofil übergab die Planung über den Kontodienst an einen zweiten Testclient. Download und lokale Dateiprüfung erfolgen auf einem kompatiblen Computer. |
| 07 KI-Suche | Lokale Vektorsuche mit 947 Einträgen und 64 Dimensionen auf Basis von MiniLM. Getestet mit der Interstellar-Anfrage und harten Sprach- und Laufzeitfiltern. Der Datenbestand mit 171 Filmen ergänzt die eigene Mediathek. Unbekannte Angaben erfüllen keinen Pflichtfilter. Es gibt keine externe KI-Anfrage. |
| 08 Together | Der Raumdienst lief über das Internet. Die zwei Android-TV-Instanzen hatten eigene Konten und eigene Medien. Ergebnisse und Messverfahren stehen unten. |
| 09 Matching | Schnittmenge, private Abstimmung, Wiedereinstieg, gleichzeitige Ja-Stimmen und Wechsel vom bestätigten IMDb-Treffer direkt in den Filmraum bestanden. Pro Teilnehmer werden bis zu 200 Kennungen abgeglichen. Der persönliche Player prüft die Quelle vor dem gemeinsamen Start. |
| 10 Wrapped | Gemessene Wiedergabe, Pausen, Sprünge, doppelte und überlappende Ereignisse, Jahreswechsel, Marathon, Offline-Nachtrag, wiederholter Abruf und Deaktivierung geprüft. Nur tatsächlich erfasste Intervalle zählen. Die Abschlusskarte kann freiwillig per QR-Code als Text übernommen werden. |
| 11 Quellen | Wertung von Qualität, Anlaufzeit, Unterbrechungen, Fehlern und Erfolg, zeitlicher Abbau und manuelle Wahl geprüft. Die lokale Statistik verwendet einen Hash aus Anbieterhost und Quellenposition. Private Links und Tokens gehören nicht in die Statistik. Die Einstufung lokaler Netzfehler ist von Android-Netzsignalen abhängig. |

## Together im Detail

Die zwei isolierten TV-Instanzen unter Android TV 12 verwenden je eine eigene synthetische Kopie des Videos. Der produktive Raumdienst übermittelt Steuerdaten und die Raumzeit. Beide Testkonten waren zeitlich begrenzt. Ein lokaler CONNECT-Proxy half nur im Testprozess bei zeitweiligen DNS-Störungen. Die TLS-Prüfung erfolgte Ende zu Ende im Android-Client.

Der Test belegte die Ablehnung eines nicht eingeladenen Kontos. Eine fehlende Quelle und eine abweichende Laufzeit von 55 statt 90 Sekunden verhinderten den Start. Geprüft wurden Countdown, Pause und Sprung durch den Gast, konkurrierende Sprünge, Sperre und Freigabe durch den Gastgeber, Pufferstopp über einen simulierten Player-Callback, echte WLAN-Unterbrechung im Gastemulator, Rückkehr, später Beitritt, Folgenwechsel, neue Bereitschaftsprüfung sowie die Übernahme beim Verlassen durch den Gastgeber. Die anschließende private Filmabstimmung führte mit der gemeinsamen IMDb-Kennung bis zur Wiedergabe.

### Messung am Freigabekandidaten

Das Testvideo codiert in jedem der 1.350 H.264-Bilder eine Bildnummer. Android PixelCopy liest sie aus der tatsächlich ausgegebenen Videofläche. Je Phase wurden zuerst drei Sekunden separat protokolliert und danach zehn Bildpaare ausgewertet. Zeitunterschiede zwischen den Abfragen wurden anhand der abgeglichenen Raumuhr berücksichtigt.

| Phase | Maximaler Bildversatz nach drei Sekunden |
|---|---:|
| Gemeinsamer Start | 376 ms |
| Nach konkurrierenden Sprüngen | 570 ms |
| Nach dem Pufferstopp | 344 ms |
| Nach der WLAN-Unterbrechung | 623 ms |
| Wiederöffnen des gemerkten Raums | 687 ms |
| Beitritt während der Wiedergabe | 768 ms |
| Zweite Folge | 431 ms |
| Film nach dem Match | 773 ms |

Alle 80 eingependelten Bildpaare blieben unter einer Sekunde. Der Median betrug 322 ms, das Maximum 773 ms. Der korrigierte Zeitvergleich des Players lag bei 333 ms im Median und 775 ms maximal. Die unveränderten Android-Positionsmeldungen lagen maximal 826 ms auseinander. Keine dieser 80 Proben fiel in einen unterbrochenen Abspielzustand.

In den jeweils ersten drei Sekunden gab es unter 123 Abfragen 121 auswertbare Bildpaare. Der Median betrug 243 ms. Direkt nach der Netzrückkehr zeigte die erste Bildprobe bei 22 ms noch das 8.033 ms ältere Standbild des Gastgeräts. Bei 220 ms lag der Bildversatz bei 150 ms. Die zwei fehlenden Bildpaare fielen vor die Ausgabe eines gültigen Videobilds.

### Frühere Fehler und offene Prüfungen

- Ein früherer WebM-Lauf erreichte nach dem Einpendeln 290 ms im Median und maximal 953 ms anhand von 70 Positionspaaren. Bei späteren H.264-Läufen sprang die von Android gemeldete Abspielzeit vereinzelt zurück. Ein früher optischer Lauf überschritt nach einem künstlichen Pufferstopp mit 1.092 ms bei einem von 80 Bildpaaren das Ziel. Der Player prüft solche Rücksprünge jetzt kurz und korrigiert anhaltenden Stillstand anhand der Raumzeit. Manuelle Sprünge setzen diese Prüfung zurück.
- Beim Abbruch einer HTTPS-Quelle mit gestörter Namensauflösung blockierte die Freigabe des nativen Players die Oberfläche. Die Freigabe läuft jetzt im Hintergrund. Zurück und der nachfolgende Start einer lokalen Quelle wurden erneut geprüft.
- Der Test für einen manuellen Qualitätswechsel wartete zunächst immer 1,8 Sekunden und prüfte gelegentlich vor dem Laden. Der Test wartet jetzt auf den tatsächlich vorbereiteten Decoder und den abgeschlossenen Sprung. Drei Wiederholungen und die abschließende Prüfrunde bestanden.
- Beide Emulatoren liefen auf demselben Mac am selben Internetanschluss. Ein gemeinsamer Abend über verschiedene Internetanbieter, eine systematische Drosselung realer adaptiver Streams und ein physischer Fire TV bleiben unbestätigt. Geräte mit Vega OS benötigen ein anderes Paketformat.
