import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator'
import { JSONSchema } from 'class-validator-jsonschema'

import {
  ISummaryEmailState,
  SUMMARY_EMAIL_BLOCKS,
  SUMMARY_LANGUAGES,
  SummaryEmailBlock,
  SummaryLanguage,
} from '@/model/summary-email'

/** What the Settings tab shows of summary emails for the caller. */
export class SummaryEmailStateDto implements ISummaryEmailState {
  /** Where the caller's summaries go; null where the account has no email. */
  @IsOptional()
  @IsString()
  @JSONSchema({ type: 'string', nullable: true })
  email: string | null

  /** Why no summary can be sent for now; null when one can. */
  @IsOptional()
  @IsIn(SUMMARY_EMAIL_BLOCKS)
  @JSONSchema({
    type: 'string',
    nullable: true,
    enum: [...SUMMARY_EMAIL_BLOCKS, null],
  })
  blockedBy: SummaryEmailBlock | null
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
