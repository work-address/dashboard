import { expect } from 'chai'
import { suite, test } from '@testdeck/mocha'

import { AppConfig } from '@/app/app-config'

const MAIL = {
  APP_SMTP_URL: 'smtps://resend:re_secret@smtp.resend.com:465',
  APP_MAIL_FROM: 'Work Address <summary@address.work>',
  APP_MAIL_REPLY_TO: 'hi@address.work',
  APP_PUBLIC_URL: 'https://app.address.work',
}

@suite()
export class AppConfigTest {
  @test()
  parameters() {
    const params = AppConfig.readConfig()

    expect(params).to.be.an.instanceOf(Object)
    expect(params).to.contain.keys(['host', 'port'])
  }

  /** docs/summary-emails.md, "The server": mail is set by the environment. */
  @test()
  mailIsSetUpByItsFourVariables() {
    expect(AppConfig.readMail(MAIL)).to.deep.equal({
      settings: {
        smtpUrl: 'smtps://resend:re_secret@smtp.resend.com:465',
        from: 'Work Address <summary@address.work>',
        replyTo: 'hi@address.work',
        publicUrl: 'https://app.address.work',
      },
    })
  }

  @test()
  theReplyAddressIsOptionalAndTheRestIsNot() {
    expect(
      AppConfig.readMail({ ...MAIL, APP_MAIL_REPLY_TO: '' }).settings,
    ).to.include({ replyTo: '' })

    // With nothing set the server sends no email, and that is no mistake.
    expect(AppConfig.readMail({})).to.deep.equal({ settings: null })
    expect(
      AppConfig.readMail({
        APP_SMTP_URL: ' ',
        APP_MAIL_FROM: '',
        // The installer writes this one for every install, mail or not.
        APP_PUBLIC_URL: 'http://localhost:8000',
      }),
    ).to.deep.equal({ settings: null })

    for (const name of ['APP_SMTP_URL', 'APP_MAIL_FROM', 'APP_PUBLIC_URL']) {
      const read = AppConfig.readMail({ ...MAIL, [name]: '' })

      expect(read.settings, name).to.equal(null)
      expect(read.problem, name).to.include(name)
    }
  }

  @test()
  aValueThatCannotWorkTurnsMailOffAndIsNamedNotQuoted() {
    const wrong: Record<string, string> = {
      APP_SMTP_URL: 'https://resend:re_secret@smtp.resend.com',
      APP_MAIL_FROM: 'Work Address',
      APP_MAIL_REPLY_TO: 'hi at address.work',
      APP_PUBLIC_URL: 'app.address.work',
    }

    for (const [name, value] of Object.entries(wrong)) {
      const read = AppConfig.readMail({ ...MAIL, [name]: value })

      expect(read.settings, name).to.equal(null)
      expect(read.problem, name).to.include(name)
      // The mail server's address holds its password.
      expect(read.problem, name).to.not.include('re_secret')
    }

    expect(
      AppConfig.readMail({ ...MAIL, APP_SMTP_URL: 'smtp://:587' }).settings,
    ).to.equal(null)
  }

  @test()
  theSettingsAreReadAsWritten() {
    expect(
      AppConfig.readMail({
        APP_SMTP_URL: ' smtp://mail.example.com:587 ',
        APP_MAIL_FROM: ' summary@example.com ',
        APP_PUBLIC_URL: ' http://localhost:8000/// ',
      }).settings,
    ).to.deep.equal({
      smtpUrl: 'smtp://mail.example.com:587',
      from: 'summary@example.com',
      replyTo: '',
      // Links are built onto it, so it ends without a slash.
      publicUrl: 'http://localhost:8000',
    })
    expect(
      AppConfig.readMail({
        ...MAIL,
        APP_PUBLIC_URL: 'https://example.com/tracker/?x=1#top',
      }).settings,
    ).to.include({ publicUrl: 'https://example.com/tracker' })
  }

  @test()
  theTestServerHasMailSetUp() {
    expect(AppConfig.readConfig().mail).to.deep.equal({
      smtpUrl: 'smtp://localhost:2525',
      from: 'Work Address <summary@example.com>',
      replyTo: 'hi@example.com',
      publicUrl: 'https://app.example.com',
    })
  }
}
