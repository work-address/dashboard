/** What the server needs before any email can leave it. */
export interface IMailSettings {
  /** The mail server and its login, as `smtp://` or `smtps://`. */
  smtpUrl: string
  /** Who mail is from, as `Name <address>` or a bare address. */
  from: string
  /** Where replies go; empty leaves them to the From address. */
  replyTo: string
  /** The dashboard's public address, with no trailing slash: links lead here. */
  publicUrl: string
}

export interface IConfigParameters {
  host: string
  port: number
  sentry: string
  redis: string
  jwtSecret: string
  /**
   * Shared secret for the entitlement push from the billing service. Empty
   * means this instance is self-hosted: no billing service exists to grant
   * premium, so every account is entitled. See Entitlement.
   */
  entitlementSecret: string
  /** Loggly credentials as `subdomain/customer-token`. Empty disables Loggly. */
  loggly: string
  /** Empty hides Google sign-in, as on a network that can't reach Google. */
  googleClientId: string
  /**
   * Null where the server is not set up to send email: it sends none, and
   * the dashboard says so. See Mailer.
   */
  mail: IMailSettings | null
  database: {
    type: string
    host: string
    port: number
    username: string
    password: string
    database: string
  }
}
