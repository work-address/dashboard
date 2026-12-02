import { User } from '@/entity/user'
import { AccountAddress } from '@/service/account-address'

/**
 * Where an account's summary emails go (docs/summary-emails.md, "Who gets
 * one"): to a proven address only. A Google account's is its sign-in
 * email, which Google verified. A wallet account's is its profile email,
 * once its holder has confirmed it through a link sent to it; changing the
 * profile email makes it unproven again, until the new one is confirmed.
 */
export class SummaryRecipient {
  /** The proven address, or null while the account has none. */
  public static proven(
    user: Pick<User, 'address' | 'email' | 'summaryEmails'>,
  ): string | null {
    if (AccountAddress.isEmail(user.address ?? '')) return user.address

    const confirmed = user.summaryEmails?.confirmedEmail

    return user.email &&
      confirmed &&
      SummaryRecipient.same(user.email, confirmed)
      ? user.email
      : null
  }

  /** Whether two addresses are one mailbox, as far as their spelling says. */
  public static same(one: string, other: string): boolean {
    return one.trim().toLowerCase() === other.trim().toLowerCase()
  }
}
