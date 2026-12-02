import { Type } from 'class-transformer'
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator'
import { JSONSchema } from 'class-validator-jsonschema'

import {
  ISummaryEmailState,
  ISummaryKindState,
  SUMMARY_EMAIL_BLOCKS,
  SUMMARY_KIND_BLOCKS,
  SUMMARY_KINDS,
  SUMMARY_LANGUAGES,
  SUMMARY_OUTCOMES,
  SummaryEmailBlock,
  SummaryKind,
  SummaryKindBlock,
  SummaryLanguage,
  SummaryOutcome,
} from '@/model/summary-email'

/** What became of the latest period a summary was due for. */
export class SummaryLatestDto {
  /** `YYYY-MM-DD`, on the owner's calendar. */
  @IsString() firstDay: string
  /** `YYYY-MM-DD`, included. */
  @IsString() lastDay: string
  @IsIn(SUMMARY_OUTCOMES) outcome: SummaryOutcome
}

/** One kind of summary: whether it is ticked, and what was last sent. */
export class SummaryKindStateDto implements ISummaryKindState {
  @IsIn(SUMMARY_KINDS) kind: SummaryKind
  @IsBoolean() ticked: boolean

  /** Why this kind alone cannot be ticked or sent; null when it can. */
  @IsOptional()
  @IsIn(SUMMARY_KIND_BLOCKS)
  @JSONSchema({
    type: 'string',
    nullable: true,
    enum: [...SUMMARY_KIND_BLOCKS, null],
  })
  blockedBy: SummaryKindBlock | null

  /** When the last one was sent, as an ISO instant; null when none was. */
  @IsOptional()
  @IsString()
  @JSONSchema({ type: 'string', nullable: true })
  lastSentAt: string | null

  @IsOptional()
  @ValidateNested()
  @Type(() => SummaryLatestDto)
  @JSONSchema({ nullable: true })
  latest: SummaryLatestDto | null
}

/** What the Email summaries tab saves. */
export class SummarySettingsDto {
  /** The kinds that are ticked; any other kind is unticked. */
  @IsArray()
  @ArrayUnique()
  @IsIn(SUMMARY_KINDS, { each: true })
  kinds: SummaryKind[]

  /** A time zone by its standard name, such as `Europe/Lisbon`. */
  @IsString() @MaxLength(64) timeZone: string

  /** The language the dashboard is showing: summaries are written in it. */
  @IsIn(SUMMARY_LANGUAGES) language: SummaryLanguage
}

/** What the Settings tab shows of summary emails for the caller. */
export class SummaryEmailStateDto implements ISummaryEmailState {
  /** Where the caller's summaries go; null where the account has no email. */
  @IsOptional()
  @IsString()
  @JSONSchema({ type: 'string', nullable: true })
  email: string | null

  /**
   * Whether that address is proven the caller's own: always for a Google
   * account, and for a wallet account once its profile email is confirmed.
   */
  @IsBoolean() emailConfirmed: boolean

  /** Why no summary can be sent for now; null when one can. */
  @IsOptional()
  @IsIn(SUMMARY_EMAIL_BLOCKS)
  @JSONSchema({
    type: 'string',
    nullable: true,
    enum: [...SUMMARY_EMAIL_BLOCKS, null],
  })
  blockedBy: SummaryEmailBlock | null

  /** The time zone summaries are told in; null until the tab is first saved. */
  @IsOptional()
  @IsString()
  @JSONSchema({ type: 'string', nullable: true })
  timeZone: string | null

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SummaryKindStateDto)
  kinds: SummaryKindStateDto[]
}

/** What "Send a test email" asks for. */
export class SummaryTestDto {
  /**
   * The time zone whose yesterday the test covers, by its standard name, such
   * as `Europe/Lisbon`: the browser's.
   */
  @IsString() @MaxLength(64) timeZone: string
  /** The language the dashboard is showing. */
  @IsIn(SUMMARY_LANGUAGES) language: SummaryLanguage
}

/** A link from a summary email, as its page sends it on. */
export class SummaryLinkDto {
  /** The link's secret: what follows the `#` in its address. */
  @IsString() @MaxLength(128) token: string
}

/** What a summary's unsubscribe link switched off. */
export class SummaryUnsubscribedDto {
  @IsIn(SUMMARY_KINDS) kind: SummaryKind
}

/** What "Send confirmation link" asks for. */
export class SummaryConfirmationDto {
  /** The language the dashboard is showing: the email is written in it. */
  @IsIn(SUMMARY_LANGUAGES) language: SummaryLanguage
}
