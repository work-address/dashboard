import { ExpressMiddlewareInterface, Middleware } from 'routing-controllers'
import express from 'express'
import { RecordingPrivacy } from '@/service/recording-privacy'
import * as jwt from 'jsonwebtoken'

import { AppContainer } from '@/app/app-container'
import { Authenticator } from '@/service/auth/authenticator'
import { ILogger } from '@/model/logging'

@Middleware({ type: 'before' })
export class PayloadLogger implements ExpressMiddlewareInterface {
  /**
   * A request's body or query as a log may hold it: credentials are left
   * out, and so is an email address under any key. A profile's email is where a wallet
   * account's summary emails go, and a recipient's address stays out of
   * logs (docs/summary-emails.md in the home repo, "Mail"). An email that
   * is cleared holds no address and is logged as it is.
   */
  public static redactCredentials(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => PayloadLogger.redactCredentials(item))
    }
    if (typeof value === 'string') {
      return RecordingPrivacy.withoutAddresses(value)
    }
    if (value === null || typeof value !== 'object') {
      return value
    }

    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        /^(credential|password|signature|access[-_]?token|refresh[-_]?token|id[-_]?token|private[-_]?key)$/i.test(
          key,
        ) ||
        (/^email$/i.test(key) && typeof item === 'string' && item !== '')
          ? '[REDACTED]'
          : PayloadLogger.redactCredentials(item),
      ]),
    )
  }

  use(
    request: express.Request,
    response: express.Response,
    next: express.NextFunction,
  ) {
    response.on('finish', () => {
      this.logRequest(request, response)
    })

    next()
  }

  private logRequest(request: express.Request, response: express.Response) {
    try {
      const logger = AppContainer.getContainer().get<ILogger>('ILogger')
      const authenticator =
        AppContainer.getContainer().get<Authenticator>('Authenticator')

      let user = {}

      const authorization = request.header('Authorization')
      if (authorization) {
        try {
          const { id } = authenticator.decodeJwtToken(
            authorization,
          ) as jwt.JwtPayload
          user = { id }
        } catch {
          // Invalid/expired token — still log the request without user context
        }
      }

      const dataToLog = Object.fromEntries(
        Object.entries({
          method: request.method,
          url: RecordingPrivacy.withoutAddresses(
            RecordingPrivacy.loggedUrl(request.originalUrl),
          ),
          ip: request.ip,
          statusCode: response.statusCode,
          body: RecordingPrivacy.sensitive(request.originalUrl || request.path)
            ? undefined
            : PayloadLogger.redactCredentials(request.body),
          query: PayloadLogger.redactCredentials(request.query),
          user,
        }).filter(([_key, val]) => {
          return val !== null && typeof val === 'object'
            ? Object.keys(val).length > 0
            : Boolean(val) === true
        }),
      )

      logger.info('request data', dataToLog)
    } catch (error) {
      console.error('PayloadLogger failed', error)
    }
  }
}
