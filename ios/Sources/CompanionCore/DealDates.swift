// How Today and the deals pages say days and times.
//
// A deal's day is a calendar day, not an instant. It is read and written in UTC, so it shows as that very day wherever
// the phone is.
import Foundation

/// `DateFormatter` is slow to make and safe to share once made.
private final class FormatterCache: @unchecked Sendable {
    private let lock = NSLock()
    private var made: [String: DateFormatter] = [:]

    func string(_ date: Date, template: String, locale: Locale, timeZone: TimeZone) -> String {
        lock.lock()
        defer { lock.unlock() }
        let key = "\(template)|\(locale.identifier)|\(timeZone.identifier)"
        if let formatter = made[key] { return formatter.string(from: date) }
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.timeZone = timeZone
        formatter.setLocalizedDateFormatFromTemplate(template)
        made[key] = formatter
        return formatter.string(from: date)
    }
}

public enum DayPart: Hashable, Sendable {
    case morning, afternoon, evening

    /// Morning from 5 to noon, afternoon until 5 pm, evening through the night.
    public init(hour: Int) {
        switch hour {
        case 5..<12: self = .morning
        case 12..<17: self = .afternoon
        default: self = .evening
        }
    }
}

public enum DealDates {
    private static let formatters = FormatterCache()
    private static let utc = TimeZone(identifier: "UTC") ?? .current

    private static func calendar(in timeZone: TimeZone) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar
    }

    /// "YYYY-MM-DD" as midnight UTC; nil for anything else.
    static func instant(_ day: String) -> Date? {
        let parts = day.split(separator: "-", omittingEmptySubsequences: false).compactMap { Int($0) }
        guard day.utf8.count == 10, parts.count == 3 else { return nil }
        let components = DateComponents(year: parts[0], month: parts[1], day: parts[2])
        guard let date = calendar(in: utc).date(from: components), self.day(of: date, in: utc) == day else { return nil }
        return date
    }

    /// The calendar day it is at `date` in `timeZone`.
    public static func day(of date: Date, in timeZone: TimeZone) -> String {
        let parts = calendar(in: timeZone).dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    /// The wall clock at `date` in `timeZone`, "HH:MM", the form a deadline's time is kept in.
    public static func clock(of date: Date, in timeZone: TimeZone) -> String {
        let parts = calendar(in: timeZone).dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
    }

    public static func hour(of date: Date, in timeZone: String?) -> Int {
        let zone = timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
        return calendar(in: zone).component(.hour, from: date)
    }

    /// Someone opening Today in the morning sees last evening's work too.
    public static func startOfYesterday(_ now: Date, in timeZone: TimeZone = .current) -> Date {
        let calendar = calendar(in: timeZone)
        let today = calendar.startOfDay(for: now)
        return calendar.date(byAdding: .day, value: -1, to: today) ?? today
    }

    /// A day this build cannot read is shown as it came rather than as another day.
    private static func say(_ day: String, _ template: String, _ locale: Locale) -> String {
        instant(day).map { formatters.string($0, template: template, locale: locale, timeZone: utc) } ?? day
    }

    /// "Friday, November 20"
    public static func long(_ day: String, locale: Locale) -> String { say(day, "EEEEMMMMd", locale) }
    /// "Thu, Nov 19"
    public static func short(_ day: String, locale: Locale) -> String { say(day, "EEEMMMd", locale) }
    /// "Dec 11, 2026"
    public static func withYear(_ day: String, locale: Locale) -> String { say(day, "MMMdyyyy", locale) }
    /// "Mon"
    public static func weekday(_ day: String, locale: Locale) -> String { say(day, "EEE", locale) }
    /// "23"
    public static func number(_ day: String, locale: Locale) -> String { say(day, "d", locale) }

    /// "17:00" as the person's locale says it: 5:00 PM, 17:00.
    public static func time(_ time: String, locale: Locale) -> String {
        let parts = time.split(separator: ":").compactMap { Int($0) }
        guard parts.count == 2, (0..<24).contains(parts[0]), (0..<60).contains(parts[1]) else { return time }
        let date = Date(timeIntervalSince1970: TimeInterval(parts[0] * 3_600 + parts[1] * 60))
        return formatters.string(date, template: "jmm", locale: locale, timeZone: utc)
    }

    /// "Thu, Nov 19, 5:00 PM", or the day alone.
    public static func shortWithTime(_ day: String, _ time: String?, locale: Locale) -> String {
        [short(day, locale: locale), time.map { self.time($0, locale: locale) }].compactMap { $0 }.joined(separator: ", ")
    }

    /// "tomorrow", "in 4 days"
    public static func away(days: Int, locale: Locale) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.locale = locale
        formatter.dateTimeStyle = .named
        return formatter.localizedString(from: DateComponents(day: days))
    }

    /// "now", "2 hours ago", "yesterday", then the date once it is a week old.
    public static func ago(_ milliseconds: Double, now: Date, locale: Locale, timeZone: TimeZone = .current) -> String {
        let date = Date(timeIntervalSince1970: milliseconds / 1_000)
        let seconds = max(0, now.timeIntervalSince(date))
        let minutes = Int((seconds / 60).rounded())
        let hours = Int((Double(minutes) / 60).rounded())
        let days = Int((Double(hours) / 24).rounded())
        let part: DateComponents
        if seconds < 45 {
            part = DateComponents(second: 0)
        } else if minutes < 60 {
            part = DateComponents(minute: -max(1, minutes))
        } else if hours < 24 {
            part = DateComponents(hour: -hours)
        } else if days < 7 {
            part = DateComponents(day: -days)
        } else {
            return formatters.string(date, template: "MMMd", locale: locale, timeZone: timeZone)
        }
        let formatter = RelativeDateTimeFormatter()
        formatter.locale = locale
        formatter.dateTimeStyle = .named
        return formatter.localizedString(from: part)
    }
}
