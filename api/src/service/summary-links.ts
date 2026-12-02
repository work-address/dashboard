import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'

import { inject, injectable } from 'inversify'

import { IConfigParameters } from '@/model/config'
import { SUMMARY_KINDS, SummaryKind } from '@/model/summary-email'

/** One letter for each kind, in the middle of a link's secret. */
const KIND_LETTERS: Record<SummaryKind, string> = {
  daily: 'd',
  weekly: 'w',
  monthly: 'm',
}

/** 22 letters of account, one of kind, 43 of signature. */
const UNSUBSCRIBE = /^[\w-]{22}[dwm][\w-]{43}$/
/** 22 letters of account, 43 of a secret drawn for this one link. */
const CONFIRM = /^[\w-]{65}$/

/**
 * The links a summary email carries that work without a sign-in
 * (docs/summary-emails.md, "Unsubscribe").
 *
 * An unsubscribe link names one account and one kind and is signed with the
 * server's secret, so it can be neither guessed nor turned into a link for
 * another account or kind, and nothing is stored for it: it works for as
 * long as the account exists and the server keeps its secret. It can only
 * switch that one summary off.
 *
 * A confirmation link carries a secret drawn at random for that one link.
 * Only its hash is kept, with the account, so the stored row cannot be
 * turned back into a working link.
 *
 * A link's secret is the only thing that protects it. It is kept out of
 * logs (`RecordingPrivacy`), and the page's address carries it after the
 * `#`, which a browser never sends to a server.
 */
@injectable()
export class SummaryLinks {
  @inject('parameters') protected parameters: IConfigParameters

  /** The secret of the link that switches one kind off for one account. */
  public unsubscribeToken(userId: string, kind: SummaryKind): string {
    return [
      SummaryLinks.account(userId),
      KIND_LETTERS[kind],
      this.sign(`unsubscribe:${userId}:${kind}`),
    ].join('')
  }

  /** Whose summary a link switches off, and which; null for no link of ours. */
  public readUnsubscribe(
    token: string,
  ): { userId: string; kind: SummaryKind } | null {
    if (typeof token !== 'string' || !UNSUBSCRIBE.test(token)) return null
    // A server with no secret signs nothing, so no link can be its own.
    if (!this.parameters.jwtSecret) return null

    const userId = SummaryLinks.accountOf(token.slice(0, 22))
    const kind = SUMMARY_KINDS.find(
      (candidate) => KIND_LETTERS[candidate] === token[22],
    )

    if (!kind || !userId) return null

    const expected = Buffer.from(this.unsubscribeToken(userId, kind))
    const given = Buffer.from(token)

    return expected.length === given.length && timingSafeEqual(expected, given)
      ? { userId, kind }
      : null
  }

  /**
   * A new link that confirms an account's profile email: its secret, which
   * goes into the email and nowhere else, and the hash of it to keep. The
   * secret is drawn at random, so having one link says nothing of another.
   */
  public newConfirm(userId: string): { token: string; hash: string } {
    const secret = randomBytes(32).toString('base64url')

    return {
      token: SummaryLinks.account(userId) + secret,
      hash: SummaryLinks.hashOf(secret),
    }
  }

  /** Whose email a link confirms, and the hash its secret must match. */
  public readConfirm(token: string): { userId: string; hash: string } | null {
    if (typeof token !== 'string' || !CONFIRM.test(token)) return null

    const userId = SummaryLinks.accountOf(token.slice(0, 22))

    return userId
      ? { userId, hash: SummaryLinks.hashOf(token.slice(22)) }
      : null
  }

  /** Whether a link's hash is the one that was kept, told in constant time. */
  public static sameHash(one: string, other: string): boolean {
    const [a, b] = [Buffer.from(one), Buffer.from(other)]

    return a.length === b.length && timingSafeEqual(a, b)
  }

  /** The page whose button confirms the address. */
  public static confirmPage(publicUrl: string, token: string): string {
    return `${publicUrl}/confirm-email#${token}`
  }

  /** The page a reader lands on: the secret stays in the browser. */
  public static unsubscribePage(publicUrl: string, token: string): string {
    return `${publicUrl}/unsubscribe#${token}`
  }

  /** Where a mail app's own Unsubscribe button posts (RFC 8058). */
  public static unsubscribeOneClick(publicUrl: string, token: string): string {
    return `${publicUrl}/api/summary-emails/unsubscribe/${token}`
  }

  /** An account's id as the 22 letters a link starts with. */
  private static account(userId: string): string {
    return Buffer.from(userId.split('-').join(''), 'hex').toString('base64url')
  }

  /** The account id those 22 letters stand for; null where they are none. */
  private static accountOf(letters: string): string | null {
    const hex = Buffer.from(letters, 'base64url').toString('hex')

    return hex.length === 32
      ? [
          hex.slice(0, 8),
          hex.slice(8, 12),
          hex.slice(12, 16),
          hex.slice(16, 20),
          hex.slice(20),
        ].join('-')
      : null
  }

  private static hashOf(secret: string): string {
    return createHash('sha256').update(secret).digest('hex')
  }

  /** What only this server can write under a purpose and its subject. */
  private sign(what: string): string {
    return createHmac('sha256', this.parameters.jwtSecret)
      .update(`summary-emails:v1:${what}`)
      .digest('base64url')
  }
}
