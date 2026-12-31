# Samsung TV · KinoTix 0.4.1

Stand 31. Dezember 2026 für Tizen ab 9.0. Der Zweig `release/samsung-together` enthält den zuvor lokalen Stand des S95F-Zweigs als `b803433`. Vor der Weiterentwicklung wurden dessen Nutzdaten mit dem vorhandenen signierten 0.3.0-Paket verglichen. Die unveröffentlichten Änderungen an Wiedergabe, Profilen, Suche und Startfilm sind enthalten.

## Änderungen in 0.4.1

Widersprechen sich Katalogliste, IMDb-Link, Erscheinungsjahr, eingebettete Filmdaten oder eine eindeutige Titelzuordnung, bleibt die Einzelwiedergabe verfügbar. Der TV bietet dafür keine Vorschau oder gemeinsame Wiedergabe an. Das gilt auch für eine Harry-Potter-Kennung mit eindeutigem Shrek-Titel. Dieselben Prüfungen erkennen den Unterschied auch bei einer Liste ohne IMDb-Kennung oder wenn dieselbe Kennung unter einem widersprüchlichen Schema.org-Filmtitel erscheint. Ein bestätigter englischer Alternativtitel bleibt zulässig. Gegengeprüft wurden Filmreihen, doppelte Kennungen, mehrere widersprüchliche Schema.org-Angaben, Reiseauswahl und der Wechsel zwischen zwei Konten.

Die KI-Suche prüft ausdrücklich angegebene Tonspuren. Fehlende Angaben, Originalsprache oder ein Untertitel belegen keine passende Tonspur. Bestanden haben „mit deutscher Tonspur“, „kein Deutsch“, „höchstens 1h30min“, „maximal 1 Stunde 30 Minuten“, „unter 90 Minuten“ sowie die strikte Untergrenze „mehr als 90 Minuten“.

Bei zwei Anbietern mit derselben Videoadresse bleibt die gespeicherte Auswahl erhalten, wenn sie innerhalb der Wartezeit von 180 ms antwortet. Ohne gespeicherte Auswahl gewinnt die erste passende Antwort. Eine laufende Wiedergabe wechselt bei verspäteter Rückmeldung keine Quelle.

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

| Absolute Differenz der Playerpositionen | 0.4.0, erster Lauf | 0.4.0, zweiter Lauf | 0.4.1 |
| --- | ---: | ---: | ---: |
| Nach Countdown, Mittel über 12 Paare im Abstand von 200 ms | 0,012 s | 0,048 s | 0,090 s |
| Größte Differenz der 12 Paare | 0,012 s | 0,049 s | 0,091 s |
| Nach Wiederverbindung | 0,105 s | 0,055 s | 0,078 s |
| Nach simulierter Pufferpause | 0,033 s | 0,004 s | 0,150 s |
| Nach spätem Beitritt | 0,015 s | 0,013 s | 0,056 s |

Für das signierte 0.4.1-Paket bestanden alle zehn Live-Szenarien mit zwei zeitlich begrenzten Konten. Der zusätzliche Fall prüft den Wiedereinstieg in einen Raum vor dem Countdown. Nur die ausdrückliche Rückkehr aus der Raumliste sendet einmalig `rejoin:true`. Nach erneutem Beitritt über den Code sowie nach einer 16,5 Sekunden langen Unterbrechung müssen Quelle und Bereitschaft erneut bestätigt werden. Bei einer inzwischen fehlenden Quelle blieb der Countdown gesperrt. Während eines bereits begonnenen Films konnte ein Teilnehmer nach Neustart wieder synchron einsteigen.

In den beiden vollständigen Durchläufen von 0.4.0 bestanden alle neun Szenarien des Live-Tests. Dazu gehören gleichzeitige Befehle, Gastgebendenwechsel, Ablehnung unberechtigter Raumabfrage, fehlende Quelle und abweichende Laufzeit. Ein einzelnes offline erfasstes Wiedergabeintervall ließ sich nach dem Neuladen genau einmal nachtragen. Das zweite Konto erhielt es nicht.

Bei zwischenzeitlichen DNS- und Verbindungsproblemen brachen weitere Versuche mit HTTPS-Zeitüberschreitungen ab. In einzelnen Prüfprozessen wurde die Namensauflösung über verschlüsseltes DNS wiederholt. Die nachfolgenden vollständigen Läufe bestanden. Die App pausiert lokal nach 5,5 s ohne frischen Raumzustand. Beim nächsten gültigen Zustand synchronisiert sie sich erneut. Eine langsame Leitung kann den Trailerstart verhindern oder einen Raum unterbrechen. Die Messwerte gelten für die genannten Testbedingungen.

## Prüfstand und Weitergabe

- 45 von 45 automatisierten Widget-Prüfungen im vollständigen Durchlauf einschließlich echtem Trailer, lokalem MP4 mit Index am Ende und einem Update im selben Browserspeicher. Geprüfte Ansichten mit 1280 × 720 und 1920 × 1080 Pixeln. Zwei Profile, Merklisten und Wiedergabestand blieben beim Wechsel von 0.4.0 auf 0.4.1 erhalten. Der direkte Wechsel von 0.3.0 auf 0.4.1 bestand separat. Darin enthalten sind zwei Tests der echten Konten- und Transportmodule mit nachgebildetem Worker und Schlüsselspeicher. Sie prüfen den Raumzugriff bei blockiertem Profilabgleich, die Sitzungserneuerung, das Weiterleitungsverbot und die Abmeldung.
- Die 16 älteren Testreihen zu Suche, Navigation, Startfilm, langem Spulen, Tonspuren und Ausfällen sind nach Anpassung an die neuen Vorgaben grün. Zwei Testumgebungen benötigten die neuen Module und einen Ersatz für die Tizen-Systembibliothek. Die alte Prüfung `stalledManual` scheiterte zunächst, weil sie bei Ladeproblemen einen stillen Wechsel von manueller Auflösung auf Automatik erwartete. Der aktualisierte Test prüft nach 22 Sekunden simulierter Ladepause die Fehlermeldung, den erneuten Versuch mit derselben Auflösung und den Wechsel zur Automatik auf ausdrückliche Auswahl. Alle zehn Playerfälle dieser älteren Reihe sind in den 45 Widget-Prüfungen enthalten.
- Ein älterer Quellentest erwartete bei identischen Videoadressen stets den ersten Listeneintrag und schlug bei umgekehrter Antwortreihenfolge einmal fehl. Drei Wiederholungen und die abschließende Prüfung aller acht Fälle bestanden. Ein zusätzlicher Test gibt beide Antwortreihenfolgen mit und ohne gespeicherten Anbieter gezielt vor und prüft die tatsächliche Zuordnung.
- Das signierte 0.4.1-Paket hat dieselbe Paket- und App-Kennung, beide bisherigen Zertifikatsketten, das gleiche öffentliche Kontoprojekt, den bisherigen Startfilm und dasselbe CA-Bündel wie 0.3.0 und 0.4.0. Der Netzwerk-Worker stimmt bytegenau mit 0.4.0 überein. Beide XML-Signaturen, Gültigkeitsdaten, Dateihashes und die Übereinstimmung aller 45 Nutzdateien mit dem unsignierten WGT wurden geprüft. Eine TV-Freigabe oder Online-Sperrprüfung ist damit nicht belegt.
- Für 0.4.0 wurden drei lokale Paketbezeichner und 301 Verzeichnispräfixe in Diagnosemeldungen des übernommenen Workers neutralisiert. Ein Bytevergleich mit 0.3.0 bestätigt unveränderten ausführbaren Code, Speicherpositionen und Dateinamen. Beide neuen Archive bestehen die Pfadprüfung. Sechs zusätzliche Prüfungen decken die Bereinigung und die Ablehnung unbekannter oder beschädigter Eingaben, privater Schlüssel und Testdaten ab. In Chromium startete der echte Worker vor und nach der Anpassung und gab bei einer unzulässigen HTTP-Adresse und einer unvollständigen HTTPS-Adresse dieselben curl-Fehler über Binär- und Textantworten zurück. Die Samsung-Sockets kommen in diesen beiden Fällen noch nicht zum Einsatz.
- Für GitHub ist ausschließlich `KinoTix-0.4.1-Samsung-unsigned.wgt` mit 22.735.547 Byte vorgesehen. SHA-256 `f880eae8b045b90d9e03a9ce4a590a793a2fa32d421ae4a08b7d156324112958`. Das mit persönlichen und gerätebezogenen Zertifikaten signierte WGT bleibt lokal. Die Entwicklerinstallation benötigt ein zugelassenes Zertifikatsprofil und einen verbundenen Computer. Es gibt keinen selbst installierenden TV-Kanal.
- Ausstehend sind ein physischer Upgrade-Test, erneute Google-Anmeldung mit der TV-Fernbedienung, native AVPlay-/WASM-Wiedergabe und ein längerer Filmabend über getrennte Internetzugänge. Der Release-Stand auf GitHub wird separat bei der plattformübergreifenden Veröffentlichung verifiziert.

[Bedienung und Installation](README.md) · [Prüfungen wiederholen](tests/README.md) · [HTTPS-Transport](TRANSPORT.md)
