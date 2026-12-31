import XCTest

/// Exercise only the neutral simulator library. No external account, imported catalog or network sign-in is required.
#if targetEnvironment(simulator)
@MainActor
final class KinoTixUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() async throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages","(de)","-AppleLocale","de_DE","-showStartupIntro","NO"]
        app.launch()
        XCTAssertTrue(app.buttons["home-edit"].waitForExistence(timeout: 10))
    }

    override func tearDown() async throws {
        app.terminate()
        app = nil
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.lifetime = .keepAlways
        attachment.name = name
        add(attachment)
    }

    private func element(_ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    private func containing(_ text: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", text)).firstMatch
    }

    private func reveal(_ target: XCUIElement) {
        for _ in 0..<4 {
            if target.exists && target.isHittable { return }
            app.swipeUp()
        }
    }

    func testHomeEditorAndTravelSheet() throws {
        capture("Startseite")
        app.buttons["home-edit"].tap()
        let visibility = app.buttons["home-visibility-catalog"]
        XCTAssertTrue(visibility.waitForExistence(timeout: 4))
        capture("Reihen")
        visibility.tap()
        XCTAssertEqual(visibility.label, "Einblenden")
        app.buttons["home-reset"].tap()
        XCTAssertEqual(visibility.label, "Ausblenden")
        app.buttons["Fertig"].tap()
        app.buttons["travel-open"].tap()
        XCTAssertTrue(app.buttons["travel-plan"].waitForExistence(timeout: 5))
        app.buttons["travel-plan"].tap()
        let result = containing("im Reisepaket")
        XCTAssertTrue(result.waitForExistence(timeout: 12))
        reveal(result)
        capture("Reisevorschlag")
        app.buttons["Fertig"].tap()
        app.buttons["wrapped-open"].tap()
        XCTAssertTrue(element("wrapped-toggle").waitForExistence(timeout: 6))
        capture("Wrapped")
        app.buttons["Fertig"].tap()
    }

    func testGuestTogetherAndClassicSearch() {
        app.tabBars.buttons["Together"].tap()
        XCTAssertTrue(containing("Google-Konto").waitForExistence(timeout: 4))
        capture("Together als Gast")
        app.tabBars.buttons["Suche"].tap()
        XCTAssertTrue(app.buttons["KI-Filmsuche"].waitForExistence(timeout: 4))
        app.buttons["KI-Filmsuche"].tap()
        XCTAssertTrue(containing("Worauf hast du Lust?").waitForExistence(timeout: 4))
        capture("Lokale Filmsuche")
        app.buttons["Titelsuche"].tap()
        XCTAssertTrue(containing("Film oder Serie suchen").waitForExistence(timeout: 4))
    }

    func testInvitationOpensTogetherAndRequiresLogin() throws {
        let invitation = try XCTUnwrap(URL(string: "kinotix://join/012345ABCDEF"))
        app.open(invitation)
        XCTAssertTrue(containing("Google-Konto").waitForExistence(timeout: 8))
        XCTAssertTrue(app.tabBars.buttons["Together"].isSelected)
        capture("Einladung ohne Anmeldung")
    }

    func testLocalPlaybackAndResume() throws {
        guard let row = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@ AND label CONTAINS[c] %@", "Mein Testfilm", "Fortsetzen")).allElementsBoundByIndex.first
        else { throw XCTSkip("Für den Updatetest ist eine isolierte Mediathek erforderlich.") }
        XCTAssertTrue(row.isHittable)
        row.tap()
        let menu = app.buttons["quality-menu"]
        XCTAssertTrue(menu.waitForExistence(timeout: 8))
        let duration = NSPredicate(format: "value CONTAINS[c] 'Laufzeit'")
        expectation(for: duration, evaluatedWith: menu)
        waitForExpectations(timeout: 10)
        XCTAssertFalse(containing("Wiedergabe fehlgeschlagen").exists)
        capture("Wiedergabe")
        menu.tap()
        XCTAssertTrue(containing("Automatisch").waitForExistence(timeout: 4))
        capture("Qualität")
        containing("Automatisch").tap()
        let close = app.buttons["Player schließen"]
        XCTAssertTrue(close.waitForExistence(timeout: 5))
        close.tap()
        XCTAssertTrue(app.buttons["home-edit"].waitForExistence(timeout: 8))
    }

    func testNaturalSearch() throws {
        app.tabBars.buttons["Suche"].tap()
        app.buttons["KI-Filmsuche"].tap()
        let query = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Wie Interstellar'")).firstMatch
        XCTAssertTrue(query.waitForExistence(timeout: 5))
        query.tap()
        let result = containing("Gravity")
        guard result.waitForExistence(timeout: 7) else {
            XCTAssertTrue(containing("Keine bestätigten Treffer").exists)
            capture("Harte Filter ohne Tonspur")
            return
        }
        reveal(result)
        XCTAssertTrue(containing("Deutsch · 91 Min.").exists)
        capture("KI-Ergebnis")
    }

    func testSpokenLanguageAndCompactRuntimeQuery() throws {
        guard containing("Mein Testfilm").exists else { throw XCTSkip("Isolierte Testmediathek fehlt.") }
        app.tabBars.buttons["Suche"].tap()
        app.buttons["KI-Filmsuche"].tap()
        let input = element("search-input")
        input.tap()
        input.typeText("mit deutscher Tonspur, höchstens 1h30min")
        guard containing("Sintel").waitForExistence(timeout: 6) else {
            if containing("Keine bestätigten Treffer").exists {
                throw XCTSkip("Testmediathek ohne bestätigte deutsche Tonspur.")
            }
            return XCTFail("Sintel fehlt in der Kurzfilmauswahl.")
        }
        XCTAssertTrue(containing("Deutsch · 14 Min.").exists)
        XCTAssertFalse(containing("Gravity").exists)
        capture("Deutsche Tonspur bis 90 Minuten")
        app.buttons["Suchfeld leeren"].tap()
        input.tap()
        input.typeText("mit deutscher Tonspur, mehr als 160 Minuten")
        XCTAssertTrue(containing("Interstellar").waitForExistence(timeout: 6))
        XCTAssertFalse(containing("Sintel").exists)
        capture("Deutsche Tonspur über 160 Minuten")
    }

    func testFilmSeriesAndRecommendations() throws {
        app.tabBars.buttons["Suche"].tap()
        let field = element("search-input")
        XCTAssertTrue(field.waitForExistence(timeout: 4))
        field.tap()
        field.typeText("Gefangene")
        let link = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", "Gefangene von Askaban")).firstMatch
        guard link.waitForExistence(timeout: 5) else { throw XCTSkip("Isolierter Filmkatalog fehlt.") }
        link.tap()
        XCTAssertTrue(app.buttons["together-create"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["trailer-toggle"].waitForExistence(timeout: 5))
        capture("Titelseite")
        let recommendations = containing("Das könnte dir auch gefallen")
        reveal(recommendations)
        XCTAssertTrue(recommendations.exists)
        capture("Filmreihe und Empfehlungen")
    }

    func testProfilesReturnToOriginalGuest() throws {
        guard containing("Mein Testfilm").exists else { throw XCTSkip("Isolierte Mediathek fehlt.") }
        func profiles() {
            app.tabBars.buttons["Einstellungen"].tap()
            let link = element("profiles-list")
            XCTAssertTrue(link.waitForExistence(timeout: 5))
            link.tap()
            XCTAssertTrue(element("profile-main").waitForExistence(timeout: 5))
        }
        profiles()
        if element("profile-local").exists {
            element("profile-local").tap()
        } else {
            let name = element("profile-name")
            name.tap()
            name.typeText("Testprofil")
            element("profile-create").tap()
        }
        XCTAssertTrue(app.buttons["home-edit"].waitForExistence(timeout: 6))
        XCTAssertFalse(containing("Mein Testfilm").exists)
        capture("Eigenes Profil")
        profiles()
        element("profile-main").tap()
        XCTAssertTrue(containing("Mein Testfilm").waitForExistence(timeout: 6))
    }

    func testTouchPreviewAndStop() throws {
        guard containing("Mein Testfilm").exists else { throw XCTSkip("Isolierte Mediathek fehlt.") }
        app.tabBars.buttons["Suche"].tap()
        let field = element("search-input")
        field.tap()
        field.typeText("Gefangene")
        let link = containing("Gefangene von Askaban")
        guard link.waitForExistence(timeout: 5) else { throw XCTSkip("Testtitel fehlt.") }
        link.tap()
        let button = app.buttons["trailer-toggle"]
        XCTAssertTrue(button.waitForExistence(timeout: 6))
        reveal(button)
        button.tap()
        let video = element("trailer-active")
        XCTAssertTrue(video.waitForExistence(timeout: 26))
        capture("Stumme Vorschau")
        reveal(button)
        button.tap()
        XCTAssertTrue(video.waitForNonExistence(timeout: 5))
        XCTAssertTrue(button.label.contains("Trailer ansehen"))
        if app.frame.height < 750 {
            button.tap()
            XCTAssertTrue(video.waitForExistence(timeout: 35))
            app.swipeUp()
            if video.exists { app.swipeUp() }
            XCTAssertTrue(video.waitForNonExistence(timeout: 5))
            app.swipeDown()
            XCTAssertTrue(button.waitForExistence(timeout: 5))
            XCTAssertTrue(button.label.contains("Trailer ansehen"))
        }
    }

    func testWrappedMeasuredCardsAndShareControl() throws {
        guard containing("Mein Testfilm").exists else { throw XCTSkip("Isolierte Mediathek fehlt.") }
        app.buttons["wrapped-open"].tap()
        let next = app.buttons["wrapped-next"]
        XCTAssertTrue(next.waitForExistence(timeout: 5))
        capture("Gemessene Kinozeit")
        for _ in 1...5 { next.tap() }
        XCTAssertTrue(containing("Abschlusskarte teilen").waitForExistence(timeout: 5))
        capture("Abschlusskarte")
        app.buttons["Fertig"].tap()
    }
}
#endif
