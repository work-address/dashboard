import express from 'express'
import {
  Authorized,
  Body,
  Get,
  HttpCode,
  JsonController,
  OnUndefined,
  Post,
  Put,
  Res,
} from 'routing-controllers'

import { App } from '@/app/app'
import { CurrentUser } from '@/decorator/current-user'
import { OpenAPIExtended } from '@/decorator/openapi/openapi-extended'
import { User } from '@/entity/user'
import SummaryTestLimitedException from '@/exception/summary-test-limited-exception'
import {
  SummaryEmailStateDto,
  SummarySettingsDto,
  SummaryTestDto,
} from '@/model/dto/summary-email'
import { EUserRole } from '@/model/user'
import { SummaryEmailManager } from '@/service/summary-email-manager'

const strict = { validate: { whitelist: true, forbidNonWhitelisted: true } }
/**
 * Said outright for the route at the controller's own path: the spec marks
 * `@Authorized` routes by their path, and that one has none of its own.
 */
const bearer = { security: [{ bearerAuth: [] }] }

/** Summary emails: an owner's tracked time on their projects, by email. */
@JsonController('/summary-emails')
export class SummaryEmailController {
  private summaries = App.container.get<SummaryEmailManager>(
    'SummaryEmailManager',
  )

  @Authorized([EUserRole.ROLE_USER])
  @Get()
  @OpenAPIExtended({
    summary:
      "Where the caller's summary emails go, and what stands in the way of sending one",
    operation: bearer,
    response: { schema: SummaryEmailStateDto },
  })
  state(@CurrentUser() user: User): Promise<SummaryEmailStateDto> {
    return this.summaries.state(user)
  }

  @Authorized([EUserRole.ROLE_USER])
  @Put()
  @OpenAPIExtended({
    summary:
      "Save the caller's Email summaries tab: the kinds that are ticked, the time zone, and the language summaries are written in",
    operation: bearer,
    body: { schema: SummarySettingsDto },
    response: { schema: SummaryEmailStateDto },
  })
  save(
    @CurrentUser() user: User,
    @Body(strict) settings: SummarySettingsDto,
  ): Promise<SummaryEmailStateDto> {
    return this.summaries.save(user, settings)
  }

  @Authorized([EUserRole.ROLE_USER])
  @Post('/test')
  @HttpCode(204)
  @OnUndefined(204)
  @OpenAPIExtended({
    summary:
      "Send yesterday's daily summary to the caller at once, even when the day is empty",
    body: { schema: SummaryTestDto },
    response: {
      schema: {},
      options: { emptyBody: true, statusCode: 204 },
    },
  })
  async sendTest(
    @CurrentUser() user: User,
    @Body(strict) request: SummaryTestDto,
    @Res() response: express.Response,
  ): Promise<void> {
    try {
      await this.summaries.sendTest(user, request)
    } catch (error) {
      if (error instanceof SummaryTestLimitedException) {
        response.setHeader('Retry-After', error.retryAfterSeconds)
      }

      throw error
    }
  }
}
