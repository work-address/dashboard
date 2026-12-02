import { SummaryLanguage } from '@/model/summary-email'
import { MailLayout } from '@/service/mail-layout'
import { SummaryWording } from '@/service/summary-wording'

export interface ISummaryConfirmEmailInput {
  /** The language the dashboard was showing when the link was asked for. */
  language: SummaryLanguage
  /** The account that asked, as its holder knows it: its wallet address. */
  account: string
  /** The page whose button confirms the address. */
  url: string
}

/**
 * The email that lets a wallet account prove its profile email its own
 * (docs/summary-emails.md, "Confirming a wallet account's email"). It says
 * which account asked, so someone who did not can tell, and carries the one
 * link.
 */
export class SummaryConfirmEmail {
  public static of({ language, account, url }: ISummaryConfirmEmailInput): {
    subject: string
    preview: string
    text: string
    html: string
  } {
    const { confirm } = SummaryWording.of(language)
    const asked = SummaryWording.fill(confirm.asked, {
      // One line of text, whatever the account is called.
      account: account
        .split(/[\p{Cc}\s]+/u)
        .join(' ')
        .trim(),
    })
    const last = `${confirm.once} ${confirm.ignore}`

    return {
      subject: confirm.subject,
      preview: asked,
      text: [
        confirm.title,
        '',
        asked,
        '',
        confirm.button,
        url,
        '',
        last,
        '',
      ].join('\n'),
      html: MailLayout.document({
        language,
        subject: confirm.subject,
        preview: asked,
        rows: [
          MailLayout.sheet(
            '28px 28px 0 28px',
            MailLayout.heading(confirm.title),
          ),
          MailLayout.sheet('16px 28px 0 28px', MailLayout.text(asked)),
          MailLayout.sheet(
            '24px 28px 0 28px',
            MailLayout.button(confirm.button, url),
          ),
          MailLayout.sheet('20px 28px 28px 28px', MailLayout.note(last)),
        ],
      }),
    }
  }
}
