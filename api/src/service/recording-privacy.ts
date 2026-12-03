/** The `@` of an email address, as typed or in a URL, and what follows it. */
const AFTER_LOCAL_PART = /(?:@|%40)[\p{L}\p{N}.-]{1,255}/giu
/** A domain ends in letters; a package's version, `node@22.1.0`, does not. */
const DOMAIN = /\.(?:\p{L}{2,}|xn--[\p{L}\p{N}-]+)\.?$/iu
/** Where the part before the `@` cannot reach back past. */
const BEFORE_ADDRESS = /[\s"'<>,;:()[\]{}=&?/\\@]/
/** Longer than a mail server takes, so a scan stays short on any text. */
const MAX_LOCAL_PART = 128

/** Recording requests never belong in telemetry payloads or exception attachments. */
export class RecordingPrivacy {
  public static ingest(value: string | undefined): boolean {
    if (!value) return false
    try {
      return /^\/api\/agent-tracking\/events\/?$/i.test(
        new URL(value, 'http://localhost').pathname,
      )
    } catch {
      return false
    }
  }
  public static sensitive(value: string | undefined): boolean {
    if (!value) return false
    try {
      return /^\/api\/(time(?:\/|$)|statistics(?:\/|$)|agents?(?:-|\/|$)|user\/settings(?:\/|$)|report\/public(?:\/|$)|summary-emails\/(?:unsubscribe|confirmation)(?:\/|$))/i.test(
        new URL(value, 'http://localhost').pathname,
      )
    } catch {
      return false
    }
  }
  /**
   * A request's URL as a log may hold it. A shared report's link is its only
   * secret and travels in the path, so that part is left out; so is the
   * secret of a summary email's link, where a mail app posts it in the path.
   */
  public static loggedUrl(value: string): string {
    return value.replace(
      /^((?:[a-z][a-z0-9+.-]*:\/\/[^/]*)?\/api\/(?:report\/public|summary-emails\/(?:unsubscribe|confirmation))\/)[^/?#]+/i,
      '$1[REDACTED]',
    )
  }

  /**
   * Text as a log or an error report may hold it: with the email addresses
   * in it left out, wherever they stand. A Google account's address is an
   * email and travels under many names, such as a project's lists of people,
   * so it is told by what it looks like and not by its key.
   */
  public static withoutAddresses(text: string): string {
    const kept: string[] = []
    let from = 0

    AFTER_LOCAL_PART.lastIndex = 0
    for (
      let found = AFTER_LOCAL_PART.exec(text);
      found;
      found = AFTER_LOCAL_PART.exec(text)
    ) {
      let start = found.index

      while (
        start > from &&
        found.index - start < MAX_LOCAL_PART &&
        !BEFORE_ADDRESS.test(text[start - 1])
      ) {
        start--
      }

      if (start < found.index && DOMAIN.test(found[0])) {
        kept.push(text.slice(from, start), '[REDACTED]')
        from = found.index + found[0].length
      }
    }

    return kept.length ? kept.join('') + text.slice(from) : text
  }

  /** The same for every string in a value, at any depth; a copy of it. */
  public static withoutAddressesDeep<T>(value: T, depth = 0): T {
    if (typeof value === 'string') {
      return RecordingPrivacy.withoutAddresses(value) as T
    }
    if (value === null || typeof value !== 'object' || depth > 12) return value
    if (Array.isArray(value)) {
      return value.map((item) =>
        RecordingPrivacy.withoutAddressesDeep(item, depth + 1),
      ) as T
    }
    // Only plain data: anything else is not what is sent.
    const prototype = Object.getPrototypeOf(value)

    if (prototype !== Object.prototype && prototype !== null) return value

    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        RecordingPrivacy.withoutAddressesDeep(item, depth + 1),
      ]),
    ) as T
  }
}
