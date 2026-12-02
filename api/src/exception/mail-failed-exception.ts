import { HttpError } from 'routing-controllers'

/**
 * The mail server did not take a message. 502: the fault is past this server,
 * in the mail server or the way to it. `reason` is the mail library's code for
 * what went wrong, such as `EAUTH` for a refused login, so whoever set the
 * server up can tell which setting to look at. Never the mail server's own
 * words, which can quote the address it refused.
 */
class MailFailedException extends HttpError {
  public static NAME = 'MailFailedException'

  constructor(public readonly reason: string) {
    super(502, 'The mail server did not accept the email')

    Object.setPrototypeOf(this, MailFailedException.prototype)
    this.name = MailFailedException.NAME
  }
}

export default MailFailedException
