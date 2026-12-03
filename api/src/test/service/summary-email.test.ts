import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'
import fs from 'fs'
import path from 'path'

import {
  ISummaryFigures,
  ISummaryPeriod,
  SUMMARY_KINDS,
  SUMMARY_LANGUAGES,
  SummaryLanguage,
} from '@/model/summary-email'
import { SummaryEmail } from '@/service/summary-email'
import { SummaryWording } from '@/service/summary-wording'

const MIN = 60
const HOUR = 3600

/** The record's own sample (docs/summary-emails.md, "The emails"). */
const SAMPLE: ISummaryFigures = {
  peopleSeconds: 14 * HOUR + 20 * MIN,
  agentsSeconds: 3 * HOUR + 5 * MIN,
  projects: [
    {
      id: '0b9d7f0a-5a4e-4f0e-9a51-3f1c2f4a7b01',
      title: 'Website redesign',
      peopleSeconds: 9 * HOUR + 10 * MIN,
      agentsSeconds: 3 * HOUR + 5 * MIN,
      people: [
        {
          id: 'ana',
          name: 'Ana Lima',
          seconds: 5 * HOUR + 40 * MIN,
          agents: [
            { id: 'claude', name: 'Claude Code', seconds: 2 * HOUR + 15 * MIN },
          ],
        },
        {
          id: 'ben',
          name: 'Ben Ode',
          seconds: 3 * HOUR + 30 * MIN,
          agents: [{ id: 'codex', name: 'Codex', seconds: 50 * MIN }],
        },
      ],
    },
    {
      id: '7c1e2d3f-8b6a-4c5d-9e0f-1a2b3c4d5e02',
      title: 'Mobile app',
      peopleSeconds: 5 * HOUR + 10 * MIN,
      agentsSeconds: 0,
      people: [
        {
          id: 'ana',
          name: 'Ana Lima',
          seconds: 5 * HOUR + 10 * MIN,
          agents: [],
        },
      ],
    },
  ],
}

const TUESDAY: ISummaryPeriod = {
  firstDay: '2026-12-01',
  lastDay: '2026-12-01',
  timeZone: 'Europe/Lisbon',
}

const DAILY = {
  kind: 'daily' as const,
  figures: SAMPLE,
  period: TUESDAY,
  language: 'en' as const,
  // Eight in the morning in Lisbon, the day after.
  readAt: new Date('2026-12-02T08:00:00Z'),
  publicUrl: 'https://app.address.work',
  sentBecause: 'test' as const,
}

/**
 * What a summary email says (docs/summary-emails.md, "The emails" and "What
 * is in it"), in its plain-text copy and its HTML, in the dashboard's five
 * languages.
 */
@suite()
export class SummaryEmailTest {
  @test()
  theDailyReadsAsTheRecordsSample() {
    const email = SummaryEmail.of(DAILY)

    expect(email.subject).to.equal('Daily summary: Tuesday, December 1')
    expect(email.preview).to.equal(
      'People 14 hr 20 min, agents 3 hr 5 min, on 2 projects',
    )
    expect(email.text).to.equal(
      [
        'Daily summary',
        'Tuesday, December 1',
        '',
        'People  14 hr 20 min',
        'Agents  3 hr 5 min',
        '',
        'Website redesign  9 hr 10 min  agents 3 hr 5 min',
        '  Ana Lima  5 hr 40 min',
        '    Claude Code  2 hr 15 min',
        '  Ben Ode  3 hr 30 min',
        '    Codex  50 min',
        '',
        'Mobile app  5 hr 10 min',
        '  Ana Lima  5 hr 10 min',
        '',
        'Open the Dashboard',
        'https://app.address.work/?from=2026-12-01&to=2026-12-01&projects=0b9d7f0a-5a4e-4f0e-9a51-3f1c2f4a7b01%2C7c1e2d3f-8b6a-4c5d-9e0f-1a2b3c4d5e02',
        '',
        'Read at 8:00 AM on December 2, Europe/Lisbon time.',
        'The Dashboard has anything recorded since.',
        '',
        'This is a test email. You asked for it with “Send a test email” in your Work Address settings.',
        'Email settings',
        'https://app.address.work/settings?tab=emails',
        '',
      ].join('\n'),
    )
  }

  @test()
  theHtmlCopySaysWhatTheTextCopySays() {
    const { html, text, preview } = SummaryEmail.of(DAILY)
    const visible = SummaryEmailTest.visible(html)

    for (const line of text.split('\n')) {
      // A link's address is in the HTML as where its words lead.
      if (line.startsWith('https://')) continue

      for (const part of line.trim().split('  ')) {
        expect(visible, part).to.include(part)
      }
    }

    expect(html).to.include('<html lang="en">')
    // What a mail app shows beside the subject, kept out of the page itself.
    expect(html).to.match(
      new RegExp(`<div style="display:none;[^"]*">${preview}</div>`),
    )
    expect(html).to.include(
      '<a href="https://app.address.work/?from=2026-12-01&amp;to=2026-12-01&amp;projects=0b9d7f0a-5a4e-4f0e-9a51-3f1c2f4a7b01%2C7c1e2d3f-8b6a-4c5d-9e0f-1a2b3c4d5e02"',
    )
    expect(html).to.include(
      'href="https://app.address.work/settings?tab=emails"',
    )
    // Readable in a dark mail app.
    expect(html).to.include('<meta name="color-scheme" content="light dark">')
    expect(html).to.include('@media (prefers-color-scheme: dark)')
  }

  /** "No tracking": nothing in it is fetched, and every link is the dashboard's. */
  @test()
  nothingInItTellsWhoOpenedOrPressedWhat() {
    const { html, text } = SummaryEmail.of(DAILY)
    const addresses = (copy: string) => copy.match(/https?:\/\/[^\s"'<>)]+/g)

    expect(html).to.not.match(
      /<img|<script|<link|<iframe|<object|url\(|@import/i,
    )
    expect(html).to.not.match(/\ssrc=/i)

    for (const address of [...addresses(html)!, ...addresses(text)!]) {
      expect(address).to.match(/^https:\/\/app\.address\.work\//)
    }

    expect(addresses(html)).to.have.length(2)
    expect(addresses(text)).to.have.length(2)
  }

  @test()
  aNameIsOneLineOfTextAndNeverMarkup() {
    const { html, text } = SummaryEmail.of({
      ...DAILY,
      figures: {
        peopleSeconds: HOUR,
        agentsSeconds: HOUR,
        projects: [
          {
            id: SAMPLE.projects[0].id,
            title: '<b>Bold</b> & "Co"\n<script>alert(1)</script>',
            peopleSeconds: HOUR,
            agentsSeconds: HOUR,
            people: [
              {
                id: 'ana',
                name: 'Ana\r\n  Lima <ana@example.com>',
                seconds: HOUR,
                agents: [{ id: 'bot', name: "O'Bot\t9000", seconds: HOUR }],
              },
            ],
          },
        ],
      },
    })

    expect(text).to.include(
      [
        '<b>Bold</b> & "Co" <script>alert(1)</script>  1 hr  agents 1 hr',
        '  Ana Lima <ana@example.com>  1 hr',
        "    O'Bot 9000  1 hr",
      ].join('\n'),
    )
    expect(html).to.include(
      '&lt;b&gt;Bold&lt;/b&gt; &amp; &quot;Co&quot; &lt;script&gt;alert(1)&lt;/script&gt;',
    )
    expect(html).to.include('Ana Lima &lt;ana@example.com&gt;')
    expect(html).to.include('O&#39;Bot 9000')
    expect(html).to.not.match(/<script|<b>/)
  }

  @test()
  aNameIsNoLongerThanANameAndTurnsNoTextAround() {
    const long = 'a'.repeat(10_000_000)
    const rlo = String.fromCodePoint(0x202e)
    const isolate = String.fromCodePoint(0x2066)
    const [first] = SAMPLE.projects
    const [person] = first.people
    const { text, html } = SummaryEmail.of({
      ...DAILY,
      figures: {
        ...SAMPLE,
        projects: [
          {
            ...first,
            title: long,
            people: [
              {
                ...person,
                name: `Ana${rlo} Li${isolate}ma`,
                agents: [
                  { id: 'a', name: `${'🦊'.repeat(81)}`, seconds: HOUR },
                ],
              },
            ],
          },
          { ...first, title: 'b'.repeat(80), people: [] },
        ],
      },
    })

    expect(text).to.include(`\n${'a'.repeat(79)}…  `)
    expect(text).to.not.include('a'.repeat(80))
    // Eighty are kept whole, and a character is never cut in two.
    expect(text).to.include(`\n${'b'.repeat(80)}  `)
    expect(text).to.include(`    ${'🦊'.repeat(79)}…  `)
    expect(text).to.include('\n  Ana Lima  ')
    for (const copy of [text, html]) {
      expect(copy.length).to.be.lessThan(20_000)
      expect(copy).to.not.match(/\p{Bidi_Control}/u)
    }
  }

  @test()
  twoFiguresAtEveryLevelEvenWhereOnlyAgentsWorked() {
    const { text, html } = SummaryEmail.of({
      ...DAILY,
      figures: {
        peopleSeconds: 0,
        agentsSeconds: 9 * HOUR + 29,
        projects: [
          {
            id: SAMPLE.projects[0].id,
            title: 'Agents only',
            peopleSeconds: 0,
            agentsSeconds: 9 * HOUR + 29,
            people: [
              {
                id: 'ben',
                name: 'Ben Ode',
                // His agents worked and he tracked nothing.
                seconds: null,
                agents: [
                  { id: 'codex', name: 'Codex', seconds: 8 * HOUR + 29 },
                  // Off his list, so it has no name left.
                  { id: 'gone', name: '', seconds: HOUR },
                ],
              },
            ],
          },
        ],
      },
    })

    expect(text).to.include(
      [
        'People  0 min',
        'Agents  9 hr',
        '',
        'Agents only  0 min  agents 9 hr',
        '  Ben Ode',
        '    Codex  8 hr',
        '    Removed agent  1 hr',
        '',
      ].join('\n'),
    )
    expect(SummaryEmailTest.visible(html)).to.include(
      'Ben Ode Codex 8 hr Removed agent 1 hr',
    )
  }

  /** The test email is the one summary sent about a day with nothing on it. */
  @test()
  aDayWithNothingTrackedSaysSo() {
    const email = SummaryEmail.of({
      ...DAILY,
      figures: { peopleSeconds: 0, agentsSeconds: 0, projects: [] },
    })

    expect(email.subject).to.equal('Daily summary: Tuesday, December 1')
    expect(email.preview).to.equal('No time tracked on your projects')
    expect(email.text).to.equal(
      [
        'Daily summary',
        'Tuesday, December 1',
        '',
        'People  0 min',
        'Agents  0 min',
        '',
        'No time was tracked on your projects that day.',
        '',
        'Open the Dashboard',
        'https://app.address.work/?from=2026-12-01&to=2026-12-01',
        '',
        'Read at 8:00 AM on December 2, Europe/Lisbon time.',
        'The Dashboard has anything recorded since.',
        '',
        'This is a test email. You asked for it with “Send a test email” in your Work Address settings.',
        'Email settings',
        'https://app.address.work/settings?tab=emails',
        '',
      ].join('\n'),
    )
    expect(SummaryEmailTest.visible(email.html)).to.include(
      'No time was tracked on your projects that day.',
    )
  }

  @test()
  pastFortyProjectsTheLinkCarriesTheDatesOnly() {
    const projects = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        title: `Project ${index + 1}`,
        peopleSeconds: HOUR,
        agentsSeconds: 0,
        people: [],
      }))
    const link = (count: number) =>
      SummaryEmail.of({
        ...DAILY,
        figures: {
          peopleSeconds: count * HOUR,
          agentsSeconds: 0,
          projects: projects(count),
        },
      }).text.match(/https:\/\/app\.address\.work\/\?\S+/)![0]

    expect(link(40).split('%2C')).to.have.length(40)
    expect(link(40)).to.include(
      '&projects=00000000-0000-4000-8000-000000000000',
    )
    expect(link(41)).to.equal(
      'https://app.address.work/?from=2026-12-01&to=2026-12-01',
    )
  }

  @test()
  theTimeItWasReadIsToldOnTheOwnersClock() {
    const read = (timeZone: string) =>
      SummaryEmail.of({
        ...DAILY,
        period: { ...TUESDAY, timeZone },
        // 22:05 on 2 December in Tokyo, 03:05 that day in Honolulu.
        readAt: new Date('2026-12-02T13:05:00Z'),
      }).text.match(/^Read at .*$/m)![0]

    expect(read('Asia/Tokyo')).to.equal(
      'Read at 10:05 PM on December 2, Asia/Tokyo time.',
    )
    expect(read('Pacific/Honolulu')).to.equal(
      'Read at 3:05 AM on December 2, Pacific/Honolulu time.',
    )
    expect(read('Pacific/Kiritimati')).to.equal(
      'Read at 3:05 AM on December 3, Pacific/Kiritimati time.',
    )
  }

  @test()
  aWeeklyDiffersInItsHeadingAndItsDatesOnly() {
    const week = {
      firstDay: '2026-11-23',
      lastDay: '2026-11-29',
      timeZone: 'Europe/Lisbon',
    }
    const weekly = SummaryEmail.of({
      ...DAILY,
      kind: 'weekly',
      period: week,
      sentBecause: 'ticked',
    })
    const daily = SummaryEmail.of({ ...DAILY, sentBecause: 'ticked' })
    const lines = weekly.text.split('\n')

    expect(weekly.subject).to.equal('Weekly summary: November 23 to 29')
    expect(lines.slice(0, 2)).to.deep.equal([
      'Weekly summary',
      'November 23 to 29',
    ])
    // The button opens the Dashboard on the week.
    expect(weekly.text).to.include(
      'https://app.address.work/?from=2026-11-23&to=2026-11-29&projects=',
    )
    expect(weekly.text).to.include(
      'You get this because “Weekly summary” is ticked in your Work Address settings.',
    )
    // The figures, the notes and the rest read as a daily's do.
    expect(lines.slice(2, 15)).to.deep.equal(
      daily.text.split('\n').slice(2, 15),
    )
    expect(weekly.preview).to.equal(daily.preview)
    expect(SummaryEmailTest.visible(weekly.html)).to.include(
      'November 23 to 29',
    )

    // A week that runs over a month's end names both months.
    expect(
      SummaryEmail.of({
        ...DAILY,
        kind: 'weekly',
        period: { ...week, firstDay: '2026-11-30', lastDay: '2026-12-06' },
      }).subject,
    ).to.equal('Weekly summary: November 30 to December 6')
  }

  @test()
  aMonthlyNamesItsMonthAndItsYear() {
    const monthly = SummaryEmail.of({
      ...DAILY,
      kind: 'monthly',
      period: {
        firstDay: '2026-11-01',
        lastDay: '2026-11-30',
        timeZone: 'Europe/Lisbon',
      },
      sentBecause: 'ticked',
    })

    expect(monthly.subject).to.equal('Monthly summary: November 2026')
    expect(monthly.text.split('\n').slice(0, 2)).to.deep.equal([
      'Monthly summary',
      'November 2026',
    ])
    expect(monthly.text).to.include(
      'https://app.address.work/?from=2026-11-01&to=2026-11-30&projects=',
    )
    expect(monthly.text).to.include(
      'You get this because “Monthly summary” is ticked in your Work Address settings.',
    )
  }

  @test()
  aWeekAndAMonthAreWrittenAsEachLanguageWritesThem() {
    const told = (
      kind: 'weekly' | 'monthly',
      language: SummaryLanguage,
      firstDay: string,
      lastDay: string,
    ) => {
      const email = SummaryEmail.of({
        ...DAILY,
        kind,
        language,
        period: { firstDay, lastDay, timeZone: 'Europe/Lisbon' },
      })

      return [email.subject, email.text.split('\n')[1]]
    }
    const week = (language: SummaryLanguage) =>
      told('weekly', language, '2026-11-23', '2026-11-29')
    const overMonths = (language: SummaryLanguage) =>
      told('weekly', language, '2026-11-30', '2026-12-06')[1]
    const month = (language: SummaryLanguage) =>
      told('monthly', language, '2026-11-01', '2026-11-30')

    expect(week('es')).to.deep.equal([
      'Resumen semanal: 23 al 29 de noviembre',
      '23 al 29 de noviembre',
    ])
    expect(overMonths('es')).to.equal('30 de noviembre al 6 de diciembre')
    expect(month('es')).to.deep.equal([
      'Resumen mensual: noviembre de 2026',
      'Noviembre de 2026',
    ])

    expect(week('ja')).to.deep.equal([
      '週次サマリー：11月23日～29日',
      '11月23日～29日',
    ])
    expect(overMonths('ja')).to.equal('11月30日～12月6日')
    expect(month('ja')).to.deep.equal([
      '月次サマリー：2026年11月',
      '2026年11月',
    ])

    expect(week('ru')).to.deep.equal([
      'Еженедельная сводка: 23–29 ноября',
      '23–29 ноября',
    ])
    expect(overMonths('ru')).to.equal('30 ноября – 6 декабря')
    expect(month('ru')).to.deep.equal([
      'Ежемесячная сводка: ноябрь 2026 г.',
      'Ноябрь 2026 г.',
    ])

    expect(week('zh')).to.deep.equal([
      '每周摘要：11月23日至29日',
      '11月23日至29日',
    ])
    expect(overMonths('zh')).to.equal('11月30日至12月6日')
    expect(month('zh')).to.deep.equal(['每月摘要：2026年11月', '2026年11月'])
  }

  /** "Unsubscribe": every summary ends with a link that stops that kind. */
  @test()
  aTickedSummaryEndsWithALinkThatStopsItsKind() {
    const unsubscribeUrl = 'https://app.address.work/unsubscribe#a-links-secret'
    const daily = SummaryEmail.of({
      ...DAILY,
      sentBecause: 'ticked',
      unsubscribeUrl,
    })

    expect(daily.text.split('\n').slice(-6)).to.deep.equal([
      'You get this because “Daily summary” is ticked in your Work Address settings.',
      'Stop the daily summary',
      unsubscribeUrl,
      'Email settings',
      'https://app.address.work/settings?tab=emails',
      '',
    ])
    expect(daily.html).to.include(`<a class="wa-link" href="${unsubscribeUrl}"`)
    expect(SummaryEmailTest.visible(daily.html)).to.include(
      'Stop the daily summary',
    )

    // The link stops the kind the email is, and says so.
    const stop = (kind: 'weekly' | 'monthly') =>
      SummaryEmail.of({
        ...DAILY,
        kind,
        period: { ...TUESDAY, firstDay: '2026-11-01', lastDay: '2026-11-30' },
        sentBecause: 'ticked',
        unsubscribeUrl,
      }).text

    expect(stop('weekly')).to.include('\nStop the weekly summary\n')
    expect(stop('monthly')).to.include('\nStop the monthly summary\n')
  }

  @test()
  aTestEmailIsNoSubscriptionAndCarriesNoSuchLink() {
    const test = SummaryEmail.of(DAILY)

    expect(test.text).to.not.include('Stop the')
    expect(test.text).to.not.include('unsubscribe')
    expect(test.html).to.not.include('unsubscribe')
  }

  @test()
  everyLanguageSaysWhichSummaryTheLinkStops() {
    const stops = (language: SummaryLanguage) =>
      SUMMARY_KINDS.map((kind) => {
        const lines = SummaryEmail.of({
          ...DAILY,
          kind,
          language,
          sentBecause: 'ticked',
          unsubscribeUrl: 'https://app.address.work/unsubscribe#secret',
        }).text.split('\n')

        return lines[
          lines.indexOf('https://app.address.work/unsubscribe#secret') - 1
        ]
      })

    expect(stops('es')).to.deep.equal([
      'Dejar de recibir el resumen diario',
      'Dejar de recibir el resumen semanal',
      'Dejar de recibir el resumen mensual',
    ])
    expect(stops('ja')).to.deep.equal([
      '日次サマリーを停止する',
      '週次サマリーを停止する',
      '月次サマリーを停止する',
    ])
    expect(stops('ru')).to.deep.equal([
      'Отключить ежедневную сводку',
      'Отключить еженедельную сводку',
      'Отключить ежемесячную сводку',
    ])
    expect(stops('zh')).to.deep.equal([
      '停止发送每日摘要',
      '停止发送每周摘要',
      '停止发送每月摘要',
    ])
  }

  /** The dashboard's five languages; the email is in the one it was showing. */
  @test()
  theOtherFourLanguagesSayTheSame() {
    const head = (language: SummaryLanguage) => {
      const email = SummaryEmail.of({ ...DAILY, language })
      const lines = email.text.split('\n')

      return [
        email.subject,
        email.preview,
        ...lines.slice(0, 7),
        ...lines.slice(15, 16),
        ...lines.slice(18, 20),
        ...lines.slice(21, 23),
      ]
    }

    expect(head('es')).to.deep.equal([
      'Resumen diario: martes, 1 de diciembre',
      'Personas 14 h 20 min, agentes 3 h 5 min, en 2 proyectos',
      'Resumen diario',
      'Martes, 1 de diciembre',
      '',
      'Personas  14 h 20 min',
      'Agentes  3 h 5 min',
      '',
      'Website redesign  9 h 10 min  agentes 3 h 5 min',
      'Abrir el Panel',
      'Leído el 2 de diciembre, 8:00, hora de Europe/Lisbon.',
      'El Panel tiene todo lo registrado desde entonces.',
      'Este es un correo de prueba. Lo pediste con «Enviar un correo de prueba» en tus ajustes de Work Address.',
      'Ajustes de correo',
    ])
    expect(head('ja')).to.deep.equal([
      '日次サマリー：12月1日火曜日',
      'メンバー 14時間20分、エージェント 3時間5分、2件のプロジェクト',
      '日次サマリー',
      '12月1日火曜日',
      '',
      'メンバー  14時間20分',
      'エージェント  3時間5分',
      '',
      'Website redesign  9時間10分  エージェント 3時間5分',
      'ダッシュボードを開く',
      '12月2日 8:00（Europe/Lisbon 時間）時点の集計です。',
      'それ以降の記録はダッシュボードで確認できます。',
      'これはテストメールです。Work Address の設定で「テストメールを送信」を押したため送信されました。',
      'メール設定',
    ])
    expect(head('ru')).to.deep.equal([
      'Ежедневная сводка: вторник, 1 декабря',
      'Люди 14 ч 20 мин, агенты 3 ч 5 мин, в 2 проектах',
      'Ежедневная сводка',
      'Вторник, 1 декабря',
      '',
      'Люди  14 ч 20 мин',
      'Агенты  3 ч 5 мин',
      '',
      'Website redesign  9 ч 10 мин  агенты 3 ч 5 мин',
      'Открыть Панель',
      'Получено в 8:00 2 декабря по времени Europe/Lisbon.',
      'Всё, что записано позже, есть на Панели.',
      'Это тестовое письмо. Вы запросили его кнопкой «Отправить тестовое письмо» в настройках Work Address.',
      'Настройки писем',
    ])
    expect(head('zh')).to.deep.equal([
      '每日摘要：12月1日星期二',
      '人员 14 小时 20 分钟，智能体 3 小时 5 分钟，共 2 个项目',
      '每日摘要',
      '12月1日星期二',
      '',
      '人员  14 小时 20 分钟',
      '智能体  3 小时 5 分钟',
      '',
      'Website redesign  9 小时 10 分钟  智能体 3 小时 5 分钟',
      '打开工作台',
      '数据读取于 12月2日 8:00（Europe/Lisbon 时间）。',
      '之后记录的内容可在工作台查看。',
      '这是一封测试邮件。你在 Work Address 设置中点击了“发送测试邮件”。',
      '邮件设置',
    ])
  }

  @test()
  everyLanguageHasEveryWordAndTheHtmlIsInIt() {
    const nothing = { peopleSeconds: 0, agentsSeconds: 0, projects: [] }
    const unnamed = {
      ...SAMPLE,
      projects: [
        {
          ...SAMPLE.projects[0],
          people: [
            {
              ...SAMPLE.projects[0].people[0],
              agents: [{ id: 'gone', name: '', seconds: HOUR }],
            },
          ],
        },
      ],
    }

    const periods = [
      { kind: 'daily' as const, period: TUESDAY },
      {
        kind: 'weekly' as const,
        period: { ...TUESDAY, firstDay: '2026-11-30', lastDay: '2026-12-06' },
      },
      {
        kind: 'monthly' as const,
        period: { ...TUESDAY, firstDay: '2026-11-01', lastDay: '2026-11-30' },
      },
    ]

    for (const language of SUMMARY_LANGUAGES) {
      for (const figures of [SAMPLE, unnamed, nothing]) {
        for (const kindAndPeriod of periods) {
          const email = SummaryEmail.of({
            ...DAILY,
            ...kindAndPeriod,
            language,
            figures,
          })
          const all = [email.subject, email.preview, email.text, email.html]

          // No place left unfilled, and no word missing.
          expect(all.join('\n'), language).to.not.match(/{{|}}|undefined|null/)
          expect(email.html, language).to.include(`<html lang="${language}">`)
          expect(SummaryEmailTest.visible(email.html), language).to.include(
            email.text.split('\n')[0],
          )
        }
      }
    }

    const projects = (language: SummaryLanguage, count: number) =>
      SummaryEmail.of({
        ...DAILY,
        language,
        figures: {
          ...SAMPLE,
          projects: Array.from({ length: count }, () => SAMPLE.projects[1]),
        },
      }).preview

    expect(projects('en', 1)).to.match(/on 1 project$/)
    expect(projects('es', 1)).to.match(/en 1 proyecto$/)
    expect(projects('ru', 1)).to.match(/в 1 проекте$/)
    expect(projects('ru', 5)).to.match(/в 5 проектах$/)
    expect(projects('ru', 21)).to.match(/в 21 проекте$/)
  }

  /** "Words": the positioning rules of docs/reports-and-positioning.md. */
  @test()
  itSaysTimeOnYourProjectsAndNeverActivityOrMonitoring() {
    const tracked = SummaryEmail.of(DAILY)
    const nothing = SummaryEmail.of({
      ...DAILY,
      figures: { peopleSeconds: 0, agentsSeconds: 0, projects: [] },
    })

    for (const email of [tracked, nothing]) {
      expect(
        [email.subject, email.preview, email.text, email.html].join('\n'),
      ).to.not.match(/activit|monitor|performance|productiv|surveil/i)
    }

    expect(nothing.text).to.include('time was tracked on your projects')
  }

  @test()
  durationsReadAsTheDashboardWritesThem() {
    const told = (seconds: number) => SummaryWording.duration(seconds, 'en')

    expect(told(14 * HOUR + 20 * MIN)).to.equal('14 hr 20 min')
    expect(told(3 * HOUR + 5 * MIN)).to.equal('3 hr 5 min')
    expect(told(3 * HOUR)).to.equal('3 hr')
    expect(told(50 * MIN)).to.equal('50 min')
    expect(told(0)).to.equal('0 min')
    // To the minute, as the Team figures round: half a minute goes up.
    expect(told(29)).to.equal('0 min')
    expect(told(30)).to.equal('1 min')
    expect(told(59 * MIN + 30)).to.equal('1 hr')
    expect(told(100 * HOUR + 1 * MIN)).to.equal('100 hr 1 min')

    // Word for word the dashboard's own, so a figure reads the same in the
    // email and on the page its button opens.
    const locales = path.resolve(
      __dirname,
      '../../../../web/src/shared/i18n/locales',
    )

    for (const language of SUMMARY_LANGUAGES) {
      const dashboard = JSON.parse(
        fs.readFileSync(path.join(locales, `${language}.json`), 'utf8'),
      )
      const wording = SummaryWording.of(language)

      expect(wording.duration, language).to.deep.equal({
        hoursAndMinutes: dashboard['common.duration.hoursAndMinutes'],
        hoursOnly: dashboard['common.duration.hoursOnly'],
        minutesOnly: dashboard['common.duration.minutesOnly'],
      })
      expect(wording.removedAgent, language).to.equal(
        dashboard['agents.charts.unnamed'],
      )
      expect(wording.openDashboard, language).to.include(
        dashboard['header.nav.dashboard'],
      )
      // The test email names the button its reader pressed, as it is labelled.
      expect(wording.testNote, language).to.include(
        dashboard['summaryEmails.test.action'],
      )
      // The footer of a scheduled one names the checkbox that sends it, as
      // the tab labels it.
      for (const kind of SUMMARY_KINDS) {
        expect(wording.title[kind], `${language} ${kind}`).to.equal(
          dashboard[`summaryEmails.kinds.${kind}.label`],
        )
      }
      // The confirmation email's button and the page's own say the same.
      expect(wording.confirm.button, language).to.equal(
        dashboard['summaryEmails.confirm.page.button'],
      )
      // A week reads on the tab's status line as it does in the email.
      expect(wording.weekInMonth, language).to.equal(
        dashboard['summaryEmails.period.weekInMonth'],
      )
      expect(wording.weekOverMonths, language).to.equal(
        dashboard['summaryEmails.period.weekOverMonths'],
      )
    }
  }

  /** What a reader of the HTML sees: its text, without the head and the markup. */
  private static visible(html: string): string {
    return html
      .slice(html.indexOf('<body'))
      .split(/<[^>]+>/)
      .join(' ')
      .split('&amp;')
      .join('&')
      .split(/\s+/)
      .join(' ')
  }
}
