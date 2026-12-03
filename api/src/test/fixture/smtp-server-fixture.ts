import { AddressInfo, createServer, Server, Socket } from 'net'

/** What a fake mail server was told over one connection. */
export interface ISmtpSession {
  /** The login it was given, as `user:password`; empty when none was tried. */
  login: string
  from: string
  to: string[]
  /** The message as sent after DATA, headers and both copies. */
  data: string
}

/**
 * A mail server for tests: it listens on this machine, speaks enough SMTP for
 * one message and delivers nothing. `refuse` makes it turn down the login or
 * the recipient, as a real one does.
 */
export class SmtpServerFixture {
  public readonly sessions: ISmtpSession[] = []

  private server: Server
  private sockets = new Set<Socket>()

  constructor(private refuse: 'login' | 'recipient' | null = null) {}

  /** Starts listening; answers the port to put in the mail server's address. */
  public async start(): Promise<number> {
    this.server = createServer((socket) => this.talk(socket))
    await new Promise<void>((resolve) =>
      this.server.listen(0, '127.0.0.1', resolve),
    )

    return (this.server.address() as AddressInfo).port
  }

  public async stop(): Promise<void> {
    for (const socket of this.sockets) socket.destroy()
    await new Promise<void>((resolve) => this.server.close(() => resolve()))
  }

  private talk(socket: Socket): void {
    const session: ISmtpSession = { login: '', from: '', to: [], data: '' }
    let buffer = ''
    let inData = false

    this.sockets.add(socket)
    socket.on('close', () => this.sockets.delete(socket))
    socket.on('error', () => undefined)
    socket.setEncoding('utf8')
    socket.write('220 test.local ESMTP\r\n')

    socket.on('data', (chunk: string) => {
      buffer += chunk

      if (inData) {
        const end = buffer.indexOf('\r\n.\r\n')

        if (end === -1) return
        session.data = buffer.slice(0, end)
        buffer = buffer.slice(end + 5)
        inData = false
        this.sessions.push(session)
        socket.write('250 2.0.0 Kept, not delivered\r\n')
      }

      let lineEnd = buffer.indexOf('\r\n')

      while (!inData && lineEnd !== -1) {
        const line = buffer.slice(0, lineEnd)

        buffer = buffer.slice(lineEnd + 2)
        inData = this.answer(socket, session, line)
        lineEnd = buffer.indexOf('\r\n')
      }
    })
  }

  /** Answers one command; true once the message itself is to follow. */
  private answer(socket: Socket, session: ISmtpSession, line: string): boolean {
    const command = line.toUpperCase()

    if (command.startsWith('EHLO')) {
      socket.write('250-test.local\r\n250 AUTH PLAIN\r\n')
    } else if (command.startsWith('AUTH PLAIN')) {
      const [, user, password] = Buffer.from(line.slice(11), 'base64')
        .toString()
        .split('\0')

      session.login = `${user}:${password}`
      socket.write(
        this.refuse === 'login'
          ? '535 5.7.8 Authentication credentials invalid\r\n'
          : '235 2.7.0 Authenticated\r\n',
      )
    } else if (command.startsWith('MAIL FROM:')) {
      session.from = SmtpServerFixture.mailbox(line)
      socket.write('250 2.1.0 Ok\r\n')
    } else if (command.startsWith('RCPT TO:')) {
      const to = SmtpServerFixture.mailbox(line)

      if (this.refuse === 'recipient') {
        socket.write(`550 5.1.1 <${to}>: Recipient address rejected\r\n`)
      } else {
        session.to.push(to)
        socket.write('250 2.1.5 Ok\r\n')
      }
    } else if (command === 'DATA') {
      socket.write('354 End data with <CR><LF>.<CR><LF>\r\n')

      return true
    } else if (command === 'STARTTLS') {
      socket.write('502 5.5.1 Not offered here\r\n')
    } else if (command === 'QUIT') {
      socket.end('221 2.0.0 Bye\r\n')
    } else {
      socket.write('250 Ok\r\n')
    }

    return false
  }

  /** The address a `MAIL FROM:<...>` or `RCPT TO:<...>` line names. */
  private static mailbox(line: string): string {
    return /<([^>]*)>/.exec(line)?.[1] ?? ''
  }
}
