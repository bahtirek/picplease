import Foundation
import Testing

@testable import PicPleaseHelper

/// Not in the test list: the parser behind "Valid scan" and "Unknown code".
@Suite struct SessionLinkParserTests {
    let id = "8F14E45F-CEEA-467A-9575-6E2B5C1E7C3A"

    @Test func readsIdFromPathAndSecretFromFragment() {
        let link = SessionLinkParser.parse("https://picplease.app/s/\(id)#abc_DEF-123", host: "picplease.app")
        #expect(link == SessionLink(sessionId: id.lowercased(), secret: "abc_DEF-123"))
    }

    @Test func refusesOtherLinks() {
        let host = "picplease.app"
        for text in [
            "https://evil.app/s/\(id)#abc",  // other host
            "http://picplease.app/s/\(id)#abc",  // not https
            "https://picplease.app/s/\(id)",  // no secret
            "https://picplease.app/s/\(id)?t=abc",  // old query form
            "https://picplease.app/s/not-a-uuid#abc",
            "https://picplease.app/x/\(id)#abc",
            "https://picplease.app/s/\(id)#a%20b",  // not base64url
            "https://picplease.app/s/\(id)#" + String(repeating: "a", count: 201),
            "hello",
        ] {
            #expect(SessionLinkParser.parse(text, host: host) == nil, "\(text)")
        }
    }
}
