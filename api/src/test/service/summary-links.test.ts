import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'

import { IConfigParameters } from '@/model/config'
import { SummaryLinks } from '@/service/summary-links'

const OWNER = '0b9d7f0a-5a4e-4f0e-9a51-3f1c2f4a7b01'
const OTHER = '7c1e2d3f-8b6a-4c5d-9e0f-1a2b3c4d5e02'

/** The links of a server with this secret. */
const links = (jwtSecret = 'a-secret-of-this-server') => {
  const made = new SummaryLinks()

  ;(made as unknown as { parameters: Partial<IConfigParameters> }).parameters =
    { jwtSecret }

  return made
}

/**
 * The link at the end of a summary email (docs/summary-emails.md,
 * "Unsubscribe"): it names one account and one kind, works without a
 * sign-in for as long as the account exists, and cannot be made up.
 */
@suite()
export class SummaryLinksTest {
  @test()
  aLinkNamesOneAccountAndOneKind() {
    const token = links().unsubscribeToken(OWNER, 'weekly')

    expect(links().readUnsubscribe(token)).to.deep.equal({
      userId: OWNER,
      kind: 'weekly',
    })
    // The same link every time: a summary's link works for as long as the
    // account exists, and nothing has to be stored for it.
    expect(links().unsubscribeToken(OWNER, 'weekly')).to.equal(token)
    // It travels in an address and in a header as it is.
    expect(token).to.match(/^[\w-]{66}$/)
  }

  @test()
  eachAccountAndEachKindHasALinkOfItsOwn() {
    const tokens = [
      links().unsubscribeToken(OWNER, 'daily'),
      links().unsubscribeToken(OWNER, 'weekly'),
      links().unsubscribeToken(OWNER, 'monthly'),
      links().unsubscribeToken(OTHER, 'daily'),
    ]

    expect(new Set(tokens).size).to.equal(4)
  }

  @test()
  aLinkCannotBeMadeUpOrTurnedIntoAnother() {
    const daily = links().unsubscribeToken(OWNER, 'daily')
    const weekly = links().unsubscribeToken(OWNER, 'weekly')
    const other = links().unsubscribeToken(OTHER, 'daily')

    // One account's link with another's account in it, or another kind.
    expect(links().readUnsubscribe(other.slice(0, 22) + daily.slice(22))).to.be
      .null
    expect(links().readUnsubscribe(daily.slice(0, 22) + 'w' + daily.slice(23)))
      .to.be.null
    expect(links().readUnsubscribe(daily.slice(0, 23) + weekly.slice(23))).to.be
      .null
    // One letter changed.
    expect(
      links().readUnsubscribe(
        daily.slice(0, -1) + (daily.endsWith('A') ? 'B' : 'A'),
      ),
    ).to.be.null
    // A link signed by another server.
    expect(links('another-servers-secret').readUnsubscribe(daily)).to.be.null

    for (const junk of [
      '',
      'x',
      daily + 'A',
      daily.slice(1),
      '../'.repeat(22),
    ]) {
      expect(links().readUnsubscribe(junk), junk).to.be.null
    }
  }

  @test()
  theTwoAddressesOfALink() {
    const token = links().unsubscribeToken(OWNER, 'daily')

    // The page: the secret is after the `#`, which a browser keeps to itself.
    expect(
      SummaryLinks.unsubscribePage('https://app.example.com', token),
    ).to.equal(`https://app.example.com/unsubscribe#${token}`)
    // What a mail app's own Unsubscribe button posts to.
    expect(
      SummaryLinks.unsubscribeOneClick('https://app.example.com', token),
    ).to.equal(
      `https://app.example.com/api/summary-emails/unsubscribe/${token}`,
    )
  }
}
