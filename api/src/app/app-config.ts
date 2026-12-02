import 'reflect-metadata'
import path from 'path'
import { config as loadEnv } from 'dotenv'

import { IConfigParameters, IMailSettings } from '@/model/config'

const apiRoot = path.resolve(__dirname, '../..')
const isTestEnv = process.env.NODE_ENV === 'test'

loadEnv({
  path: path.join(apiRoot, isTestEnv ? '.env.test' : '.env'),
  override: isTestEnv,
})

export class AppConfig {
  public static readonly ENV = {
    test: ['test'],
    local: ['development'],
    production: ['production'],
  }

  public static getEnv(): string {
    return process.env.NODE_ENV || 'development'
  }

  public static isTest(): boolean {
    return AppConfig.ENV.test.indexOf(AppConfig.getEnv()) > -1
  }

  public static isProduction(): boolean {
    return AppConfig.ENV.production.indexOf(AppConfig.getEnv()) > -1
  }

  public static readConfig(): IConfigParameters {
    const isolated = AppConfig.isTest() && process.env.WA_TEST_DB_PORT
    return {
      host: process.env.APP_HOST as string,
      port: parseInt(process.env.APP_PORT as string),
      sentry: process.env.APP_SENTRY as string,
      redis: process.env.APP_REDIS as string,
      jwtSecret: process.env.APP_JWT_SECRET as string,
      entitlementSecret: (process.env.APP_ENTITLEMENT_SECRET ?? '').trim(),
      loggly: (process.env.APP_LOGGLY ?? '').trim(),
      googleClientId: (process.env.APP_GOOGLE_CLIENT_ID ?? '').trim(),
      mail: AppConfig.readMail().settings,
      database: {
        type: 'postgres',
        host: isolated ? '127.0.0.1' : (process.env.APP_DB_HOST as string),
        port: parseInt(
          isolated
            ? process.env.WA_TEST_DB_PORT!
            : (process.env.APP_DB_PORT as string),
        ),
        username: isolated
          ? 'wa_test'
          : (process.env.APP_DB_USERNAME as string),
        password: isolated ? '' : (process.env.APP_DB_PASSWORD as string),
        database: isolated ? 'wa_test' : (process.env.APP_DB_NAME as string),
      },
    }
  }

  /**
   * The mail settings the environment holds (docs/summary-emails.md, "The
   * server"). None unless the mail server, the From address and the public
   * address are all set and usable. Once one of mail's own variables is set,
   * `problem` says which to look at; it names a variable and never quotes its
   * value, because the mail server's address holds a password.
   */
  public static readMail(
    env: Record<string, string | undefined> = process.env,
  ): { settings: IMailSettings | null; problem?: string } {
    const read = (name: string) => (env[name] ?? '').trim()
    const smtpUrl = read('APP_SMTP_URL')
    const from = read('APP_MAIL_FROM')
    const replyTo = read('APP_MAIL_REPLY_TO')
    const publicUrl = AppConfig.webAddress(read('APP_PUBLIC_URL'))

    // The public address alone asks for no mail: the installer always sets it.
    if (!smtpUrl && !from && !replyTo) return { settings: null }

    const wrong = [
      ...(AppConfig.isMailServer(smtpUrl) ? [] : ['APP_SMTP_URL']),
      ...(AppConfig.isMailbox(from) ? [] : ['APP_MAIL_FROM']),
      ...(!replyTo || AppConfig.isMailbox(replyTo)
        ? []
        : ['APP_MAIL_REPLY_TO']),
      ...(publicUrl ? [] : ['APP_PUBLIC_URL']),
    ]

    return wrong.length
      ? {
          settings: null,
          problem:
            `No email will be sent: ${wrong.join(', ')} ${wrong.length > 1 ? 'are' : 'is'} missing or cannot be used. ` +
            'Email needs APP_SMTP_URL (smtp:// or smtps://), APP_MAIL_FROM (an email address) and APP_PUBLIC_URL (http:// or https://).',
        }
      : { settings: { smtpUrl, from, replyTo, publicUrl } }
  }

  /** Whether this is a mail server's address, as `smtp://` or `smtps://`. */
  private static isMailServer(value: string): boolean {
    try {
      const { protocol, hostname } = new URL(value)

      return ['smtp:', 'smtps:'].includes(protocol) && hostname !== ''
    } catch {
      return false
    }
  }

  /** An email address, bare or as `Name <address>`. */
  private static isMailbox(value: string): boolean {
    const address = String.raw`[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+`

    return new RegExp(`^(?:${address}|[^<>@]*<${address}>)$`).test(value)
  }

  /** A web address with no trailing slash, query or fragment; empty if it is none. */
  private static webAddress(value: string): string {
    try {
      const { protocol, origin, pathname } = new URL(value)

      return ['http:', 'https:'].includes(protocol)
        ? `${origin}${pathname.replace(/\/+$/, '')}`
        : ''
    } catch {
      return ''
    }
  }
}
