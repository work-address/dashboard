import { createHmac, timingSafeEqual } from 'crypto'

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
      Buffer.from(userId.split('-').join(''), 'hex').toString('base64url'),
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

    const hex = Buffer.from(token.slice(0, 22), 'base64url').toString('hex')
    const userId = [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join('-')
    const kind = SUMMARY_KINDS.find(
      (candidate) => KIND_LETTERS[candidate] === token[22],
    )

    if (!kind || hex.length !== 32) return null

    const expected = Buffer.from(this.unsubscribeToken(userId, kind))
    const given = Buffer.from(token)

    return expected.length === given.length && timingSafeEqual(expected, given)
      ? { userId, kind }
      : null
  }

  /** The page a reader lands on: the secret stays in the browser. */
  public static unsubscribePage(publicUrl: string, token: string): string {
    return `${publicUrl}/unsubscribe#${token}`
  }

  /** Where a mail app's own Unsubscribe button posts (RFC 8058). */
  public static unsubscribeOneClick(publicUrl: string, token: string): string {
    return `${publicUrl}/api/summary-emails/unsubscribe/${token}`
  }

  /** What only this server can write under a purpose and its subject. */
  private sign(what: string): string {
    return createHmac('sha256', this.parameters.jwtSecret)
      .update(`summary-emails:v1:${what}`)
      .digest('base64url')
  }
}
