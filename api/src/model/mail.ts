/** An email the server sends, before it knows who it is from. */
export interface IMailMessage {
  /** What it is, for the log, which never holds who it goes to. */
  kind: string
  to: string
  subject: string
  /** The plain-text copy. */
  text: string
  html: string
  /** Headers of its own, beside those every message has. */
  headers?: Record<string, string>
}

/** A message as a mail server takes it. */
export interface IMailEnvelope {
  from: string
  replyTo?: string
  to: string
  subject: string
  text: string
  html: string
  headers?: Record<string, string>
}

/**
 * What takes a message off the server's hands: a mail server over SMTP, or
 * in tests a transport that sends nothing.
 */
export interface IMailTransport {
  /** Rejects when the message was not accepted. */
  send(mail: IMailEnvelope): Promise<void>
}
