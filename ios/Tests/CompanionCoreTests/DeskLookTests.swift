import Foundation
import XCTest
@testable import CompanionCore

final class DeskLookTests: XCTestCase {
    func testADeskCorsoShipsWithKeepsItsOwnColour() {
        XCTAssertEqual(DeskLook.color(name: "Deal Desk", given: "green"), "desk-indigo")
        XCTAssertEqual(DeskLook.color(name: " deal desk ", given: "green"), "desk-indigo")
    }

    func testAnyOtherDeskKeepsTheColourItWasGiven() {
        XCTAssertEqual(DeskLook.color(name: "Client Events", given: "pink"), "pink")
    }

    /// The Mac's list is the one these came from; a Desk added there needs its colour here.
    func testMatchesTheMacsList() throws {
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0 ..< 4 { root.deleteLastPathComponent() }
        let source = root.appendingPathComponent("src/lib/desk-marks.ts")
        guard let text = try? String(contentsOf: source, encoding: .utf8) else { throw XCTSkip("no Mac source beside the app") }
        let row = try NSRegularExpression(pattern: #"^\s+"([a-z ]+)": "(indigo|sky|coral|graphite|stone|plum)","#, options: .anchorsMatchLines)
        let rows = row.matches(in: text, range: NSRange(text.startIndex..., in: text))
        XCTAssertGreaterThan(rows.count, 5)
        for match in rows {
            let name = String(text[try XCTUnwrap(Range(match.range(at: 1), in: text))])
            let color = String(text[try XCTUnwrap(Range(match.range(at: 2), in: text))])
            XCTAssertEqual(DeskLook.color(name: name, given: ""), "desk-\(color)", name)
        }
    }

    func testBothOfOurLinkSchemesOpenAChat() throws {
        let corso = CompanionDeepLink.parse(try XCTUnwrap(URL(string: "corso://chat/t-1")))
        XCTAssertNotNil(corso)
        XCTAssertEqual(corso, CompanionDeepLink.parse(try XCTUnwrap(URL(string: "openmausbot://chat/t-1"))))
    }
}
