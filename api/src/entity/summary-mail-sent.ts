import { Column, Entity, Index } from 'typeorm'

import { AbstractBaseEntity } from '@/entity/abstract-base-entity'

/** The emails someone asks for with a button, unlike a scheduled summary. */
export type SummaryMailKind = 'test' | 'confirm'

/**
 * A test email or a confirmation link this server sent in the last 24 hours,
 * which is what `SummaryMailBudget` counts. A row is gone a day after. Never
 * the address it went to: a keyed hash of it, which tells two emails to one
 * mailbox and nothing more.
 */
@Entity('summary_mail_sent')
export class SummaryMailSent extends AbstractBaseEntity {
  @Column('varchar', { length: 16 }) kind: SummaryMailKind
  @Column('varchar', { length: 64 }) addressHash: string
  @Column('timestamptz') @Index() sentAt: Date
}
