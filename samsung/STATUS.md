# Samsung TV · KinoTix 0.4.5

Stand 31. Dezember 2026 für Tizen ab 9.0. Der Zweig `release/samsung-together` enthält den zuvor lokalen Stand des S95F-Zweigs als `b803433`. Vor der Weiterentwicklung wurden dessen Nutzdaten mit dem vorhandenen signierten 0.3.0-Paket verglichen. Die damals lokalen Änderungen an Wiedergabe, Profilen, Suche und Startfilm sind enthalten.

## Änderungen in 0.4.5

Für die Gegenprobe wurde das unveränderte öffentliche Widget 0.4.4 mit vier synthetischen Filmkarten in Chromium geladen. Bei „maximal 90 Minuten“ nahm die App einen mit 85 Minuten gelisteten Film auf, dessen Detailseite 150 Minuten nannte. Die Suche rief keine Detailseite ab. Der Wunsch „zwischen 90 Minuten und 120 Minuten“ lieferte die beiden 85-Minuten-Karten. „Auf Englisch mit deutschen Untertiteln“ führte zur deutschen Tonspur ohne belegte Untertitel. „Kein Deutsch und kein Englisch“ lieferte einen englischen Film.

Mit 0.4.5 wurden bei jeder dieser vier Abfragen alle vier Detailseiten neu abgerufen. Die erste Suche lieferte nur den bestätigten 85-Minuten-Titel. Im Intervall blieben 100 und 120 Minuten. Für die Kombination aus englischem Ton und deutschen Untertiteln gab es in diesem Katalog keinen Treffer. Nach Ausschluss von Deutsch und Englisch blieben Französisch und Spanisch übrig. Positive Fälle für die Kombination aus Ton und Untertiteln wurden getrennt mit strukturierten Angaben und ausgeschriebenen Spurbeschreibungen geprüft.

Bei festen Wünschen zu Laufzeit, Ton oder Untertiteln lädt der TV höchstens zwölf vorrangige Detailseiten. In einem Test mit 18 Einträgen kam der namentlich gesuchte Film trotz letzter Listenposition in die Auswahl. Ungeprüfte Treffer, veraltete Details und abgewiesene Seiten wurden ausgeschlossen. Tatsächlich passende Titel außerhalb dieser Auswahl können fehlen. Serien lassen sich ausdrücklich suchen. Eigene Angaben zu einzelnen Folgen verfeinern die serienweiten Angaben. Im Test schlossen eine abweichende Folgensprache, fehlende deutsche Untertitel oder eine zu lange zweite Folge die jeweilige Serie aus.

Der Player bevorzugt die angefragte Tonspur und übernimmt eine gewünschte Untertitelsprache, soweit die Quelle die Angaben liefert. Getestet wurden ein über die Suchoberfläche gewähltes englisches Video, „Beste Qualität“, die Ersatzquelle nach einem simulierten Ausfall sowie zwei unterschiedlich deklarierte Sprachlisten. Zwei weitere Wechsel zwischen echten Videodateien verwendeten nachgebildete Decoderangaben. Beim Verlust der gewählten Tonspur oder Untertitelsprache kehrte der Player zur vorherigen Auflösung zurück. Später eintreffende oder nicht benannte Spuren lassen sich beim Laden noch nicht zuverlässig prüfen.

Von zwölf neuen Prüfungen zu Laufzeit, Sprachen, Auswahl und Wiedergabe bestand die unveränderte 0.4.4 nur die Prüfung einer bestätigten Karte mit knapper Detailseite. Im gepackten Stand 0.4.5 bestanden alle zwölf.

Bei einer bestätigten Katalogkarte „Kinofassung“ ohne weitere Angaben behielt bereits 0.4.4 die richtige Fassung bis zur Bereitschaft. Wenn nur das ausgewählte Video einen abweichenden Schnitt nannte, übermittelte der TV bisher den Prüfwert der Karte oder gar keinen. Die neue Version nutzt die Angabe der gewählten Variante, danach die Detailseite und zuletzt die bestätigte Karte. Geprüft wurden die vier Herkunftsfälle und ein manueller Quellenwechsel bei identischer Laufzeit. Gegen den echten Raumdienst wurde die andere Gastfassung trotz identischer 45 Sekunden und übereinstimmender Karte abgewiesen. Nach Korrektur der Quelle und erneuter Bestätigung wurde der Start freigegeben.

## Änderungen in 0.4.4

Das signierte Widget 0.4.3 bestätigte in Together irrtümlich eine neun Sekunden lange AAC-Datei im MP4-Container als Film. Chromium meldete null Bildbreite und null Bildhöhe. Der Tizen-Testadapter reproduzierte den Fehler mit einer Liste aus reinen Tonspuren. Von sieben neu hinzugefügten Prüfungen bestanden im Vorgänger drei. Das endgültige 0.4.4-Paket bestand alle sieben, außerdem acht Prüfungen für den Umgang mit fehlenden Videodaten.

Vor der Bereitschaft, nach dem Laden einer anderen Quelle und vor dem Countdown prüft die App die Videospur. Der Standardplayer benötigt positive Bildabmessungen. Samsung AVPlay muss einen Eintrag vom Typ `VIDEO` in den verfügbaren oder aktiven Spuren melden. Sobald die Daten verfügbar sind, räumt die App verspäteten Spurbeschreibungen 1,25 Sekunden ein. Bei unklarer nativer Spurwahl prüft der Standardplayer die Quelle. Bei einer reinen Tondatei geht die Suche nach einer Ersatzquelle weiter. Die Laufzeit der abgewiesenen Datei wird dabei verworfen. Ein stummer H.264-Film bleibt zulässig.

Bei einer Pufferpause merkt sich der Player die letzte verlässliche Position in Sekunden sowie die Revision des Raums zum Messzeitpunkt. Die Entscheidung über den Haltepunkt trifft der Raumdienst. Ein aktueller Messwert einer steuerberechtigten Person darf den Pausenpunkt höchstens drei Sekunden vor die inzwischen erreichte Raumzeit legen. Die letzte ausdrücklich gewählte Position bleibt die Untergrenze. Bei älteren Revisionen, gesperrten Gästen oder fehlenden Messwerten gilt der Zeitstand des Servers. Die Wiederaufnahme übermittelt keine neue Position. Eine laufende Abfrage darf die Revision der vorgemerkten Meldung nicht überschreiben.

## Änderungen in 0.4.3

Eine echte Unterbrechung der WebM-Datenzufuhr über Media Source Extensions zeigte einen Fehler von 0.4.2. Bei 2,646 Sekunden Filmzeit blieb das Bild stehen. Nach 854 Millisekunden sprang die automatische Synchronisierung trotz leerem Puffer auf 3,541 Sekunden. Die Puffermeldung folgte nach 1.152 Millisekunden mit der bereits verschobenen Position. In einer zweiten Probe hob ein `canplay` nach 1.022 Millisekunden die Meldung vorzeitig auf. Der bisherige Test löste nur ein `waiting`-Ereignis aus und ließ das Video weiterlaufen.

In 0.4.3 setzt `together.js` im 125-Millisekunden-Takt die normale Zeitkorrektur aus, solange am Abspielpunkt Daten fehlen. Nach mindestens 600 Millisekunden meldet der Player eine Pufferpause ohne Positionsvorgabe. Beim HTML-Player prüft er Wiedergabebereitschaft, laufende Sprünge und den verfügbaren Bereich. Beim Samsung-Player meldet `media-tracks.js` den Beginn und das Ende des Nachladens. `app.js` kündigt dem Raum auch die Suche nach einer Ersatzquelle an. Eine neue Quelle bestätigt ihre Laufzeit. Der Raumdienst bestimmt die Pause und setzt nach Freigabe der letzten aktiven Quelle mit 700 Millisekunden Vorlauf fort.

In der lokalen Gegenprobe mit 0.4.3 hielt das Bild bei 2,489 Sekunden an. Die Puffermeldung erfolgte nach 636 Millisekunden. Der Player wartete bis zur Datenrückkehr nach 1.723 Millisekunden, richtete sich dann einmalig auf die bestätigten 3,158 Sekunden aus und gab die Pufferpause nach dem Sprung frei. Die 669 Millisekunden bis zum gemeinsamen Anhalten können dem wartenden Gast fehlen. Die Beobachtung gilt für eine lokale Testquelle mit nachgebildetem Raum. Ein nativ wiedergegebenes HLS-Segment auf einem physischen Fernseher wurde nicht getestet.

## Änderungen in 0.4.2

Im Vorgänger konnte die Sitemap einen bekannten Widerspruch zwischen Filmkarte und Detailseite derselben URL verdecken. Eine Karte „Shrek 2“ von 2004 mit Verweis auf „Harry Potter und der Gefangene von Askaban“ ist jetzt auch beim Einstieg über den Suchindex gesperrt. Der Einzelstart bleibt verfügbar. Die Prüfung umfasst die Rückkehr über eine gespeicherte Auswahl, eine fehlende Karte nach Neustart, Verbindungsfehler sowie die Freigabe nach erfolgreicher Korrektur. Für ungelöste Konflikte speichert der TV einen SHA-256-Prüfwert und die Art der betroffenen Angabe lokal. Der Prüfwert verlässt den Fernseher nicht. Bei deaktiviertem oder vollem Gerätespeicher gilt die Sperre innerhalb der Sitzung.

Die Suche prüft bei geforderter oder ausgeschlossener Sprache bis zu zwölf vorrangige Detailseiten. Eine abweichende oder ausdrücklich verneinte Tonspur überschreibt die Anzeige der Filmkarte. Eine nicht erreichbare Detailseite liefert keinen bestätigten Treffer. Das begrenzte Abrufvolumen kann weitere passende Titel außerhalb der überprüften Auswahl auslassen.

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
| 07 | KI-Suche | Komprimierte lokale MiniLM-Vektoren mit 64 Dimensionen, Wunschinterpretation und bestätigte Filter. Geprüft wurden der Interstellar-Beispielwunsch, Zeitspannen, Ton und Untertitel, abweichende Serienfolgen, mehrere Ausschlüsse, fehlende Angaben und der Ausfall des Modells. Keine externen KI-Aufrufe. Die TV-Suche begrenzt das Inventar auf 4.500 Einträge und prüft Kandidaten gezielt nach. |
| 08 | Together | Zwei angemeldete Hauptprofile, privater Code, Link und QR-Ausgabe, Quellenprüfung, Countdown, Hoststeuerung, Pause und Sprung, Folge, Verbindungsabbruch und Wiedereinstieg wurden gegen den echten Raumdienst geprüft. Messwerte und Einschränkungen unten. |
| 09 | Film-Match | Bis zu 200 Filmkennungen je Person. Verdeckte Einzelstimme, gleichzeitiges Ja, Pfeiltasten und Später, Wiedereinstieg, Direktstart und leere Schnittmenge im Live-Test geprüft. Beim Start prüft der Player die Verfügbarkeit noch einmal. |
| 10 | Wrapped | Neue tatsächliche Sehintervalle mit eigener Kennung je Ereignis. Abspielpositionen aus Altversionen ergeben keine Zeit. Pause, Sprung, Trailer, Offline-Nachtrag, doppelte Zustellung, Profiltrennung, Abschaltung und freiwillige QR-Zusammenfassung geprüft. |
| 11 | Quellen | Das aktive Profil lernt lokal aus Startdauer, Auflösung, erfolgreicher Wiedergabe, Ausfällen und Nachladen. Fehler verlieren mit 14 Tagen Halbwertszeit an Gewicht. Ein lokaler Netzausfall wurde nicht als Quellenfehler gespeichert. Keine privaten Adressen in den Messwerten. Unbekannte oder nicht bestätigte Qualitätsvarianten begrenzen Wechsel. |

## Together und Abgleich

Zwei isolierte Chromium-Clients liefen auf einem Mac mit getrennten lokalen Speichern und zwei eigenen, zeitlich begrenzten Testkonten. Beide spielten lokal erzeugte Testclips über einen eigenen Player ab. Ein Node-Prozess leitete die authentifizierten RPCs über echtes HTTPS an das konfigurierte Supabase-Projekt weiter. Die Tests ersetzen damit die native Kontoanmeldung und den Tizen-Transport. Sie prüfen die Internetverbindung zum Raumdienst, belegen jedoch keine getrennten Internetanschlüsse oder physischen Fernseher.

| Absolute Differenz der Playerpositionen | 0.4.0, erster Lauf | 0.4.0, zweiter Lauf | 0.4.1 | 0.4.2 | 0.4.3 | 0.4.4 | 0.4.5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nach Countdown, Mittel über 12 Paare im Abstand von 200 ms | 0,012 s | 0,048 s | 0,090 s | 0,014 s | 0,097 s | 0,026 s | 0,031 s |
| Größte Differenz der 12 Paare | 0,012 s | 0,049 s | 0,091 s | 0,015 s | 0,098 s | 0,027 s | 0,031 s |
| Nach Wiederverbindung | 0,105 s | 0,055 s | 0,078 s | 0,058 s | 0,006 s | 0,025 s | 0,024 s |
| Nach Pufferpause | 0,033 s | 0,004 s | 0,150 s | 0,064 s | 0,120 s | 0,045 s | 0,055 s |
| Nach spätem Beitritt | 0,015 s | 0,013 s | 0,056 s | 0,140 s | 0,128 s | 0,061 s | 0,076 s |

Im Paket 0.4.5 bestanden alle zwölf Szenarien mit zwei temporären Konten. Der zusätzliche Test verglich zwei gleich lange Fassungen mit unterschiedlichen Angaben zum Schnitt. Das Gastgerät meldete den absichtlich unterbrochenen Datenstrom nach 636 Millisekunden. Der Dienst antwortete nach 58 Millisekunden und übernahm den gemeldeten Haltepunkt auf die Millisekunde genau. Ein verspätet übermitteltes Offline-Intervall erschien genau einmal im richtigen Profil. Das Reiseprofil enthielt sechs Einträge. Die Tabelle nennt Stichproben der Playerpositionen, keine garantierten Zeitgrenzen.

Für die endgültige Version 0.4.4 bestanden elf Szenarien mit zwei zeitlich begrenzten Konten. Der Gast bekam in einem Fall anstelle des 45 Sekunden langen Films eine gleich lange AAC-Datei mit derselben Katalogkennung. Er bestätigte keine Bereitschaft und die gastgebende Person konnte keinen Countdown starten. Im Test mit absichtlich unterbrochener Gastquelle meldete Samsung die Pufferpause nach 637 Millisekunden mit der unveränderten Position und der zuvor gemessenen Raumrevision. Nach 62 Millisekunden lag die Antwort des echten Dienstes mit exakt diesem Haltepunkt vor. Nach dem Wiederanlauf betrug der gemessene Abstand der beiden Player 45 Millisekunden. Die Tests für einen gesperrten Gast und eine während der Übertragung veraltete Revision liefen zusätzlich gegen den lokalen Testdienst.

Für die signierten Pakete 0.4.1, 0.4.2 und 0.4.3 bestanden alle zehn Live-Szenarien mit zwei zeitlich begrenzten Konten. Der zusätzliche Fall prüft den Wiedereinstieg in einen Raum vor dem Countdown. Nur die ausdrückliche Rückkehr aus der Raumliste sendet einmalig `rejoin:true`. Nach erneutem Beitritt über den Code sowie nach einer 16,5 Sekunden langen Unterbrechung müssen Quelle und Bereitschaft erneut bestätigt werden. Bei einer inzwischen fehlenden Quelle blieb der Countdown gesperrt. Während eines bereits begonnenen Films konnte ein Teilnehmer nach Neustart wieder synchron einsteigen. In 0.4.3 hielt die Testumgebung beim Gast tatsächlich die Daten zurück. Vor dem Nachladen durfte der Player keinen automatischen Sprung ausführen. Beim früheren Test lief das Testvideo während des simulierten Ereignisses weiter.

In den beiden vollständigen Durchläufen von 0.4.0 bestanden alle neun Szenarien des Live-Tests. Dazu gehören gleichzeitige Befehle, Gastgebendenwechsel, Ablehnung unberechtigter Raumabfrage, fehlende Quelle und abweichende Laufzeit. Ein einzelnes offline erfasstes Wiedergabeintervall ließ sich nach dem Neuladen genau einmal nachtragen. Das zweite Konto erhielt es nicht.

Bei zwischenzeitlichen DNS- und Verbindungsproblemen brachen weitere Versuche mit HTTPS-Zeitüberschreitungen ab. In einzelnen Prüfprozessen wurde die Namensauflösung über verschlüsseltes DNS wiederholt. Die nachfolgenden vollständigen Läufe bestanden. Die App pausiert lokal nach 5,5 s ohne frischen Raumzustand. Beim nächsten gültigen Zustand synchronisiert sie sich erneut. Eine langsame Leitung kann den Trailerstart verhindern oder einen Raum unterbrechen. Die Messwerte gelten für die genannten Testbedingungen.

## Gemeinsame Prüfung mit dem iPhone

Auf demselben Mac spielten das aus dem signierten WGT geladene Samsung-Widget und der iPhone-Simulator eigene synthetische Quellen ab. Beide Filme dauerten 72 Sekunden. Zwischen den Tests wurden getrennte Match-Räume über den echten Dienst verwendet. Für jede TV-Probe nach dem Countdown wurde die zeitlich nächstliegende iPhone-Probe innerhalb von 65 Millisekunden im gemeinsamen Messzeitraum verwendet. Die Tabelle zeigt den absoluten Abstand der gemeldeten Playerpositionen. Die Werte sind erst nach der Auswertung auf ganze Millisekunden gerundet.

Im Grundtest mit dem ersten 0.4.4-Paket und iPhone 0.3.3 pausierte der Gast auf dem TV nach vier Sekunden. Die gastgebende Person sprang auf dem iPhone von 3,937 auf 23,000 Sekunden. Der TV erreichte das neue Ziel in der Messung etwa 408 Millisekunden später. Der Gast setzte die Wiedergabe nach zehn Sekunden fort. Gemessen wurden stabile Abschnitte von 1,000 bis unter 3,800 und 14,000 bis unter 18,750 Sekunden nach dem Countdown sowie Pausen von 5,500 bis unter 6,900 und 8,500 bis unter 9,800 Sekunden.

Im abschließenden HLS-Test der Runde 04 mit dem endgültigen 0.4.4-Paket fehlten dem iPhone nach dem Start für mehrere Sekunden Videodaten. Der Gast bediente den TV während des Films nicht. Die stabilen Messfenster waren 1,000 bis unter 5,500 und 16,000 bis unter 24,750 Sekunden nach dem Countdown. Die Pufferpause wurde von 8,000 bis unter 9,000 Sekunden ausgewertet. Alle weiteren Messpunkte gelten als Übergänge.

| Messabschnitt | Paare | Median in ms | 95. Perzentil in ms | Maximum in ms |
| --- | ---: | ---: | ---: | ---: |
| Grundtest, Wiedergabe | 84 | 148 | 249 | 264 |
| Grundtest, Pause | 30 | 1 | 1 | 1 |
| Grundtest, Übergänge mit gewolltem Sprung | 96 | 145 | 19.063 | 19.063 |
| Grundtest, gesamt | 210 von 211 | 131 | 387 | 19.063 |
| HLS, Wiedergabe | 142 | 57 | 127 | 133 |
| HLS, Pufferpause | 11 | 0 | 0 | 0 |
| HLS, Übergänge | 117 | 38 | 708 | 1.158 |
| HLS, gesamt | 270 von 270 | 49 | 147 | 1.158 |

Für HLS-Runde 02 wurde das Pausenfenster von 9,500 bis unter 10,500 Sekunden ausgewertet. Für die Runden 03 und 04 galt wegen der früheren Erkennung das oben genannte Pausenfenster. Beide früheren Durchgänge nutzten dasselbe erste 0.4.4-Paket wie der Grundtest. Die stabilen Messfenster während der Wiedergabe blieben gleich. Der Gast meldete in keinem der drei Fälle einen eigenen Datenmangel oder eine neue Wunschposition.

| Vorangegangene HLS-Probe | Paare | Median in ms | 95. Perzentil in ms | Maximum in ms |
| --- | ---: | ---: | ---: | ---: |
| 02, Wiedergabe | 147 | 54 | 226 | 286 |
| 02, Pufferpause | 11 | 2.258 | 2.258 | 2.258 |
| 02, Übergänge | 119 | 211 | 2.334 | 2.785 |
| 02, gesamt | 277 von 277 | 70 | 2.258 | 2.785 |
| 03, Wiedergabe | 143 | 109 | 260 | 284 |
| 03, Pufferpause | 11 | 676 | 676 | 676 |
| 03, Übergänge | 117 | 170 | 769 | 1.218 |
| 03, gesamt | 271 von 271 | 119 | 676 | 1.218 |

Bei einem ersten Versuch mit 0.4.3 und iPhone 0.3.2 kam die HLS-Quelle schon beim Vorladen nicht über die Vorbereitung hinaus. Nach der Korrektur pausierten beide Player, die Standbilder lagen zunächst um 2,258 Filmsekunden auseinander. Eine frühere Meldung am iPhone verringerte den Abstand auf 676 Millisekunden. In Runde 02 fehlten dem iPhone die Bilder von Filmsekunde 5,876 bis zur vom Server bestätigten Position 8,134. In Runde 03 meldete es bei +6,547 Sekunden die Position 5,880. Der bisherige Dienst bestätigte 6,556 Sekunden.

In Runde 04 meldete das iPhone bei +6,388 Sekunden die Filmsekunde 5,827 mit aktueller Revision. Der aktualisierte Dienst übernahm genau diese Position und antwortete nach 59 Millisekunden. Der TV erhielt die Pause 721 Millisekunden nach Beginn des iPhone-Aufrufs und stand in der nächsten Probe bei +7,209 Sekunden an dieser Position. Das iPhone lief ab +10,699 und der TV ab +10,718 Sekunden weiter. Während der Pufferpause zeigten die Player dieselbe Abspielzeit.

Die Stichprobe enthielt 239 unterschiedliche TV-Bilder und 233 gelieferte iPhone-Bilder. Die zusätzlich aufgezeichneten Bildzeitstempel lagen in der Pause bei 5,750 Sekunden am TV und 5,792 Sekunden am iPhone. Der TV lief bis zum Eintreffen der Nachricht weiter und korrigierte sein Bild von 6,917 auf 5,750 Sekunden. Damit wiederholte er rund 1,17 Sekunden. Die ersten nach dem Nachladen beobachteten Bilder waren bei 5,833 Sekunden am TV und 5,917 Sekunden am iPhone. Die Positionsdaten wurden unabhängig voneinander zweimal ausgewertet. Für die Mediane wurden bei gerader Anzahl die beiden mittleren Werte gemittelt. Das 95. Perzentil entspricht dem Wert am aufgerundeten Rang 0,95 × Anzahl. Die ergänzenden Bildwerte stammen aus `requestVideoFrameCallback` in Chromium und `AVPlayerItemVideoOutput` im Simulator. Die Stichproben können einzelne Zwischenbilder auslassen. Physische Bild- und Tonausgabe sowie getrennte Internetzugänge sind damit nicht geprüft.

## Prüfstand und Weitergabe

- 79 von 79 automatisierten Widget-Prüfungen im vollständigen Durchlauf einschließlich echtem Trailer, lokalem MP4 mit Index am Ende und einem Update im selben Browserspeicher. Geprüfte Ansichten mit 1280 × 720 und 1920 × 1080 Pixeln. Zwei Profile, Merklisten und Wiedergabestand blieben beim Wechsel von 0.4.4 auf 0.4.5 erhalten. Die direkten Wechsel von 0.3.0, 0.4.0, 0.4.1, 0.4.2 und 0.4.3 auf 0.4.5 bestanden separat. Darin enthalten sind zwei Tests der echten Konten- und Transportmodule mit nachgebildetem Worker und Schlüsselspeicher. Sie prüfen den Raumzugriff bei blockiertem Profilabgleich, die Sitzungserneuerung, das Weiterleitungsverbot und die Abmeldung.
- Der erste Upgradetest für 0.4.2 stoppte vor dem Wechsel, weil sein Versionsabgleich nur 0.3.0 und 0.4.0 akzeptierte. Der Test liest jetzt die Versionsnummer aus der jeweiligen Ausgangsdatei `config.xml` und prüft nach dem Austausch die Zielversion aus den Paketdaten.
- Die in 0.4.4 geprüften 16 älteren Testreihen zu Suche, Navigation, Startfilm, langem Spulen, Tonspuren und Ausfällen sind nach Anpassung an die neuen Vorgaben grün. Zwei Testumgebungen benötigten die neuen Module und einen Ersatz für die Tizen-Systembibliothek. Die alte Prüfung `stalledManual` scheiterte zunächst, weil sie bei Ladeproblemen einen stillen Wechsel von manueller Auflösung auf Automatik erwartete. Der aktualisierte Test prüft nach 22 Sekunden simulierter Ladepause die Fehlermeldung, den erneuten Versuch mit derselben Auflösung und den Wechsel zur Automatik auf ausdrückliche Auswahl. Alle zehn Playerfälle dieser älteren Reihe sind in den 79 Widget-Prüfungen enthalten.
- Von den 13 alten Fällen zur Katalogauswahl bestanden zunächst zwölf. `healthyPrimary` erwartete beim ersten Aufruf ausschließlich die Detailseite. Seit 0.4.2 wird zusätzlich die Katalogliste geprüft. Eine getrennte Testkopie kontrollierte exakt die Startseite und die Detailseite des primären Anbieters, dessen Kennung, Staffel 2 und Folge 3. Alle 13 Fälle bestanden auch in 0.4.5 mit dieser aktualisierten Erwartung. Die übrigen Anbieter erhielten in diesem Fall keinen Abruf.
- Ein älterer Quellentest erwartete bei identischen Videoadressen stets den ersten Listeneintrag und schlug bei umgekehrter Antwortreihenfolge einmal fehl. Drei Wiederholungen und die abschließende Prüfung aller acht Fälle bestanden. Ein zusätzlicher Test gibt beide Antwortreihenfolgen mit und ohne gespeicherten Anbieter gezielt vor und prüft die tatsächliche Zuordnung.
- Das signierte 0.4.5-Paket hat dieselbe Paket- und App-Kennung, beide bisherigen Zertifikatsketten, das gleiche öffentliche Kontoprojekt, den bisherigen Startfilm und dasselbe CA-Bündel wie 0.3.0, 0.4.0, 0.4.1, 0.4.2, 0.4.3 und 0.4.4. Der Netzwerk-Worker stimmt bytegenau mit 0.4.0 überein. Beide XML-Signaturen, Gültigkeitsdaten, Dateihashes und die Übereinstimmung aller 45 Nutzdateien mit dem unsignierten WGT wurden geprüft. Eine TV-Freigabe oder Online-Sperrprüfung ist damit nicht belegt.
- Für 0.4.0 wurden drei lokale Paketbezeichner und 301 Verzeichnispräfixe in Diagnosemeldungen des übernommenen Workers neutralisiert. Ein Bytevergleich mit 0.3.0 bestätigt unveränderten ausführbaren Code, Speicherpositionen und Dateinamen. Beide neuen Archive bestehen die Pfadprüfung. Sechs zusätzliche Prüfungen decken die Bereinigung und die Ablehnung unbekannter oder beschädigter Eingaben, privater Schlüssel und Testdaten ab. In Chromium startete der echte Worker vor und nach der Anpassung und gab bei einer unzulässigen HTTP-Adresse und einer unvollständigen HTTPS-Adresse dieselben curl-Fehler über Binär- und Textantworten zurück. Die Samsung-Sockets kommen in diesen beiden Fällen noch nicht zum Einsatz.
- Für GitHub ist ausschließlich `KinoTix-0.4.5-Samsung-unsigned.wgt` mit 22.742.738 Byte vorgesehen. SHA-256 `e0cdb091ccbfd1b68cc44b82b2a2f767200f6d8116450240841596a8453cdf28`. Das mit persönlichen und gerätebezogenen Zertifikaten signierte WGT bleibt lokal. Die Entwicklerinstallation benötigt ein zugelassenes Zertifikatsprofil und einen verbundenen Computer. Es gibt keinen selbst installierenden TV-Kanal.
- Ausstehend sind ein physischer Upgrade-Test, erneute Google-Anmeldung mit der TV-Fernbedienung, native AVPlay-/WASM-Wiedergabe und ein längerer Filmabend über getrennte Internetzugänge. Der Release-Stand auf GitHub wird separat bei der plattformübergreifenden Veröffentlichung verifiziert.

[Bedienung und Installation](README.md) · [Prüfungen wiederholen](tests/README.md) · [HTTPS-Transport](TRANSPORT.md)
