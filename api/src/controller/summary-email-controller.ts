import express from 'express'
import {
  Authorized,
  Body,
  Get,
  HttpCode,
  JsonController,
  OnUndefined,
  Param,
  Post,
  Put,
  Req,
  Res,
} from 'routing-controllers'

import { App } from '@/app/app'
import { CurrentUser } from '@/decorator/current-user'
import { OpenAPIExtended } from '@/decorator/openapi/openapi-extended'
import { User } from '@/entity/user'
import SummaryTestLimitedException from '@/exception/summary-test-limited-exception'
import {
  SummaryEmailStateDto,
  SummaryLinkDto,
  SummarySettingsDto,
  SummaryTestDto,
  SummaryUnsubscribedDto,
} from '@/model/dto/summary-email'
import { EUserRole } from '@/model/user'
import { SharedReportLimit } from '@/service/shared-report-limit'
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
  private linkLimit = App.container.get<SharedReportLimit>('SummaryLinkLimit')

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

  /**
   * Open to anyone with the link, from the page a summary's "Stop" link
   * leads to. No session is read, so a stale or foreign one in the request
   * changes nothing and is never answered with 401. Only a browser that
   * runs the page gets here: a mail scanner that fetches the link's address
   * asks for the page and nothing more.
   */
  @Post('/unsubscribe')
  @HttpCode(200)
  @OpenAPIExtended({
    summary:
      "Switch off the one kind of summary a summary email's unsubscribe link names, for the account it names. No sign-in. 404 for anything that is not such a link",
    operation: { security: [] },
    body: { schema: SummaryLinkDto },
    response: { schema: SummaryUnsubscribedDto },
  })
  unsubscribe(
    @Body(strict) link: SummaryLinkDto,
    @Req() request: express.Request,
    @Res() response: express.Response,
  ): Promise<SummaryUnsubscribedDto> {
    this.takeLink(request, response)

    return this.summaries.unsubscribe(link.token)
  }

  /**
   * What a mail app's own Unsubscribe button posts to (RFC 8058): the
   * address in the email's `List-Unsubscribe` header. The body it sends,
   * `List-Unsubscribe=One-Click`, is not read. Only POST: a GET of this
   * address, as a scanner makes, finds nothing.
   */
  @Post('/unsubscribe/:token')
  @HttpCode(200)
  @OpenAPIExtended({
    summary:
      "The same, as a mail app's own Unsubscribe button asks for it: a POST to the address in the email's List-Unsubscribe header",
    operation: { security: [] },
    response: { schema: SummaryUnsubscribedDto },
  })
  unsubscribeOneClick(
    @Param('token') token: string,
    @Req() request: express.Request,
    @Res() response: express.Response,
  ): Promise<SummaryUnsubscribedDto> {
    this.takeLink(request, response)

    return this.summaries.unsubscribe(token)
  }

  /** One address may follow only so many links at once. */
  private takeLink(request: express.Request, response: express.Response) {
    try {
      this.linkLimit.take(request.ip)
    } catch (error) {
      response.setHeader('Retry-After', this.linkLimit.retryAfterSeconds())
      throw error
    }
  }
}
