import { suite, test, timeout } from '@testdeck/mocha'
import { expect } from 'chai'

import { IConfigParameters } from '@/model/config'
import { IMailEnvelope } from '@/model/mail'
import { SmtpTransport } from '@/service/smtp-transport'
import { SmtpServerFixture } from '@/test/fixture/smtp-server-fixture'

const MAIL: IMailEnvelope = {
  from: 'Work Address <summary@example.com>',
  replyTo: 'hi@example.com',
  to: 'ana@example.com',
  subject: 'Daily summary: Tuesday, December 1',
  text: 'People 14 hr 20 min',
  html: '<p>People 14 hr 20 min</p>',
}

/**
 * Mail leaving the server for real (docs/summary-emails.md, "Mail
 * transport"): over SMTP, to the mail server the settings name, with its
 * login. The mail server here is a fake one on this machine.
 */
@suite()
export class SmtpTransportTest {
  private server: SmtpServerFixture

  async after() {
    await this.server?.stop()
  }

  /** A transport set to the mail server at this address. */
  private transport(smtpUrl: string): SmtpTransport {
    const transport = new SmtpTransport()

    // The transport reads the mail settings and nothing else.
    Object.assign(transport, {
      parameters: {
        mail: { smtpUrl, from: MAIL.from, replyTo: '', publicUrl: '' },
      } as IConfigParameters,
    })

    return transport
  }

  private async failure(transport: SmtpTransport): Promise<unknown> {
    try {
      await transport.send(MAIL)
    } catch (error) {
      return error
    }

    return undefined
  }

  @test()
  async aMessageReachesTheMailServerTheSettingsName() {
    this.server = new SmtpServerFixture()
    const port = await this.server.start()

    await this.transport(`smtp://resend:re_secret@127.0.0.1:${port}`).send(MAIL)

    expect(this.server.sessions).to.have.length(1)
    const [session] = this.server.sessions
    expect(session.login).to.equal('resend:re_secret')
    expect(session.from).to.equal('summary@example.com')
    expect(session.to).to.deep.equal(['ana@example.com'])
    expect(session.data).to.include('From: Work Address <summary@example.com>')
    expect(session.data).to.include('Reply-To: hi@example.com')
    expect(session.data).to.include(
      'Subject: Daily summary: Tuesday, December 1',
    )
    expect(session.data).to.include('Content-Type: multipart/alternative')
    expect(session.data).to.include('People 14 hr 20 min')
    expect(session.data).to.include('<p>People 14 hr 20 min</p>')
  }

  @test()
  async aRefusedLoginOrRecipientFailsWithTheMailLibrarysCode() {
    this.server = new SmtpServerFixture('login')
    const port = await this.server.start()

    expect(
      await this.failure(
        this.transport(`smtp://resend:wrong@127.0.0.1:${port}`),
      ),
    ).to.include({ code: 'EAUTH', responseCode: 535 })
    expect(this.server.sessions).to.have.length(0)

    await this.server.stop()
    this.server = new SmtpServerFixture('recipient')
    const other = await this.server.start()

    expect(
      await this.failure(this.transport(`smtp://resend:ok@127.0.0.1:${other}`)),
    ).to.include({ code: 'EENVELOPE', responseCode: 550 })
    expect(this.server.sessions).to.have.length(0)
  }

  @test()
  @timeout(15000)
  async aMailServerThatIsNotThereFailsTheSendSoon() {
    this.server = new SmtpServerFixture()
    const port = await this.server.start()
    // Nothing listens there any more.
    await this.server.stop()
    const started = Date.now()

    expect(
      await this.failure(this.transport(`smtp://127.0.0.1:${port}`)),
    ).to.have.property('code')
    expect(Date.now() - started).to.be.below(12000)

    this.server = new SmtpServerFixture()
    await this.server.start()
  }

  @test()
  aLoginGoesOnlyOverAnEncryptedConnection() {
    for (const url of [
      'smtp://resend:re_secret@smtp.resend.com:587',
      'smtp://user@mail.example.com',
      'smtp://user:pass@127.0.0.1.example.com',
      'smtp://user:pass@10.0.0.5:25',
    ]) {
      expect(SmtpTransport.needsTls(url), url).to.equal(true)
    }
    for (const url of [
      'smtps://resend:re_secret@smtp.resend.com:465',
      // No login to read.
      'smtp://relay.internal:25',
      'smtp://user:pass@localhost:1025',
      'smtp://user:pass@127.0.0.1:1025',
      'smtp://user:pass@[::1]:1025',
    ]) {
      expect(SmtpTransport.needsTls(url), url).to.equal(false)
    }
  }

  /** As when someone on the way hides that the mail server offers it. */
  @test()
  @timeout(15000)
  async aMailServerThatOffersNoEncryptionIsNotGivenTheLogin() {
    this.server = new SmtpServerFixture()

    const port = await this.server.start()
    const { needsTls } = SmtpTransport

    // This machine, taken for one elsewhere.
    SmtpTransport.needsTls = () => true
    try {
      expect(
        await this.failure(
          this.transport(`smtp://resend:re_secret@127.0.0.1:${port}`),
        ),
      ).to.have.property('code', 'ETLS')
    } finally {
      SmtpTransport.needsTls = needsTls
    }
    expect(this.server.sessions).to.have.length(0)
  }
}
