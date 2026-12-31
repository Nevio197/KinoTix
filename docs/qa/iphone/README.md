# KinoTix auf iPhone und Mac

Am 31. Dezember 2026 liefen zwei voneinander getrennte Clients über die produktive Supabase-Schnittstelle. Für die Profilübergabe nutzten sie dasselbe temporäre Konto. Für Film-Match und Together nutzten sie zwei verschiedene temporäre Konten. Der iPhone-Simulator und die Mac-App liefen auf demselben Mac im selben Netzwerk.

Geprüft wurden der iPhone-Quellstand 0.3.0 (7) im Simulator für das iPhone 18 Pro Max mit iOS 27.0 und der Mac-Stand 0.5.0 mit Electron 45.3.2 unter macOS 27.2.1. Die isolierten Kopien nutzten vorab ausgestellte Anmeldesitzungen, die der Dienst geprüft hat. Die Mac-Oberfläche wurde automatisiert bedient. Der iPhone-Test steuerte die Swift-Komponenten und AVPlayer direkt an. Google-Anmeldung, physisches iPhone, zwei unabhängige Internetanschlüsse und der installierte Release-Build waren kein Bestandteil dieses Prüflaufs.

## Profil und Reisepaket

Das iPhone stellte einen Plan für 360 Minuten und 15 GB zusammen. Der Dienst erhielt dafür die Titelkennung und Qualitätswahl. Die öffentliche Medienadresse wurde getrennt durch den bestehenden Medienabgleich synchronisiert. Die Mac-App zeigte den Titel an und legte vor der Bestätigung keinen Download an. Nach der Zustimmung lud sie den veröffentlichten KinoTix-Startclip mit 20.478.681 Bytes. Der Inhalt stimmte bytegenau mit dem vorhandenen Original überein. Die Offline-Prüfung mit dem Decoder war erfolgreich. Der Mac bestätigte anschließend die Rückübertragung des Plans. Auch die ausgeblendete Reihe der Startseite kam in beiden Richtungen an.

Wrapped erfasste beim Abspielen des Testfilms im letzten Durchlauf 9,000 Sekunden vom iPhone in zwei Intervallen und 4,506 Sekunden vom Mac. Nach dem erneuten Profilabgleich standen in der Auswertung dieser drei neuen Intervalle 13,506 Sekunden und genau ein Film. Eine Pause und der übersprungene Abschnitt zählten nicht mit.

## Film-Match und Together

Zwei getrennte lokale Kopien einer synthetisch erzeugten 72-Sekunden-Datei trugen zur Prüfung der Zuordnung dieselben verifizierten Filmmetadaten. Beide Seiten sahen denselben Kandidaten. Der gemeinsame Ja-Treffer führte direkt zum Abspielraum. Beide prüften ihre Quelle und erhielten den Countdown. Der iPhone-Gast pausierte, der Mac sprang auf Sekunde 16, der Gast setzte fort. Bei aktiver Gastgebersperre wies der Dienst den Sprung des Gastes ab. Für 3,7 Sekunden wurden die Abfragen auf dem iPhone ausgesetzt. Währenddessen sprang der Mac auf Sekunde 3. Nach Wiederverbindung synchronisierte der Gast die Position und übernahm nach dem Austritt des Macs die Gastgeberrolle. Anschließend verließ auch das iPhone den Raum.

| Messwert | Ergebnis |
| --- | ---: |
| Messpunkte auf dem iPhone | 325 |
| Messpunkte auf dem Mac | 279 |
| Videoframes am Mac | 923 |
| Eindeutige Messpaare nach dem Einpendeln | 123 |
| Median | 0,049 s |
| 95. Perzentil | 0,099 s |
| Größte Abweichung nach dem Einpendeln | 0,120 s |
| Größte Abweichung einschließlich absichtlicher Unterbrechung und Sprüngen | 17,535 s |

Die Auswertung ordnet jedem iPhone-Messpunkt den zeitlich nächsten Mac-Messpunkt zu. Bei mehrfacher Zuordnung zählt nur das zeitlich engste Paar. Die Zeitstempel durften höchstens 65 Millisekunden auseinanderliegen. Für die stabile Phase mussten beide Player aktiv und verbunden sein und mindestens 1,5 Sekunden lang denselben Raumstand haben. Angegeben ist die absolute Differenz der tatsächlich gemessenen Videopositionen ohne rechnerische Laufzeitkorrektur. Die Datei [Wiedergabe.csv](Wiedergabe.csv) enthält nur relative Messzeiten und Wiedergabewerte.

Die Bildanzahl ist nur beim Mac verfügbar. Die letzte Spalte bleibt für iPhone-Zeilen leer.

[Auswertung der Positionsmessungen](Messung.json)
