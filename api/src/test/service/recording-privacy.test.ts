import { expect } from 'chai'
import { RecordingPrivacy } from '@/service/recording-privacy'

describe('RecordingPrivacy', () => {
  it('excludes recording payloads, settings and credentials from error telemetry', () => {
    for (const path of [
      '/api/time',
      '/api/time/id',
      '/api/statistics/apps/titles',
      '/api/agents',
      '/api/agent-tracking/events',
      '/api/agent-tracking/credentials',
      '/api/user/settings',
      '/api/report/public/a-links-secret',
      '/api/summary-emails/unsubscribe',
      '/api/summary-emails/unsubscribe/a-links-secret',
      '/api/summary-emails/confirmation',
      '/api/summary-emails/confirmation/confirm',
    ]) {
      for (const spelling of [
        path,
        path.toUpperCase(),
        `${path.toUpperCase()}/`,
      ]) {
        expect(RecordingPrivacy.sensitive(spelling), spelling).to.equal(true)
        expect(
          RecordingPrivacy.sensitive(
            `https://example.test${spelling}?ignored=1`,
          ),
          spelling,
        ).to.equal(true)
      }
    }
    expect(RecordingPrivacy.sensitive('/api/project')).to.equal(false)
    expect(RecordingPrivacy.sensitive(undefined)).to.equal(false)
    expect(
      RecordingPrivacy.ingest(
        'https://example.test/API/AGENT-TRACKING/EVENTS/?ignored=1',
      ),
    ).to.equal(true)
    expect(RecordingPrivacy.ingest('/api/agent-tracking/credentials')).to.equal(
      false,
    )
  })

  it('keeps the secret of a summary email’s link out of a logged URL', () => {
    const secret = 'Zm9vYmFyLWZvb2Jhci1mb29iYXItZm9vYmFyLWZvb2Jhcg'

    expect(
      RecordingPrivacy.loggedUrl(`/api/summary-emails/unsubscribe/${secret}`),
    ).to.equal('/api/summary-emails/unsubscribe/[REDACTED]')
    expect(
      RecordingPrivacy.loggedUrl(
        `https://example.test/API/Summary-Emails/Unsubscribe/${secret}?from=gmail`,
      ),
    ).to.equal(
      'https://example.test/API/Summary-Emails/Unsubscribe/[REDACTED]?from=gmail',
    )
    // The account's own routes carry no secret.
    for (const url of [
      '/api/summary-emails',
      '/api/summary-emails/test',
      '/api/summary-emails/unsubscribe',
    ]) {
      expect(RecordingPrivacy.loggedUrl(url)).to.equal(url)
    }
    // And they stay in error reports, where the links' routes do not.
    expect(RecordingPrivacy.sensitive('/api/summary-emails')).to.equal(false)
    expect(RecordingPrivacy.sensitive('/api/summary-emails/test')).to.equal(
      false,
    )
  })

  it('keeps the secret of a shared report link out of a logged URL', () => {
    const secret = 'Zm9vYmFyLWZvb2Jhci1mb29iYXItZm9vYmFyLWZvb2Jhcg'

    expect(RecordingPrivacy.loggedUrl(`/api/report/public/${secret}`)).to.equal(
      '/api/report/public/[REDACTED]',
    )
    expect(
      RecordingPrivacy.loggedUrl(`/API/Report/Public/${secret}?utm=mail#top`),
    ).to.equal('/API/Report/Public/[REDACTED]?utm=mail#top')
    expect(
      RecordingPrivacy.loggedUrl(
        `https://example.test/api/report/public/${secret}/`,
      ),
    ).to.equal('https://example.test/api/report/public/[REDACTED]/')
    // Nothing else is a secret: the sharer's own routes name ids, not links.
    for (const url of [
      '/api/report',
      '/api/report/public',
      '/api/report/4d7e6b0e-6a59-4c50-9a7c-3a3f0a6f6f10/invoice',
      '/api/project/search?public=1',
    ])
      expect(RecordingPrivacy.loggedUrl(url)).to.equal(url)
    // The sharer's routes carry no secret in their URL and stay in telemetry.
    expect(RecordingPrivacy.sensitive('/api/report')).to.equal(false)
    expect(
      RecordingPrivacy.sensitive(
        '/api/report/4d7e6b0e-6a59-4c50-9a7c-3a3f0a6f6f10/invoice',
      ),
    ).to.equal(false)
  })

  it('finds an email address wherever it stands in a text', () => {
    for (const [text, kept] of [
      ['ana@example.com', '[REDACTED]'],
      ['<ana@example.com>', '<[REDACTED]>'],
      ['{"email":"ana@example.com"}', '{"email":"[REDACTED]"}'],
      ['/api/user?q=ana%40example.com&p=2', '/api/user?q=[REDACTED]&p=2'],
      [
        'Key (address)=(ana@example.com) already exists',
        'Key (address)=([REDACTED]) already exists',
      ],
      ['a@example.com b@example.com', '[REDACTED] [REDACTED]'],
      ['анна@пример.рф', '[REDACTED]'],
      ['a@xn--e1afmkfd.xn--p1ai', '[REDACTED]'],
      // No address: a package in a stack, a mention, a decorator, nothing.
      [
        'node_modules/nodemailer@10.6.2/lib',
        'node_modules/nodemailer@10.6.2/lib',
      ],
      ['ask @ana.lima about it', 'ask @ana.lima about it'],
      ['', ''],
    ]) {
      expect(RecordingPrivacy.withoutAddresses(text), text).to.equal(kept)
    }
  })

  it('reads a long text in a moment, whatever is in it', () => {
    const started = Date.now()

    for (const text of [
      'a'.repeat(5e6) + '@',
      'a@'.repeat(2e6),
      'a@b.'.repeat(1e6),
    ]) {
      RecordingPrivacy.withoutAddresses(text)
    }
    expect(Date.now() - started).to.be.lessThan(3000)
  })
})
