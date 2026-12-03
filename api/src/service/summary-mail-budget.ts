import { createHmac } from 'crypto'

import { inject, injectable } from 'inversify'
import { LessThanOrEqual } from 'typeorm'

import { getDataSource } from '@/connector/data-source'
import { SummaryMailKind, SummaryMailSent } from '@/entity/summary-mail-sent'
import { IConfigParameters } from '@/model/config'

/** Confirmation links one mailbox may be sent in any 24 hours, by anyone. */
const CONFIRMS_TO_ADDRESS = 5
/** Test emails and confirmation links this server sends in any 24 hours. */
const SENDS_BY_SERVER = 40
const DAY_MS = 86_400_000

/** One holder at a time, whichever process: a count and what it allows. */
const LOCK = `hashtext('summary-mail-budget')`

/** A place in the budget, or which limit refuses one and for how long. */
export type SummaryMailPlace =
  | { id: string }
  | { refused: 'address-cap' | 'server-cap'; retryAfterSeconds: number }

/**
 * What limits the emails people ask for where accounts are free to make: an
 * account's own five a day stop one account, and not someone with twenty.
 * So one mailbox gets only so many confirmation links whoever asks, and the
 * server sends only so many of these emails in all, which keeps its mail
 * service's day for the summaries. Scheduled summaries are not counted.
 */
@injectable()
export class SummaryMailBudget {
  @inject('parameters') protected parameters: IConfigParameters

  /** Takes a place before the email is sent. */
  public async take(
    kind: SummaryMailKind,
    address: string,
    now: Date,
  ): Promise<SummaryMailPlace> {
    const addressHash = this.hash(address)
    const dayAgo = new Date(now.getTime() - DAY_MS)

    return getDataSource().transaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(${LOCK})`)

      const rows = tx.getRepository(SummaryMailSent)

      await rows.delete({ sentAt: LessThanOrEqual(dayAgo) })

      const recent = await rows.find({ order: { sentAt: 'ASC' } })
      const toAddress = recent.filter(
        (row) => row.kind === 'confirm' && row.addressHash === addressHash,
      )
      // The next may go once enough of the oldest are a day old.
      const refuse = (
        refused: 'address-cap' | 'server-cap',
        counted: SummaryMailSent[],
        limit: number,
      ): SummaryMailPlace => ({
        refused,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil(
            (counted[counted.length - limit].sentAt.getTime() -
              dayAgo.getTime()) /
              1000,
          ),
        ),
      })

      if (kind === 'confirm' && toAddress.length >= CONFIRMS_TO_ADDRESS) {
        return refuse('address-cap', toAddress, CONFIRMS_TO_ADDRESS)
      }
      if (recent.length >= SENDS_BY_SERVER) {
        return refuse('server-cap', recent, SENDS_BY_SERVER)
      }

      const { id } = await rows.save({ kind, addressHash, sentAt: now })

      return { id }
    })
  }

  /** Gives a place back: the mail server did not take the email. */
  public async giveBack(id: string): Promise<void> {
    await getDataSource().getRepository(SummaryMailSent).delete({ id })
  }

  /**
   * A mailbox as a keyed hash. Letters' case makes no other mailbox, and
   * neither does a `+tag`, which mail services deliver to the same one.
   */
  private hash(address: string): string {
    const mailbox = address
      .trim()
      .toLowerCase()
      .replace(/\+[^@]*(?=@)/, '')

    return createHmac('sha256', this.parameters.jwtSecret)
      .update(`summary-emails:v1:mailbox:${mailbox}`)
      .digest('hex')
  }
}
