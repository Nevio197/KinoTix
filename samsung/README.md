# KinoTix für Samsung TV

Die eigenständige Web-App ist für Samsung-Fernseher ab Tizen 9.0 eingerichtet. Kataloge und Videos lädt der Fernseher selbst über HTTPS. Die Fernbedienung steuert Mediathek, Kategorien, Suche, Merkliste, Profile, Einstellungen und Wiedergabe. Während der Wiedergabe blenden sich Titel und Bedienelemente nach vier Sekunden aus. OK oder die Pfeiltaste nach oben blendet sie ein. Bei Pause bleiben sie sichtbar.

Bei ausgeblendeter Leiste springt ein kurzer Druck auf **Links** oder **Rechts** zehn Sekunden zurück oder vor. Halte die Richtung gedrückt, um schneller zu spulen. Die Vorschau zeigt die Zielzeit. Lass los, um dorthin zu springen. Bei sichtbarer Leiste wählst du mit kurzem Links oder Rechts weiter die Schaltflächen aus. Auch **OK** auf **−10 s** oder **+10 s** sowie die Spultasten einer klassischen Fernbedienung unterstützen das Gedrückthalten.

Beim Start läuft der lokale KinoTix-Startfilm mit Ton. **OK** oder **Zurück** überspringt ihn. Unter **Einstellungen → KinoTix-Startfilm** kannst du ihn für künftige Starts abschalten. Die Einstellung für das Überspringen von Serienintros und Abspännen bleibt unabhängig davon.

Über **Kategorien** öffnest du die Rubriken deiner eingerichteten Kataloge. Wähle mit den Pfeiltasten eine Rubrik und drücke **OK**, um die Titel zu sehen. Eine Rubrik zeigt die ersten Treffer sofort und lädt weitere Titel in dieselbe Liste. Scrolle mit der Fernbedienung nach unten, um weiterzustöbern. **Zurück** aus den Filmdetails bringt dich zu deinem zuletzt ausgewählten Poster.

Die Suche nutzt eine deutsche QWERTZ-Tastatur. Ab zwei Zeichen erscheinen bis zu fünf Titel aus den eingerichteten Quellen. Am rechten Ende einer Tastenreihe führt die Pfeiltaste nach rechts zu den Vorschlägen. OK öffnet den gewählten Titel. Über **Suchen** erreichst du die vollständige Ergebnisliste.

Unter **Einstellungen → Google-Konto** lässt sich die Anmeldung mit dem Handy starten. Verwende dasselbe Google-Konto wie auf den anderen KinoTix-Geräten. Kataloge, portable Videolinks und der Wiedergabestand von **Mein Profil** werden über Supabase synchronisiert. Weitere Profile und ihre Merklisten sowie der Gastverlauf liegen auf dem Fernseher. Die Anmeldung wird im geschützten Tizen-Schlüsselspeicher gesichert. [Konten und Synchronisierung](../docs/SUPABASE.md)

## Wiedergabe in Version 0.3.0

**Schneller starten.** KinoTix lädt Videoquellen unabhängig von Covern. Sobald eine passende Variante verfügbar ist, kann der Player starten. Weitere Varianten erscheinen nach und nach im Menü. **Zurück** schließt zuerst die offene Auswahl für Qualität, Ton, Untertitel oder Schlaftimer. Ein weiterer Druck führt aus dem Player.

**Qualität auswählen.** Unter **Beste Qualität** findest du die bisher verfügbare höchste Auflösung, **Automatisch** und die einzelnen Varianten. Gleich hohe Auflösungen haben zusätzliche Quellennummern. Unter **Einstellungen → Qualität pro Serie merken** bestimmst du, ob sich das aktive Profil die Wahl für weitere Folgen merken soll. Wenn die Stufe fehlt, verwendet KinoTix eine verfügbare Alternative.

**Ton und Untertitel.** Der Standardplayer verwendet HTML5 und bevorzugt, wenn möglich, die deutsche Tonspur. Über **Ton & Untertitel** kannst du verfügbare Spuren auswählen oder Untertitel ausschalten. **Weitere Spuren mit Samsung-Player prüfen** öffnet die aktuelle Stelle mit [Samsung AVPlay](https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html). Über **Zum Standardplayer** wechselst du zurück. Falls der Samsung-Player den Stream nicht öffnen kann, kehrt die App selbst zurück. Welche Spuren auswählbar sind, hängt von Video und TV ab. Die Auswahl wird auf dem Gerät pro Titel und Profil gespeichert.

**Ausfälle während der Wiedergabe.** Bei Fehlern versucht KinoTix zuerst die übrigen Quellen und anschließend die anderen eingerichteten Kataloge. Für den Wechsel braucht es einen eindeutigen passenden Titel und dieselbe Staffel und Folge. Die App behält die ursprüngliche Titel-ID, den Wiedergabestand und eine gesetzte Pause. Mit **Zurück** kannst du die Suche abbrechen.

**Weiterschauen.** Nur eine bestätigte Folge wird als nächste Folge angezeigt. Eine abgeschlossene Serie landet unter **Merkliste → Gesehen und ausgeblendet**. Die Mediathek prüft ältere Einträge im Hintergrund auf neue Folgen. Über **Erneut abspielen** kannst du die letzte Folge bewusst wiederholen. Auf der Titelseite entfernt **Aus Weiterschauen ausblenden** einen Eintrag von der Startseite. Der Stand bleibt erhalten. Du kannst den Eintrag unter **Gesehen und ausgeblendet** öffnen und wieder einblenden.

## Version 0.2.9

Nach einer Weiterleitung lädt KinoTix relative Cover- und Playerlinks von der Zieladresse. Die bisherige Titel-ID bleibt für den Wiedergabestand erhalten. Bei übereinstimmender Titel-ID übernimmt die Suche die Serienangabe und den Titel aus Merkliste und Verlauf des aktiven Profils.

## Aus dem Quellcode bauen

Für den Netzwerk-Worker wird das Samsung Emscripten SDK 1.39.4.7 mit aktivierter Fastcomp-Toolchain verwendet. Seine Intel-Werkzeuge benötigen auf Apple Silicon Rosetta. Python 3.9 bis 3.11, Tizen Studio mit TV-Erweiterung und Samsung Certificate Extension werden ebenfalls benötigt. Das SDK und eine aktuelle CA-Datei liegen außerhalb des Repositories. Die Lizenztexte der eingebundenen Laufzeitkomponenten stehen unter `licenses/`. [Samsung WebAssembly SDK](https://developer.samsung.com/smarttv/develop/extension-libraries/webassembly/download.html) · [CA-Datei von curl](https://curl.se/docs/caextract.html)

Die SDK-Konfiguration sowie `EM_CACHE` und `EM_PORTS` müssen zur aktivierten Samsung-Toolchain gehören. `samsung-sdk-cxx17.patch` wird einmalig auf das unveränderte SDK angewendet. Die folgenden Befehle werden im Repository-Root ausgeführt.

```sh
sdk='/Pfad/zum/Samsung-SDK/emsdk'
patch -d "$sdk/fastcomp/emscripten" -p1 < samsung/samsung-sdk-cxx17.patch
EMCC="$sdk/fastcomp/emscripten/emcc.py" PYTHON=python3 \
  samsung/build-transport.sh '/Pfad/zur/cacert.pem'
python3 samsung/package-widget.py --unsigned \
  dist/samsung/KinoTix-0.3.0-Samsung-unsigned.wgt
```

`package-widget.py` übernimmt aus `app/supabase.json` ausschließlich Projektadresse und öffentlichen Publishable Key. `KINOTIX_SAMSUNG_ACCOUNT_CONFIG` kann eine andere Konfigurationsdatei auswählen. Ohne Konfiguration ist der Gastmodus verfügbar. Der Netzwerk-Worker entsteht unter `samsung/build/transport`. [Transport-Schnittstelle](TRANSPORT.md)

Erstelle im Samsung Certificate Manager ein Profil mit Autoren- und Distributionszertifikat für das Testgerät. Signiere Updates mit demselben Autorenzertifikat.

```sh
python3 samsung/package-widget.py --profile 'Mein-TV-Profil' \
  --tizen '/Pfad/zu/tizen-studio/tools/ide/bin/tizen' \
  dist/samsung/KinoTix-0.3.0-Samsung.wgt
tizen install -n KinoTix-0.3.0-Samsung.wgt -t '<TV-Ziel>' -- dist/samsung
```

Der Fernseher muss über den Entwicklermodus als autorisiertes Ziel verbunden sein. Für das Upgrade der bisherigen KinoGER-Installation bleiben Paket- und App-ID erhalten. Der Anzeigename ist KinoTix, die Versionsnummer ist 0.3.0. [Samsung Zertifikate](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html) · [Samsung TV als Testgerät](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html)

## Updates

Ein neues WGT aus GitHub wird bei dieser Entwicklerinstallation über einen verbundenen Rechner installiert. Die App besitzt keine öffentliche Berechtigung, ihr eigenes WGT zu installieren. Ein Download oder eine Versionsprüfung allein führt deshalb noch keine Installation durch. Für Updates unmittelbar am Fernseher bietet Samsung seinen Store oder ein genehmigtes Beta-Programm. [Samsung Package API](https://developer.samsung.com/smarttv/develop/api-references/tizen-web-device-api-references/package-api.html) · [Samsung Beta-FAQ](https://developer.samsung.com/tv-seller-office/faq/beta-test.html)
