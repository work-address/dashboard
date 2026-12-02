import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'
import { Writable } from 'stream'
import winston from 'winston'

import { AppConfig } from '@/app/app-config'
import { AppContainer } from '@/app/app-container'
import MailFailedException from '@/exception/mail-failed-exception'
import { IConfigParameters, IMailSettings } from '@/model/config'
import { ErrorFormatter } from '@/service/error-formatter'
import { Mailer } from '@/service/mailer'
import { SmtpTransport } from '@/service/smtp-transport'
import { WinstonClient } from '@/service/winston-client'
import { MailOutbox } from '@/test/fixture/mail-outbox'

const SETTINGS: IMailSettings = {
  smtpUrl: 'smtp://mail.example.com:587',
  from: 'Work Address <summary@example.com>',
  replyTo: 'hi@example.com',
  publicUrl: 'https://app.example.com',
}

const MESSAGE = {
  kind: 'summary-test',
  to: 'ana@example.com',
  subject: 'Daily summary: Tuesday, December 1',
  text: 'People 14 hr 20 min',
  html: '<p>People 14 hr 20 min</p>',
}

/**
 * Mail as it leaves the server (docs/summary-emails.md, "The server"): from
 * the address the settings name, in both copies, and only where mail is set
 * up. Tests hand it to nodemailer's stream transport, which composes the
 * message and sends nothing.
 */
@suite()
export class MailerTest {
  private container = AppContainer.build(
    AppConfig.readConfig(),
    AppConfig.getEnv(),
  )
  private mailer = this.container.get<Mailer>('Mailer')
  private outbox = this.container.get<MailOutbox>('MailTransport')
  private parameters = this.container.get<IConfigParameters>('parameters')
  private saved = this.parameters.mail

  before() {
    this.outbox.clear()
    this.parameters.mail = { ...SETTINGS }
  }

  after() {
    this.parameters.mail = this.saved
  }

  @test()
  async aMessageLeavesFromTheServersAddressInBothCopies() {
    await this.mailer.send(MESSAGE)

    expect(this.outbox.sent).to.have.length(1)
    const [mail] = this.outbox.sent
    expect(mail.to).to.equal('ana@example.com')
    expect(mail.raw).to.include('From: Work Address <summary@example.com>')
    expect(mail.raw).to.include('Reply-To: hi@example.com')
    expect(mail.raw).to.include('To: ana@example.com')
    expect(mail.raw).to.include('Subject: Daily summary: Tuesday, December 1')
    expect(mail.raw).to.include('Content-Type: multipart/alternative')
    expect(mail.raw).to.include('Content-Type: text/plain')
    expect(mail.raw).to.include('People 14 hr 20 min')
    expect(mail.raw).to.include('Content-Type: text/html')
    expect(mail.raw).to.include('<p>People 14 hr 20 min</p>')
  }

  @test()
  onlyTestsKeepMailFromLeaving() {
    expect(AppContainer.mailTransport('test')).to.equal(MailOutbox)
    expect(AppContainer.mailTransport('production')).to.equal(SmtpTransport)
    expect(AppContainer.mailTransport('development')).to.equal(SmtpTransport)
  }

  @test()
  async withNoReplyAddressRepliesGoToTheSender() {
    this.parameters.mail = { ...SETTINGS, replyTo: '' }

    await this.mailer.send(MESSAGE)

    expect(this.outbox.sent[0].raw).to.not.match(/^Reply-To:/im)
  }

  @test()
  async aServerWithNoMailSettingsSendsNothing() {
    this.parameters.mail = null

    expect(this.mailer.isSetUp()).to.equal(false)
    expect(await this.refusal()).to.be.instanceOf(Error)
    expect(this.outbox.sent).to.have.length(0)

    this.parameters.mail = { ...SETTINGS }
    expect(this.mailer.isSetUp()).to.equal(true)
  }

  @test()
  async aMessageTheMailServerRefusesIsReportedWithoutTheAddress() {
    this.outbox.refuseNext(
      Object.assign(new Error('Recipient address rejected: ana@example.com'), {
        code: 'EENVELOPE',
        responseCode: 550,
        command: 'RCPT TO',
      }),
    )

    const refusal = await this.refusal()

    expect(refusal).to.be.instanceOf(MailFailedException)
    expect(refusal).to.include({ httpCode: 502, reason: 'EENVELOPE' })
    expect((refusal as Error).message).to.not.include('ana@example.com')
    expect(ErrorFormatter.format(refusal)).to.include({ reason: 'EENVELOPE' })
    expect(this.outbox.sent).to.have.length(0)

    // Only that one: the next message goes out.
    await this.mailer.send(MESSAGE)
    expect(this.outbox.sent).to.have.length(1)
  }

  @test()
  async theLogSaysWhatWasSentAndNeverToWhom() {
    const lines: string[] = []
    const capture = new winston.transports.Stream({
      stream: new Writable({
        write(chunk, _encoding, done) {
          lines.push(String(chunk))
          done()
        },
      }),
      format: winston.format.json(),
    })
    const log = this.container.get<WinstonClient>('WinstonClient').client
    log.add(capture)

    try {
      await this.mailer.send(MESSAGE)
      this.outbox.refuseNext(
        Object.assign(
          new Error('Recipient address rejected: ana@example.com'),
          { code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO' },
        ),
      )
      await this.refusal()
    } finally {
      log.remove(capture)
    }

    const logged = lines.map((line) => JSON.parse(line))
    expect(logged).to.have.length(2)
    expect(logged[0]).to.include({
      level: 'info',
      message: 'Email sent',
      kind: 'summary-test',
    })
    expect(logged[1]).to.include({
      level: 'warn',
      message: 'Email not accepted by the mail server',
      kind: 'summary-test',
      code: 'EENVELOPE',
      responseCode: 550,
      command: 'RCPT TO',
    })
    expect(lines.join('')).to.not.include('ana@example.com')
    expect(lines.join('')).to.not.include('Daily summary')
  }

  private async refusal(): Promise<unknown> {
    try {
      await this.mailer.send(MESSAGE)
    } catch (error) {
      return error
    }

    return undefined
  }
}
