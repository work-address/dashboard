import { injectable } from 'inversify'
import { In, MoreThanOrEqual } from 'typeorm'

import { SummaryEmailRecord } from '@/entity/summary-email-record'
import {
  ISummaryPeriod,
  SummaryKind,
  SummaryOutcome,
} from '@/model/summary-email'
import { AbstractRepositoryTemplate } from '@/repository/abstract-repository-template'

/** What became of each summary email, as it is stored. */
@injectable()
export class SummaryEmailRecordRepository extends AbstractRepositoryTemplate<SummaryEmailRecord> {
  protected target = SummaryEmailRecord

  /**
   * Records what became of a summary. The first record of a period stays: a
   * second one, as from another process, changes nothing.
   */
  public async record(
    userId: string,
    kind: SummaryKind,
    period: ISummaryPeriod,
    outcome: SummaryOutcome,
    sentAt: Date | null = null,
  ): Promise<void> {
    await this.getRepo()
      .createQueryBuilder()
      .insert()
      .values({
        userId,
        kind,
        firstDay: period.firstDay,
        lastDay: period.lastDay,
        timeZone: period.timeZone,
        outcome,
        sentAt,
      })
      .orIgnore()
      .execute()
  }

  /**
   * The periods these owners already have a record for, from a day on, as
   * `owner/kind/first day`.
   */
  public async recorded(
    userIds: string[],
    kind: SummaryKind,
    fromDay: string,
  ): Promise<Set<string>> {
    if (!userIds.length) return new Set()

    const rows = await this.getRepo().find({
      where: { userId: In(userIds), kind, firstDay: MoreThanOrEqual(fromDay) },
      select: { userId: true, kind: true, firstDay: true },
    })

    return new Set(
      rows.map((row) =>
        SummaryEmailRecordRepository.key(row.userId, row.kind, row.firstDay),
      ),
    )
  }

  /** The latest period an owner has a record for, of one kind. */
  public latest(
    userId: string,
    kind: SummaryKind,
  ): Promise<SummaryEmailRecord | null> {
    return this.getRepo().findOne({
      where: { userId, kind },
      order: { firstDay: 'DESC' },
    })
  }

  /** The last summary of a kind that was sent to an owner. */
  public lastSent(
    userId: string,
    kind: SummaryKind,
  ): Promise<SummaryEmailRecord | null> {
    return this.getRepo().findOne({
      where: { userId, kind, outcome: 'sent' },
      order: { firstDay: 'DESC' },
    })
  }

  public static key(userId: string, kind: SummaryKind, firstDay: string) {
    return `${userId}/${kind}/${firstDay}`
  }
}
