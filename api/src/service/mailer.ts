import { inject, injectable } from 'inversify'
import 'reflect-metadata'

import MailFailedException from '@/exception/mail-failed-exception'
import { IConfigParameters } from '@/model/config'
import { ILogger } from '@/model/logging'
import { IMailMessage, IMailTransport } from '@/model/mail'

/**
 * The email the server sends (docs/summary-emails.md, "The server"): from the
 * address its settings name, with a plain-text copy beside the HTML.
 */
@injectable()
export class Mailer {
  @inject('parameters')
  protected parameters: IConfigParameters
  @inject('MailTransport')
  protected transport: IMailTransport
  @inject('ILogger')
  protected logger: ILogger

  /**
   * Whether this server can send email at all. Where it cannot, nothing that
   * leads to an email is offered, and the dashboard says why.
   */
  public isSetUp(): boolean {
    return this.parameters.mail !== null
  }

  public async send(message: IMailMessage): Promise<void> {
    const settings = this.parameters.mail

    if (!settings) throw new Error('This server is not set up to send email')

    try {
      await this.transport.send({
        from: settings.from,
        ...(settings.replyTo ? { replyTo: settings.replyTo } : {}),
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.headers ? { headers: message.headers } : {}),
      })
    } catch (error) {
      const failure = Mailer.failureOf(error)

      this.logger.warn('Email not accepted by the mail server', {
        kind: message.kind,
        ...failure,
      })

      throw new MailFailedException(failure.code)
    }

    this.logger.info('Email sent', { kind: message.kind })
  }

  /**
   * What may be kept of a failed send: the mail library's code, the mail
   * server's status and the command it answered. Never the error's message or
   * the server's reply, which can quote the address they refused.
   */
  private static failureOf(error: unknown): {
    code: string
    responseCode?: number
    command?: string
  } {
    const { code, responseCode, command } = (error ?? {}) as {
      code?: unknown
      responseCode?: unknown
      command?: unknown
    }

    return {
      code:
        typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code)
          ? code
          : 'UNKNOWN',
      ...(typeof responseCode === 'number' ? { responseCode } : {}),
      ...(typeof command === 'string' && /^[A-Z ]{1,32}$/.test(command)
        ? { command }
        : {}),
    }
  }
}
