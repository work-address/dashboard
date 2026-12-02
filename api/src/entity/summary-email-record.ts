import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm'

import { AbstractBaseEntity } from '@/entity/abstract-base-entity'
import { User } from '@/entity/user'
import { SummaryKind, SummaryOutcome } from '@/model/summary-email'

/**
 * What became of one summary email (docs/summary-emails.md, "The timed
 * job"): one row per owner, kind and period. It keeps a summary from going
 * twice and is what the tab's status lines read. Never the figures, and
 * never the address it went to.
 */
@Entity('summary_email_record')
@Index(['userId', 'kind', 'firstDay'], { unique: true })
export class SummaryEmailRecord extends AbstractBaseEntity {
  @Column('uuid') userId: string
  /** The owner. */
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User
  @Column('varchar', { length: 16 }) kind: SummaryKind
  /** The period's days on the owner's calendar, as `YYYY-MM-DD`. */
  @Column('varchar', { length: 10 }) firstDay: string
  /** Included: the same day as the first for a daily. */
  @Column('varchar', { length: 10 }) lastDay: string
  /** The time zone those days were told in. */
  @Column('text') timeZone: string
  @Column('varchar', { length: 16 }) outcome: SummaryOutcome
  /** When it was sent; null where nothing was. */
  @Column('timestamptz', { nullable: true }) sentAt: Date | null
}
