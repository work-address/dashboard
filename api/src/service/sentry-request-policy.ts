import { RecordingPrivacy } from './recording-privacy'

/** What of an event can hold something a person typed. */
const TYPED = [
  'request',
  'message',
  'logentry',
  'exception',
  'breadcrumbs',
  'contexts',
  'extra',
  'spans',
  'tags',
] as const

/** Pure policy: safe to import before HTTP and framework instrumentation. */
export class SentryRequestPolicy {
  /**
   * An event as Sentry may be sent it: nothing at all of a recording route,
   * and no email address in any other, which a request's body, its URL or a
   * database's message can hold.
   */
  public static send<T extends { request?: { url?: string } }>(
    event: T,
  ): T | null {
    if (RecordingPrivacy.sensitive(event.request?.url)) return null

    const typed = event as Record<string, unknown>

    return {
      ...event,
      ...Object.fromEntries(
        TYPED.filter((part) => typed[part] !== undefined).map((part) => [
          part,
          RecordingPrivacy.withoutAddressesDeep(typed[part]),
        ]),
      ),
    }
  }

  public static omitAuthBody(url: string): boolean {
    try {
      const path = new URL(url, 'http://localhost').pathname
      return /^\/api\/auth(?:\/|$)/i.test(path)
    } catch {
      return false
    }
  }
}
