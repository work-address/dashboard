import { inject, injectable } from 'inversify'
import nodemailer from 'nodemailer'

import { IConfigParameters } from '@/model/config'
import { IMailEnvelope, IMailTransport } from '@/model/mail'

/**
 * A mail server that does not answer fails a send in seconds, not in the
 * minutes the library waits by default: someone may be watching a button.
 */
const CONNECT_TIMEOUT_MS = 10_000
const SILENCE_TIMEOUT_MS = 20_000

/**
 * Mail over SMTP, to the mail server the settings name
 * (docs/summary-emails.md, "Mail transport"). One connection a message: the
 * server sends a few emails at a time, not a stream of them.
 */
@injectable()
export class SmtpTransport implements IMailTransport {
  /**
   * Whether an `smtp://` connection must turn encrypted before anything is
   * said over it: always when it carries a login, which someone on the way
   * could otherwise read by hiding that the mail server offers encryption.
   * Not to this machine itself, where there is no way to be on. `smtps://`
   * is encrypted from the start.
   */
  public static needsTls(smtpUrl: string): boolean {
    const { protocol, hostname, username, password } = new URL(smtpUrl)

    return (
      protocol === 'smtp:' &&
      Boolean(username || password) &&
      !/^(?:localhost|127(?:\.\d+){3}|\[::1\])$/i.test(hostname)
    )
  }

  @inject('parameters')
  protected parameters: IConfigParameters

  public async send(mail: IMailEnvelope): Promise<void> {
    const settings = this.parameters.mail

    if (!settings) throw new Error('This server is not set up to send email')

    const transporter = nodemailer.createTransport({
      url: settings.smtpUrl,
      requireTLS: SmtpTransport.needsTls(settings.smtpUrl),
      connectionTimeout: CONNECT_TIMEOUT_MS,
      greetingTimeout: CONNECT_TIMEOUT_MS,
      socketTimeout: SILENCE_TIMEOUT_MS,
      // A message is the text it was given: nothing is read from a file or
      // fetched from an address on its behalf.
      disableFileAccess: true,
      disableUrlAccess: true,
    })

    try {
      await transporter.sendMail(mail)
    } finally {
      transporter.close()
    }
  }
}
