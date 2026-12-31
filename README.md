# <img src="app/art/mark.png" width="38" height="38" alt=""> KinoTix

Desktop-Videoplayer für Windows x64 und macOS. Unter **Hinzufügen** kannst du eine Webadresse prüfen oder eine Datei auswählen. KinoTix erkennt unterstützte Videolinks, [Medienlisten](examples/medienliste.json) und [Kataloge](docs/KATALOGE.md). Die Mediathek ist auch im Gastmodus verfügbar.

**KinoTix herunterladen** · [Windows x64 0.5.5 (EXE)](https://github.com/Nevio197/KinoTix/releases/download/v0.5.5/KinoTix-0.5.5-Windows-x64-Setup.exe) · [Mac mit Apple Silicon oder Intel 0.5.5 (DMG)](https://github.com/Nevio197/KinoTix/releases/download/mac-v0.5.5/KinoTix-0.5.5-macOS-universal.dmg)

**Weitere Geräte** · [iPhone und Simulator](https://github.com/Nevio197/KinoTix/releases/tag/ios-v0.3.3) · [Fire TV](https://github.com/Nevio197/KinoTix/releases/tag/firetv-v0.2.4) · [Samsung TV](https://github.com/Nevio197/KinoTix/releases/tag/samsung-v0.4.5)

Für iPhone und Samsung TV müssen die öffentlichen Gerätepakete vor der Installation passend signiert werden. Android-basierte Fire-TV-Geräte brauchen bei der Aktualisierung eine Bestätigung am Fernseher.

## Änderungen in 0.5.5

Wenn von zwei passenden Kopien nur eine erreichbar ist, kann Film-Match sie auch nach dem Wiedereinstieg finden. Die KI-Filmsuche versteht Zeitspannen und getrennte Wünsche zu Ton und Untertiteln. Für Reisen bevorzugt KinoTix eine passende Sprache und Fassung vor der kleinsten Datei. Beim Fortsetzen gilt das bestätigte Speicherbudget weiter. Die Offline-Prüfung liest auch ein Bild nahe dem Filmende und meldet unvollständige MP4-Daten.

## Änderungen in 0.5.4

Together prüft vor dem Countdown, ob jede Quelle ein Videobild liefert. Eine reine Tondatei blockiert den Start auch bei identischer Laufzeit. Wechsle zur passenden Quelle oder wähle nach einer Reparatur **Quelle erneut prüfen**. Bei Pufferproblemen kann der Raum am letzten abspielbaren Bild anhalten, sofern das betroffene Gerät den Raum steuern darf.

## Änderungen in 0.5.3

Film-Match prüft vor einem Ja und beim Start des Treffers erneut, ob die Datei noch verfügbar ist. Fehlt etwa eine externe Festplatte, bleibt die Runde offen. Wenn in Together eine andere Quelle übernimmt, wartet der Player mit der Anzeige, bis er die gemeinsame Position erreicht hat.

[Pakete, Quellstände und Prüfsummen aller Plattformen](docs/qa/PAKETE.md)

## Änderungen in 0.5.2

Fehlt im gemeinsamen Film ein Videosegment, hält Together die Wiedergabe der Gruppe kurz an. Sobald die Daten wieder da sind, geht es gemeinsam weiter. Beim Öffnen aus der Merkliste und aus dem Verlauf prüft KinoTix wiederverwendete Katalogadressen. Der Abspielstand des ursprünglichen Films bleibt bei einer Verwechslung erhalten. Die KI-Filmsuche zeigt an, wenn sich die Tonspur weiterer Titel nicht prüfen ließ.

## Änderungen in 0.5.1

KinoTix prüft bei Katalogen auch, ob die Liste und die Detailseite an derselben Adresse verschiedene Filme beschreiben. Bei einem Widerspruch zeigt die App einen Hinweis und hält den Titel aus Trailer, Film-Match und Together heraus. Mit **Filmangaben erneut prüfen** kannst du korrigierte Katalogdaten laden. Bei der KI-Suche haben genauere Tonangaben des Films Vorrang vor älteren Angaben der Liste.

## Neu in 0.5.0

- **Together und Film-Match** verbinden getrennte Geräte in privaten Räumen. Jede Person benötigt ein eigenes angemeldetes Hauptprofil und eine eigene passende Quelle. Über **Gemeinsam ansehen** öffnest du den Filmabend, unter **Together → Auswahlrunde erstellen** stimmt ihr zu zweit ab.
- Die Startseite lässt sich pro Profil anpassen. Filmreihen, Empfehlungen, abschaltbare stumme Trailer, Coverfarben und die lokale KI-Filmsuche helfen bei der Auswahl.
- Der Player stellt die Auflösung automatisch ein und lernt aus den bisherigen Quellen auf diesem Gerät. Im Reisemodus planst du nach Zeit und Speicherplatz und prüfst deine Offline-Dateien vor der Abfahrt.
- **Wrapped** zeigt die gemessene Sehzeit und eine freiwillig teilbare Karte. Statistik und automatische Trailer haben je Profil eigene Schalter.

[Anleitung mit Beispielen](docs/ANLEITUNG-0.5.md) · [Prüfstand, Freigaben und verbleibende Grenzen aller fünf Plattformen](docs/AUFTRAG-STATUS.md)

Mit aktivierten Updates wählst du **Einstellungen → Software-Updates → Jetzt prüfen**. Sobald das Update bereit ist, wähle **Installieren und beenden** und öffne KinoTix bei Bedarf erneut. Bei einer Ausgabe ohne Update-Kanal installierst du einmal das passende Paket oben. Die Mac-App ist ad hoc signiert und von Apple nicht notarisiert. Beim ersten Start kann macOS eine Warnung anzeigen.

Auf der Startseite zeigt **Weiterschauen** den Fortschritt und die Restlaufzeit. Der Player bietet eine Bildvorschau und Zeitmarken auf der Zeitleiste, Lautstärke, Bild-in-Bild, Schlaftimer und Vollbild. Bei verfügbaren Alternativen kann KinoTix nach einem Wiedergabefehler die Quelle wechseln. Tonspurwahl, Qualität und nächste Folge erscheinen bei passenden Medien. [Zeitmarken für Intro und Abspann](docs/ZEITMARKEN.md)

Bei Problemen mit der Namensauflösung versucht KinoTix automatisch einen zweiten Zugriff über verschlüsseltes DNS. Unter **Einstellungen → Verbindung** kannst du den Modus ändern. [Quellen und Verbindung](docs/KATALOGE.md)

Die [Messungen zwischen Windows und macOS](docs/qa/README.md) dokumentieren Countdown, Steuerung und Wiederverbindung über zwei getrennte Internetzugänge. Weitere Prüfungen liefen mit dem [iPhone-Simulator](docs/qa/iphone/README.md) und dem [Android-TV-Emulator](docs/qa/fire-tv/README.md). Der [Desktop-Testbericht](docs/MAC-AUFTRAG.md) dokumentiert auch frühere Versionen.

## Downloads unter Windows und macOS

Ab **0.4.11** kannst du Filme und Serienfolgen auf beiden Plattformen offline ansehen.

- Öffne einen Katalogfilm und wähle **Herunterladen**. Bei Serien findest du den Download-Pfeil direkt an der Folge. **Staffel laden** bietet eine Auswahl einzelner Folgen, aller Folgen oder nur der ungesehenen Folgen.
- **Sparsam** wählt die kleinste gemessene Datei. Meldet die Quelle gar keine Größen, nimmt KinoTix die niedrigste angegebene Auflösung. Beim Einzeldownload kannst du eine andere Variante wählen. Für Staffeln gibt es zusätzlich **Bis 720p** und **Bis 1080p**.
- **Downloads** zeigt den Fortschritt, die Geschwindigkeit, die Restzeit und den belegten Speicher. Du kannst einen Download oder die ganze Warteschlange pausieren. Nach einem Neustart setzt du die unterbrochenen Downloads dort fort. Liefert der Server keine passende Teilantwort mehr, lädt KinoTix die Datei neu.
- Unter **Downloads → Abspielen** funktioniert der Player auch ohne Verbindung zum Katalog. Er setzt an der gespeicherten Stelle fort. Die nächste Folge startet offline nur, wenn sie in derselben Staffel direkt anschließt und schon auf dem Gerät liegt.
- Über den Papierkorb oder **Gesehene löschen** entfernst du lokale Kopien nach Bestätigung. Der Wiedergabestand bleibt erhalten. Downloads sind an das aktive Konto und Profil auf diesem Gerät gebunden. Die Videodateien werden nicht synchronisiert.

Die App speichert je Folge und Profil eine Variante ohne Umwandlung. Sie lädt die Dateien nacheinander und hält 512 MiB als Reserve frei. Ein kleines Vorschaubild entsteht lokal. Die angezeigte Ersparnis bezieht sich auf die größte gemessene Variante des jeweiligen Videos.

## Ohne Konto oder mit Google

Im Gastmodus bleiben Kataloge, Merkliste und Verlauf auf dem jeweiligen Gerät. Mit **Google-Konto → Mit Google anmelden** öffnest du die Anmeldung im Browser. Supabase synchronisiert danach deine importierten Kataloge und den Wiedergabestand von **Mein Profil** zwischen Windows und macOS. [Supabase-Konto einrichten](docs/SUPABASE.md) · [Eigene Kataloge importieren](docs/KATALOGE.md)

## Windows 0.4.7

Unter **Hinzufügen → Domain als Katalog hinzufügen** genügt der Domainname. KinoTix übernimmt auf dem Gerät vorhandene Katalogregeln und erkennt von der Webseite bereitgestellte Kataloge. [Kataloge per Domain einrichten](docs/KATALOGE.md)

## Windows 0.4.6

Unter **Einstellungen → Kataloge → Lokale Kataloge ins Konto übernehmen** lassen sich auch zuvor entfernte Kataloge wieder hinzufügen. Bei einer Browserprüfung bietet KinoTix **Im Browser öffnen** an. Die Suche zeigt an, wenn ein Katalog nicht antwortet, und behält Treffer aus erreichbaren Quellen.

## Windows 0.4.5

Ab zwei Zeichen schlägt die Suche bis zu fünf Titel vor. In der Detailansicht kannst du einzelne importierte Titel entfernen. Über **Einstellungen → Google-Konto → Mit Handy anmelden** scannst du den QR-Code und bestätigst das angezeigte Konto am PC. Angemeldete Geräte teilen direkte HTTPS-Videolinks. Bereits gespeicherte Links kannst du im Kontomenü einzeln übernehmen. [Kontosynchronisierung](docs/SUPABASE.md)

**Auf Fernseher abspielen** sucht DLNA-Medienrenderer im selben IPv4-Netz. Die Schaltfläche steht beim Film und neben jeder Folge. Der Fernseher lädt Webvideos direkt von der Quelle. Für lokale Videos muss KinoTix auf dem PC geöffnet bleiben. Unterstützt der Fernseher Positionssprünge, übernimmt er die zuletzt gespeicherte Abspielposition.

Bei mehreren Tonspuren bevorzugt der Player anfangs Deutsch. Eine manuell gewählte Sprache hat Vorrang. Beim Wechsel der Quelle oder Auflösung berücksichtigt KinoTix auch die gewählte Spur innerhalb dieser Sprache. Die Qualitätswahl zeigt die von der Quelle angebotenen Auflösungen an.

## Bauen

Voraussetzung ist Node.js 24. Aus dem Repository ausführen.

```sh
npm ci --ignore-scripts --prefix app
npm ci --ignore-scripts --prefix windows
npm run windows --prefix windows
```

Auf dem Mac den letzten Befehl durch `npm run mac --prefix windows` ersetzen. Installer liegen danach in `dist/`.

## Updates und öffentliche Releases

Die GitHub-Ausgaben prüfen beim Start auf neue Versionen. Der Updater lädt im Hintergrund und installiert beim regulären Beenden. Windows verwendet das neueste stabile Release mit dem Tag `vX.Y.Z`. Die Mac-Ausgabe sucht separat nach dem höchsten veröffentlichten Tag `mac-vX.Y.Z`. GitHub führt die Mac-Pakete als Pre-Release, damit die Windows-Ausgabe weiterhin das richtige Paket erhält.

Der Release-Workflow baut bei Tags `vX.Y.Z`, die zu `app/package.json` passen, zunächst den Windows-Installer und dessen Update-Dateien. Der Windows-Updater vertraut dem im Build hinterlegten Ed25519-Schlüssel. Er prüft die Signatur des Manifests und anschließend Größe und SHA-256 des Installers. Der Installer verwendet weiterhin die üblichen Windows-Installationsregeln.

Hinterlege im öffentlichen KinoTix-Repository die Actions-Variablen `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` und `KINOTIX_WINDOWS_UPDATE_PUBLIC_KEY`. Der öffentliche Schlüssel wird als Base64-kodierter DER-Schlüssel (SPKI) gespeichert. Hinterlege den passenden privaten PEM-Schlüssel Base64-kodiert als Actions-Secret `KINOTIX_WINDOWS_UPDATE_PRIVATE_KEY`. Behalte denselben Schlüssel für Folgeversionen, damit bereits installierte Builds neue Releases erkennen. Die optionalen Secrets `WINDOWS_CSC_LINK`, `WINDOWS_CSC_PASSWORD` und die Variable `KINOTIX_WINDOWS_PUBLISHER` konfigurieren zusätzlich eine Windows-Authenticode-Signatur.

Für den separaten Mac-Kanal enthält die lokale Datei `app/mac-update.json` die Felder `repository` und `publicKey` mit dem Repository-Namen und dem öffentlichen Ed25519-Schlüssel im gleichen Format. Baue mit `npm run mac:github --prefix windows` und signiere das Manifest mit `node scripts/sign-mac-release.cjs <ZIP-Datei> <privater-PEM-Schlüssel>`. Der private Schlüssel bleibt außerhalb des Projekts. Das Mac-Release enthält DMG, ZIP, `kinotix-macos-universal.json` und `kinotix-macos-universal.json.sig`. Der Updater prüft die Signatur, Größe und SHA-256 der ZIP-Datei sowie die entpackte App vor der Installation. Die Signatur des Manifests ersetzt keine Apple-Notarisierung.

Lokale Builds ohne Update-Konfiguration haben keinen Update-Kanal. Installiere für automatische Updates einmal den dafür konfigurierten GitHub-Build. Teste den Wechsel zwischen zwei Versionen pro Plattform.
