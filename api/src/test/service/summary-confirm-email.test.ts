import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'

import { SUMMARY_LANGUAGES } from '@/model/summary-email'
import { SummaryConfirmEmail } from '@/service/summary-confirm-email'

const ASKED = {
  language: 'en' as const,
  account: '0xa296f461cbbef944dd6ba8bc8cba8bfdfb935fcb',
  url: 'https://app.address.work/confirm-email#a-links-secret',
}

/**
 * The email that proves a wallet account's profile email is its holder's
 * (docs/summary-emails.md, "The emails", "Confirmation email").
 */
@suite()
export class SummaryConfirmEmailTest {
  @test()
  itReadsAsTheRecordSays() {
    const email = SummaryConfirmEmail.of(ASKED)

    expect(email.subject).to.equal(
      'Confirm your email for Work Address summaries',
    )
    expect(email.text).to.equal(
      [
        'Confirm your email',
        '',
        // The body says which account asked.
        'The Work Address account 0xa296f461cbbef944dd6ba8bc8cba8bfdfb935fcb asked to get its email summaries at this address.',
        '',
        'Confirm this address',
        'https://app.address.work/confirm-email#a-links-secret',
        '',
        'The link works once, for 24 hours. If you did not ask for this, ignore this email and nothing will be sent.',
        '',
      ].join('\n'),
    )
  }

  @test()
  theHtmlCopySaysTheSameAndItsButtonIsTheLink() {
    const { html, text } = SummaryConfirmEmail.of(ASKED)
    const visible = html
      .slice(html.indexOf('<body'))
      .split(/<[^>]+>/)
      .join(' ')
      .split(/\s+/)
      .join(' ')

    for (const line of text.split('\n')) {
      // The link's address is in the HTML as where the button leads.
      if (line && !line.startsWith('https://')) {
        expect(visible).to.include(line)
      }
    }
    expect(html).to.include(
      '<a href="https://app.address.work/confirm-email#a-links-secret"',
    )
    // One link, and nothing a mail app would fetch: no picture, no script.
    expect(html.split('href=').length - 1).to.equal(1)
    expect(html).to.not.match(/<img|<script|<link/i)
  }

  @test()
  whatAnAccountIsCalledIsOnlyEverText() {
    const { html, text } = SummaryConfirmEmail.of({
      ...ASKED,
      account: '<b>0xabc</b>\n"evil"',
    })

    expect(html).to.not.include('<b>')
    expect(html).to.include('&lt;b&gt;0xabc&lt;/b&gt; &quot;evil&quot;')
    expect(text).to.include('account <b>0xabc</b> "evil" asked')
  }

  @test()
  itIsInTheLanguageTheDashboardWasShowing() {
    const said = SUMMARY_LANGUAGES.map((language) => {
      const email = SummaryConfirmEmail.of({ ...ASKED, language })
      const all = [email.subject, email.preview, email.text, email.html]

      expect(all.join('\n'), language).to.not.match(/{{|}}|undefined|null/)
      expect(email.html, language).to.include(`<html lang="${language}">`)
      expect(email.text, language).to.include(ASKED.account)
      expect(email.text, language).to.include(ASKED.url)

      return [email.subject, email.text.split('\n')[4]]
    })

    expect(said).to.deep.equal([
      ['Confirm your email for Work Address summaries', 'Confirm this address'],
      [
        'Confirma tu correo para los resúmenes de Work Address',
        'Confirmar esta dirección',
      ],
      [
        'Work Address のサマリー用メールアドレスの確認',
        'このアドレスを確認する',
      ],
      ['Подтвердите почту для сводок Work Address', 'Подтвердить этот адрес'],
      ['确认用于接收 Work Address 摘要的邮箱', '确认此地址'],
    ])
  }
}
