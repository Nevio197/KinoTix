# Samsung TV · KinoTix 0.4.0

Stand 31. Dezember 2026 für Tizen ab 9.0. Der Zweig `release/samsung-together` enthält den zuvor lokalen Stand des S95F-Zweigs als `b803433`. Vor der Weiterentwicklung wurden dessen Nutzdaten mit dem vorhandenen signierten 0.3.0-Paket verglichen. Die unveröffentlichten Änderungen an Wiedergabe, Profilen, Suche und Startfilm sind enthalten.

## Funktionen und Grenzen

Die Prüfungen betreffen die Widget-Dateien des gebauten Pakets in Chromium. Für AVPlay, den Tizen-Schlüsselspeicher und die Installation auf einem echten Samsung TV ist weiterhin ein autorisiertes Gerät erforderlich.

| Nr. | Funktion | Ergebnis und bekannte Grenze |
| --- | --- | --- |
| 01 | Trailer | Fokus startet nach 1,95 s die stumme Vorschau. Wechsel, Sichtverlust und Playerstart beenden sie. Deaktivierung und manueller Start geprüft. 39 deutsche Trailerseiten, zwei Blender-Trailer und eindeutige Katalogangaben werden unterstützt. Für Harry Potter 3 lief der echte deutsche Trailer zu tt0304141 mit 640 × 480 Pixeln und 98 s Laufzeit. Fehlende, zu langsame oder unklare Treffer lassen das Cover stehen. |
| 02 | Startseite | Fünf Reihen lassen sich sortieren, ausblenden und zurücksetzen. Mediathek ohne Verlauf, getrennte lokale Profile und der Abgleich von „Mein Profil“ wurden geprüft. |
| 03 | Filmreihen | 171 hinterlegte Filme und 28 Reihen ergänzen die eigenen Kataloge. Der vollständige Testkatalog zeigt unter Harry Potter 3 die Teile 1, 2, 4, 5, 6, 7, 8. Separate Empfehlungen, Einzelfilm, Duplikate und Spin-offs geprüft. Ohne eindeutige Metadaten kann eine Reihe fehlen. |
| 04 | Farben | Farben werden lokal aus dem Cover berechnet und für bis zu 96 Bilder im Speicher gehalten. Kontrastgrenzen und Rückfall auf die Standardansicht ohne Bild geprüft. |
| 05 | Automatik | Durchsatz, Puffer und Unterbrechungen trennen die Auflösungswahl von der Quellenwahl. Frühestens nach 7 s herab, nach 35 s stabiler Wiedergabe eine Stufe herauf, höchstens drei Wechsel pro zwei Minuten. Tests mit HTML-Video und kontrollierten Netz- und Puffersignalen prüften Zeit, Pause, manuelle Wahl, abweichende Laufzeit und Wechselgrenzen. Native adaptive Streams wurden am AVPlay-Testadapter geprüft. |
| 06 | Reisemodus | Sechs Stunden und 15 GB ergaben im Test sechs Einträge. Tauschen, Folgenlücken, ungeschaute Reihenfolge, Schätzwerte, lokales Speichern und Übergabe im Hauptprofil geprüft. Der TV plant. Downloadbestätigung, Speicherreserve und lokale Abspielprüfung erfolgen am kompatiblen Rechner. |
| 07 | KI-Suche | Komprimierte lokale MiniLM-Vektoren mit 64 Dimensionen, Wunschinterpretation und bestätigte Filter. Der Interstellar-Beispielwunsch, unbekannte Sprache und Laufzeit sowie der Ausfall des Modells wurden geprüft. Keine externen KI-Aufrufe. Die TV-Suche begrenzt das Inventar auf 4.500 Einträge und prüft Kandidaten gezielt nach. |
| 08 | Together | Zwei angemeldete Hauptprofile, privater Code, Link und QR-Ausgabe, Quellenprüfung, Countdown, Hoststeuerung, Pause und Sprung, Folge, Verbindungsabbruch und Wiedereinstieg wurden gegen den echten Raumdienst geprüft. Messwerte und Einschränkungen unten. |
| 09 | Film-Match | Bis zu 200 Filmkennungen je Person. Verdeckte Einzelstimme, gleichzeitiges Ja, Pfeiltasten und Später, Wiedereinstieg, Direktstart und leere Schnittmenge im Live-Test geprüft. Beim Start prüft der Player die Verfügbarkeit noch einmal. |
| 10 | Wrapped | Neue tatsächliche Sehintervalle mit eigener Kennung je Ereignis. Abspielpositionen aus Altversionen ergeben keine Zeit. Pause, Sprung, Trailer, Offline-Nachtrag, doppelte Zustellung, Profiltrennung, Abschaltung und freiwillige QR-Zusammenfassung geprüft. |
| 11 | Quellen | Das aktive Profil lernt lokal aus Startdauer, Auflösung, erfolgreicher Wiedergabe, Ausfällen und Nachladen. Fehler verlieren mit 14 Tagen Halbwertszeit an Gewicht. Ein lokaler Netzausfall wurde nicht als Quellenfehler gespeichert. Keine privaten Adressen in den Messwerten. Unbekannte oder nicht bestätigte Qualitätsvarianten begrenzen Wechsel. |

## Together und Abgleich

Zwei isolierte Chromium-Clients liefen auf einem Mac mit getrennten lokalen Speichern und zwei eigenen, zeitlich begrenzten Testkonten. Beide spielten lokal erzeugte Testclips über einen eigenen Player ab. Ein Node-Prozess leitete die authentifizierten RPCs über echtes HTTPS an das konfigurierte Supabase-Projekt weiter. Die Tests ersetzen damit die native Kontoanmeldung und den Tizen-Transport. Sie prüfen die Internetverbindung zum Raumdienst, belegen jedoch keine getrennten Internetanschlüsse oder physischen Fernseher.

| Absolute Differenz der Playerpositionen | Erster vollständiger Durchlauf | Wiederholung |
| --- | ---: | ---: |
| Nach Countdown, Mittel über 12 Paare im Abstand von 200 ms | 0,012 s | 0,048 s |
| Größte Differenz der 12 Paare | 0,012 s | 0,049 s |
| Nach Wiederverbindung | 0,105 s | 0,055 s |
| Nach simulierter Pufferpause | 0,033 s | 0,004 s |
| Nach spätem Beitritt | 0,015 s | 0,013 s |

In beiden vollständigen Durchläufen bestanden alle neun Szenarien des Live-Tests. Dazu gehören gleichzeitige Befehle, Gastgebendenwechsel, Ablehnung unberechtigter Raumabfrage, fehlende Quelle und abweichende Laufzeit. Ein einzelnes offline erfasstes Wiedergabeintervall ließ sich nach dem Neuladen genau einmal nachtragen. Das zweite Konto erhielt es nicht.

Bei zwischenzeitlichen DNS- und Verbindungsproblemen brachen weitere Versuche mit HTTPS-Zeitüberschreitungen ab. In einzelnen Prüfprozessen wurde die Namensauflösung über verschlüsseltes DNS wiederholt. Die nachfolgenden vollständigen Läufe bestanden. Die App pausiert lokal nach 5,5 s ohne frischen Raumzustand. Beim nächsten gültigen Zustand synchronisiert sie sich erneut. Eine langsame Leitung kann den Trailerstart verhindern oder einen Raum unterbrechen. Die Messwerte gelten für die genannten Testbedingungen.

## Prüfstand und Weitergabe

- 35 von 35 automatisierten Widget-Prüfungen im vollständigen Durchlauf einschließlich echtem Trailer, lokalem MP4 mit Index am Ende und einem Update im selben Browserspeicher. Geprüfte Ansichten mit 1280 × 720 und 1920 × 1080 Pixeln. Zwei Profile, Merklisten und Wiedergabestand blieben beim Wechsel von 0.3.0 erhalten. Darin enthalten sind zwei Tests der echten Konten- und Transportmodule mit nachgebildetem Worker und Schlüsselspeicher. Sie prüfen den Raumzugriff bei blockiertem Profilabgleich, die Sitzungserneuerung, das Weiterleitungsverbot und die Abmeldung.
- Die 16 älteren Testreihen zu Suche, Navigation, Startfilm, langem Spulen, Tonspuren und Ausfällen sind nach Anpassung an die neuen Vorgaben grün. Zwei Testumgebungen benötigten die neuen Module und einen Ersatz für die Tizen-Systembibliothek. Die alte Prüfung `stalledManual` scheiterte zunächst, weil sie bei Ladeproblemen einen stillen Wechsel von manueller Auflösung auf Automatik erwartete. Der aktualisierte Test prüft nach 22 Sekunden simulierter Ladepause die Fehlermeldung, den erneuten Versuch mit derselben Auflösung und den Wechsel zur Automatik auf ausdrückliche Auswahl. Alle zehn Playerfälle dieser älteren Reihe sind in den 35 Widget-Prüfungen enthalten.
- Das signierte 0.4.0-Paket hat dieselbe Paket- und App-Kennung, beide bisherigen Zertifikatsketten, das gleiche öffentliche Kontoprojekt, den bisherigen Startfilm und dasselbe CA-Bündel wie 0.3.0. Beide XML-Signaturen, Gültigkeitsdaten, Dateihashes und die Übereinstimmung aller 45 Nutzdateien mit dem unsignierten WGT wurden geprüft. Eine TV-Freigabe oder Online-Sperrprüfung ist damit nicht belegt.
- Vor der Freigabe wurden drei lokale Paketbezeichner und 301 Verzeichnispräfixe in Diagnosemeldungen des übernommenen Workers neutralisiert. Ein Bytevergleich mit 0.3.0 bestätigt unveränderten ausführbaren Code, Speicherpositionen und Dateinamen. Beide neuen Archive bestehen die Pfadprüfung. Fünf zusätzliche Prüfungen decken die Bereinigung und die Ablehnung unbekannter oder beschädigter Eingaben ab. In Chromium startete der echte Worker vor und nach der Anpassung und gab bei einer unzulässigen HTTP-Adresse und einer unvollständigen HTTPS-Adresse dieselben curl-Fehler über Binär- und Textantworten zurück. Die Samsung-Sockets kommen in diesen beiden Fällen noch nicht zum Einsatz.
- Für GitHub ist ausschließlich `KinoTix-0.4.0-Samsung-unsigned.wgt` mit 22.732.416 Byte vorgesehen. SHA-256 `6f7fb43681e9ef496d5466d8c45233fec7752e729a92db0fbb266f822e80fefd`. Das mit persönlichen und gerätebezogenen Zertifikaten signierte WGT bleibt lokal. Die Entwicklerinstallation benötigt ein zugelassenes Zertifikatsprofil und einen verbundenen Computer. Es gibt keinen selbst installierenden TV-Kanal.
- Ausstehend sind ein physischer Upgrade-Test, erneute Google-Anmeldung mit der TV-Fernbedienung, native AVPlay-/WASM-Wiedergabe und ein längerer Filmabend über getrennte Internetzugänge. Der Release-Stand auf GitHub wird separat bei der plattformübergreifenden Veröffentlichung verifiziert.

[Bedienung und Installation](README.md) · [Prüfungen wiederholen](tests/README.md) · [HTTPS-Transport](TRANSPORT.md)
