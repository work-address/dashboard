import { injectable } from 'inversify'
import nodemailer from 'nodemailer'

import { IMailEnvelope, IMailTransport } from '@/model/mail'

/** A message the outbox was handed, and what nodemailer made of it. */
export interface IOutboxMail extends IMailEnvelope {
  /** The whole message as a mail server would get it, headers and both copies. */
  raw: string
}

/**
 * Where mail goes in tests: nowhere. Each message is composed by nodemailer's
 * stream transport, as it would be for a mail server, and kept to be read.
 */
@injectable()
export class MailOutbox implements IMailTransport {
  public readonly sent: IOutboxMail[] = []

  private refusal: Error | null = null

  private readonly composer = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: 'unix',
  })

  public async send(mail: IMailEnvelope): Promise<void> {
    const refusal = this.refusal

    if (refusal) {
      this.refusal = null
      throw refusal
    }

    const { message } = await this.composer.sendMail(mail)

    this.sent.push({ ...mail, raw: message.toString() })
  }

  /** Refuses the next message with this error, as a mail server would. */
  public refuseNext(error: Error): void {
    this.refusal = error
  }

  public clear(): void {
    this.sent.length = 0
    this.refusal = null
  }
}
