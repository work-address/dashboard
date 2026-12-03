import { expect } from 'chai'
import { suite, test } from '@testdeck/mocha'

import { PayloadLogger } from '@/middleware/payload-logger'

@suite()
export class PayloadLoggerTest {
  @test()
  redactsGoogleCredentialsWithoutChangingRequestBody() {
    const body = { credential: 'google-id-token', name: 'Example' }

    expect(PayloadLogger.redactCredentials(body)).to.deep.equal({
      credential: '[REDACTED]',
      name: 'Example',
    })
    expect(body.credential).to.equal('google-id-token')
  }

  @test()
  redactsNestedCredentialsAndTokenAliases() {
    expect(
      PayloadLogger.redactCredentials({
        items: [{ credential: 'secret', 'refresh-token': 'secret' }],
        accessToken: 'secret',
        signature: 'secret',
        count: 2,
        empty: null,
      }),
    ).to.deep.equal({
      items: [{ credential: '[REDACTED]', 'refresh-token': '[REDACTED]' }],
      accessToken: '[REDACTED]',
      signature: '[REDACTED]',
      count: 2,
      empty: null,
    })
  }

  /**
   * A profile's email is where a wallet account's summary emails go, and a
   * recipient's address stays out of logs (docs/summary-emails.md, "Mail").
   */
  @test()
  leavesAProfilesEmailOutOfALoggedBody() {
    const body = {
      name: 'Ana Lima',
      email: 'ana@example.com',
      city: 'Lisbon',
    }

    expect(PayloadLogger.redactCredentials(body)).to.deep.equal({
      name: 'Ana Lima',
      email: '[REDACTED]',
      city: 'Lisbon',
    })
    // The request itself is not touched.
    expect(body.email).to.equal('ana@example.com')
    // Nested, in a list, and however the key is capitalised.
    expect(
      PayloadLogger.redactCredentials({
        users: [{ Email: 'ben@example.com', id: 7 }],
        filter: { EMAIL: 'cy@example.com' },
      }),
    ).to.deep.equal({
      users: [{ Email: '[REDACTED]', id: 7 }],
      filter: { EMAIL: '[REDACTED]' },
    })
    // An email that is cleared is logged as cleared: there is no address.
    expect(PayloadLogger.redactCredentials({ email: null })).to.deep.equal({
      email: null,
    })
    expect(PayloadLogger.redactCredentials({ email: '' })).to.deep.equal({
      email: '',
    })
  }

  /** A Google account's address is its email, and travels under many keys. */
  @test()
  leavesAnEmailOutUnderAnyKeyAndKeepsAWallet() {
    const wallet = '0xA296F461cbbeF944dD6bA8bC8cbA8bFdFb935FcB'

    expect(
      PayloadLogger.redactCredentials({
        title: 'Website',
        workerAddresses: ['ana@example.com', wallet],
        viewerAddresses: ['ben@example.com'],
        filter: { addresses: ['cy@mail.example.co.uk'], address: wallet },
        text: 'Ask dee+work@example.com, or call.',
      }),
    ).to.deep.equal({
      title: 'Website',
      workerAddresses: ['[REDACTED]', wallet],
      viewerAddresses: ['[REDACTED]'],
      filter: { addresses: ['[REDACTED]'], address: wallet },
      text: 'Ask [REDACTED], or call.',
    })
  }
}
