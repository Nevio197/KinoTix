# KinoTix · Entwicklungsstand

Bestandsaufnahme am 31.12.2026 für den Ausbau aller fünf Plattformen. Die Matrix beschreibt den **Ausgangspunkt**. Stand und Freigaben werden im Verlauf ergänzt. Vorhandene Teilfunktionen sind hier keine Abnahme.

| Nr. und Funktion | Windows x64 | macOS | iPhone | Fire TV | Samsung Tizen |
|---|---|---|---|---|---|
| 01 Trailer | Cover | Cover | Touch fehlt | Fokus fehlt | Fokus fehlt |
| 02 Startseite | Feste Reihen | Feste Reihen | Feste Reihen | Feste Reihen | Feste Reihen |
| 03 Reihen und Empfehlungen | Keine Reihen-IDs | Keine Reihen-IDs | Offen | Offen | Offen |
| 04 Farben | Statisch | Statisch | Statisch | Statisch | Statisch |
| 05 Qualität | Manuell | Manuell | Erste Quelle | MediaPlayer | Lokale Vorarbeit |
| 06 Reise | Warteschlange | Warteschlange | Planung fehlt | Planung fehlt | Planung fehlt |
| 07 KI-Suche | Textindex | Textindex | Textsuche | Textindex | Textsuche |
| 08 Together | Offen | Offen | Offen | Offen | Offen |
| 09 Matching | Offen | Offen | Offen | Offen | Offen |
| 10 Wrapped | Nur Positionen | Nur Positionen | Nur Positionen | Nur Positionen | Nur Positionen |
| 11 Quellen | Ausweichquelle | Ausweichquelle | Offen | Auswahl | Ausweichquelle |

## Auslieferung und Tests

- Windows und Mac starten bei main 5758ed6, GitHub v0.4.11 und mac-v0.4.11. Windows x64 per Tag und GitHub Actions mit signiertem Manifest. Mac lokal universal mit bestehendem Schlüssel für die Updates, ZIP, DMG, Manifest und Signatur als separates Pre-Release. Node, Electron mit eigenen Videos, Offline-Neustart, frühere Updater und Installationskopie sind verfügbar.
- iPhone startet bei codex/ios 5ec3bdd und den lokalen Änderungen. Simulator, Gerätetarget und Entwicklungsidentität verfügbar. Kein öffentlicher iOS-Autoupdater im Repo. Signierbare Pakete und TestFlight getrennt prüfen.
- Fire TV startet bei codex/fire-tv 2fc8112 mit lokaler 0.1.8. Letzte GitHub-APK firetv-v0.1.7. Android-TV-Emulator, Build-Tools und gleicher APK-Schlüssel verfügbar. Der Installer benötigt die Systembestätigung.
- Samsung TV startet bei codex/samsung-s95f 711b742 und lokalen Änderungen bis 0.3.0. Tizen-SDK und Geräteprofil lokal. Kein öffentlicher WGT-Updater. Gerätebezogene Zertifikate bleiben privat. Webtests, Paketprüfung und AVPlay-Doppel separat vom Fernseher dokumentieren.
- Alle Plattformen behalten App-Kennung, lokale Profile und bestehende Synchronisation. Die alten Arbeitskopien bleiben erhalten. Keine privaten Kataloge, Geräteprofile oder Schlüssel ins Git-Repository.

## Arbeitspakete

1. Authentifizierte Räume mit verbindlicher Serverzeit, privaten Stimmen und unabhängigen Clients. Vertrag in [TOGETHER-API.md](TOGETHER-API.md). Kein öffentlicher Realtime-Kanal. Zunächst Migration sowie Last-, Zugriffstests und Zeitmessung.
2. Tatsächliche Katalogdaten haben teils nur Titel, Poster und Jahr, teils IMDb. Es fehlen verlässlich Trailer, Reihenfolge, Version, Laufzeit und Audiosprache. Kuratierte ID-Zuordnungen, explizite Metadaten und lokale semantische Vektoren ergänzen. Unbekannte Werte nicht als Treffer werten.
3. Profilgebundene Startseite, Reiseübergabe und echte Betrachtungsintervalle getrennt von kinotix_sync. Keine rückwirkenden Spielzeiten aus vorhandenen Positionen errechnen.
4. Integration, Bedienung und Wiederanlauf pro Plattform, anschließend signierte Kanäle prüfen und tatsächliche Veröffentlichung mit Downloadprüfung dokumentieren.

## Integration und Freigabe am 31.12.2026

Alle elf Bereiche sind in den fünf Plattformzweigen angebunden. Der Dienst verarbeitet Raum- und Profildaten getrennt vom bisherigen Abgleich. Der erste Mac-Wechsel von 0.4.11 hat in einem isolierten Test mit zwei Profilen, einer Merkliste und drei echten Downloads funktioniert. Zugriffsrechte, Versionen, Pufferpause und Konflikte wurden mit vier unabhängigen Sitzungen gegen den bereitgestellten Dienst geprüft. Im dritten [Internettest zwischen Windows und macOS](qa/README.md) betrug die größte Positionsabweichung bei 126 stabilen Messpaaren 254 ms. Die Pakete für 0.5.0 bestanden 92 Windows- und 111 Mac-Tests sowie die automatisierte Prüfung der bisherigen Profile und Downloads. Die abschließende Prüfung der öffentlichen Updatekanäle wird nach dem Hochladen ergänzt. [Anleitung zu den elf Funktionen](ANLEITUNG-0.5.md)
