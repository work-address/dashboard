import {
  ISummaryEmailContent,
  ISummaryFigures,
  ISummaryPeriod,
  SummaryKind,
  SummaryLanguage,
} from '@/model/summary-email'
import { COLOR, FACE, MailLayout } from '@/service/mail-layout'
import { SummaryWording } from '@/service/summary-wording'

/** Past this many projects a link is too long for some mail apps. */
const MAX_LINKED_PROJECTS = 40

/** A figure keeps to one line, its digits in columns. */
const FIGURE = 'white-space:nowrap;font-variant-numeric:tabular-nums;'

/**
 * An address has no place to break, and must not push its figure off a
 * phone's screen.
 */
const WRAP = 'word-break:break-word;overflow-wrap:anywhere;'

/** How each kind of row is set: the name on the left, its figure on the right. */
const ROW = {
  total: {
    tone: 'wa-ink',
    nameStyle: `padding:2px 0;font-size:16px;line-height:24px;color:${COLOR.ink};`,
    figureStyle: `padding:2px 0 2px 16px;font-size:16px;line-height:24px;font-weight:600;color:${COLOR.ink};`,
  },
  project: {
    tone: 'wa-ink',
    nameStyle: `padding:16px 0 2px 0;font-size:16px;line-height:24px;font-weight:600;color:${COLOR.ink};`,
    figureStyle: `padding:16px 0 2px 16px;font-size:16px;line-height:24px;font-weight:600;color:${COLOR.ink};`,
  },
  projectAgents: {
    tone: 'wa-muted',
    nameStyle: 'padding:0;',
    figureStyle: `padding:0 0 4px 16px;font-size:14px;line-height:20px;color:${COLOR.muted};`,
  },
  person: {
    tone: 'wa-text',
    nameStyle: `padding:4px 0 1px 16px;font-size:16px;line-height:24px;color:${COLOR.text};`,
    figureStyle: `padding:4px 0 1px 16px;font-size:16px;line-height:24px;color:${COLOR.text};`,
  },
  agent: {
    tone: 'wa-muted',
    nameStyle: `padding:1px 0 1px 32px;font-size:14px;line-height:20px;color:${COLOR.muted};`,
    figureStyle: `padding:1px 0 1px 16px;font-size:14px;line-height:20px;color:${COLOR.muted};`,
  },
}

export interface ISummaryEmailInput {
  /** Which summary it is: the heading and how its dates are written. */
  kind: SummaryKind
  figures: ISummaryFigures
  period: ISummaryPeriod
  language: SummaryLanguage
  /** When the figures were read. */
  readAt: Date
  /** The dashboard's public address, with no trailing slash. */
  publicUrl: string
  /**
   * Why it is sent, which its last lines say: its kind is ticked on the
   * owner's Settings, or the owner asked for a test.
   */
  sentBecause: 'ticked' | 'test'
  /**
   * The page that switches this kind off without a sign-in. Every summary
   * that is sent because it is ticked has one; a test is no subscription
   * and has none.
   */
  unsubscribeUrl?: string
}

/** A line of the breakdown under a project: a person, or one of their agents. */
interface IBreakdownLine {
  name: string
  /** Absent for someone whose agents have time and who tracked none. */
  time: string | null
  agent: boolean
}

/** A summary email's content, in words, before either copy is laid out. */
interface ISummaryView {
  language: SummaryLanguage
  subject: string
  preview: string
  title: string
  period: string
  totals: { label: string; time: string }[]
  projects: {
    title: string
    time: string
    agents: string | null
    lines: IBreakdownLine[]
  }[]
  nothing: string | null
  dashboard: { label: string; url: string }
  notes: string[]
  footer: string
  /** The links under the footer, in order: stop this kind, then Settings. */
  links: { label: string; url: string }[]
}

/**
 * What a summary email says (docs/summary-emails.md, "The emails"): tracked
 * time only, people's and agents' as two figures at every level, in simple
 * HTML with a plain-text copy. No pictures, and no link that leads anywhere
 * but the dashboard, so nothing in it can tell who opened or pressed what.
 */
export class SummaryEmail {
  /**
   * A summary of one kind. The three differ only in the heading and in how
   * the dates are written.
   */
  public static of(input: ISummaryEmailInput): ISummaryEmailContent {
    const view = SummaryEmail.view(input)

    return {
      subject: view.subject,
      preview: view.preview,
      text: SummaryEmail.text(view),
      html: SummaryEmail.html(view),
    }
  }

  private static view(input: ISummaryEmailInput): ISummaryView {
    const { kind, figures, period, language, readAt, publicUrl, sentBecause } =
      input
    const { unsubscribeUrl } = input
    const wording = SummaryWording.of(language)
    const time = (seconds: number) => SummaryWording.duration(seconds, language)
    const title = wording.title[kind]
    const day = SummaryWording.period(kind, period, language)
    const tracked = figures.projects.length > 0

    return {
      language,
      subject: SummaryWording.fill(wording.subject, { title, period: day }),
      preview: tracked
        ? SummaryWording.fill(wording.preview, {
            people: time(figures.peopleSeconds),
            agents: time(figures.agentsSeconds),
            projects: SummaryWording.onProjects(
              figures.projects.length,
              language,
            ),
          })
        : wording.previewNothing,
      title,
      // On a line of its own a date starts with a capital, which Spanish
      // and Russian do not give a weekday or a month inside a sentence.
      period: day.charAt(0).toLocaleUpperCase(wording.locale) + day.slice(1),
      totals: [
        { label: wording.people, time: time(figures.peopleSeconds) },
        { label: wording.agents, time: time(figures.agentsSeconds) },
      ],
      projects: figures.projects.map((project) => ({
        title: SummaryEmail.clean(project.title),
        time: time(project.peopleSeconds),
        agents:
          project.agentsSeconds > 0
            ? SummaryWording.fill(wording.projectAgents, {
                time: time(project.agentsSeconds),
              })
            : null,
        lines: project.people.flatMap((person): IBreakdownLine[] => [
          {
            name: SummaryEmail.clean(person.name),
            time: person.seconds === null ? null : time(person.seconds),
            agent: false,
          },
          ...person.agents.map((agent) => ({
            name: SummaryEmail.clean(agent.name) || wording.removedAgent,
            time: time(agent.seconds),
            agent: true,
          })),
        ]),
      })),
      nothing: tracked ? null : wording.nothingTracked,
      dashboard: {
        label: wording.openDashboard,
        url: SummaryEmail.dashboardUrl(publicUrl, period, figures),
      },
      notes: [
        SummaryWording.fill(wording.readAt, {
          time: SummaryWording.time(readAt, period.timeZone, language),
          date: SummaryWording.date(readAt, period.timeZone, language),
          timeZone: SummaryEmail.clean(period.timeZone),
        }),
        wording.since,
      ],
      footer:
        sentBecause === 'test'
          ? wording.testNote
          : SummaryWording.fill(wording.tickedNote, { title }),
      links: [
        ...(unsubscribeUrl
          ? [{ label: wording.stop[kind], url: unsubscribeUrl }]
          : []),
        {
          label: wording.emailSettings,
          url: `${publicUrl}/settings?tab=emails`,
        },
      ],
    }
  }

  /**
   * The Dashboard on the summary's dates and on the owned projects that had
   * time, so the page's totals equal the email's even for someone who also
   * contributes to other people's projects. Past forty projects, the dates
   * only.
   */
  private static dashboardUrl(
    publicUrl: string,
    period: ISummaryPeriod,
    figures: ISummaryFigures,
  ): string {
    const search = new URLSearchParams({
      from: period.firstDay,
      to: period.lastDay,
    })
    const projectIds = figures.projects.map((project) => project.id)

    if (projectIds.length > 0 && projectIds.length <= MAX_LINKED_PROJECTS) {
      search.set('projects', projectIds.join(','))
    }

    return `${publicUrl}/?${search.toString()}`
  }

  private static text(view: ISummaryView): string {
    return [
      view.title,
      view.period,
      '',
      ...view.totals.map(({ label, time }) => `${label}  ${time}`),
      '',
      ...view.projects.flatMap((project) => [
        [project.title, project.time, project.agents]
          .filter((part) => part !== null)
          .join('  '),
        ...project.lines.map(({ name, time, agent }) =>
          [
            agent ? '    ' : '  ',
            name,
            ...(time === null ? [] : ['  ', time]),
          ].join(''),
        ),
        '',
      ]),
      ...(view.nothing ? [view.nothing, ''] : []),
      view.dashboard.label,
      view.dashboard.url,
      '',
      ...view.notes,
      '',
      view.footer,
      ...view.links.flatMap(({ label, url }) => [label, url]),
      '',
    ].join('\n')
  }

  private static html(view: ISummaryView): string {
    const esc = MailLayout.escape
    const sheet = MailLayout.sheet
    const table = (rows: string[], ruled = false) =>
      [
        ruled
          ? `<table role="presentation" class="wa-line" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${COLOR.line};">`
          : '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">',
        ...rows,
        '</table>',
      ].join('\n')

    const projects = view.projects.map((project) =>
      sheet(
        '20px 28px 0 28px',
        table(
          [
            SummaryEmail.row('project', project.title, project.time),
            ...(project.agents === null
              ? []
              : [SummaryEmail.row('projectAgents', '', project.agents)]),
            ...project.lines.map(({ name, time, agent }) =>
              SummaryEmail.row(agent ? 'agent' : 'person', name, time ?? ''),
            ),
          ],
          true,
        ),
      ),
    )
    const nothing = view.nothing
      ? [
          `<tr><td class="wa-text" style="${FACE}padding:20px 28px 0 28px;font-size:16px;line-height:24px;color:${COLOR.text};">${esc(view.nothing)}</td></tr>`,
        ]
      : []

    return MailLayout.document({
      language: view.language,
      subject: view.subject,
      preview: view.preview,
      rows: [
        sheet(
          '28px 28px 0 28px',
          [
            MailLayout.heading(view.title),
            `<p class="wa-muted" style="${FACE}margin:4px 0 0 0;font-size:16px;line-height:24px;color:${COLOR.muted};">${esc(view.period)}</p>`,
          ].join('\n'),
        ),
        sheet(
          '20px 28px 0 28px',
          table(
            view.totals.map(({ label, time }) =>
              SummaryEmail.row('total', label, time),
            ),
          ),
        ),
        ...projects,
        ...nothing,
        sheet(
          '28px 28px 0 28px',
          MailLayout.button(view.dashboard.label, view.dashboard.url),
        ),
        sheet('20px 28px 0 28px', view.notes.map(MailLayout.note).join('\n')),
        sheet(
          '20px 28px 28px 28px',
          table(
            [
              [
                `<tr><td class="wa-muted" style="${FACE}padding:16px 0 0 0;font-size:12px;line-height:18px;color:${COLOR.muted};">`,
                `${esc(view.footer)}<br>`,
                view.links
                  .map(({ label, url }) => MailLayout.link(label, url))
                  .join(' &nbsp;&middot;&nbsp; '),
                '</td></tr>',
              ].join('\n'),
            ],
            true,
          ),
        ),
      ],
    })
  }

  /** A name and its figure, side by side, set as its place in the summary asks. */
  private static row(
    kind: keyof typeof ROW,
    name: string,
    time: string,
  ): string {
    const { tone, nameStyle, figureStyle } = ROW[kind]
    const esc = MailLayout.escape

    return [
      '<tr>',
      `<td class="${tone}" valign="top" style="${FACE}${nameStyle}${WRAP}">${esc(name)}</td>`,
      `<td class="${tone}" valign="top" align="right" style="${FACE}${figureStyle}${FIGURE}">${esc(time)}</td>`,
      '</tr>',
    ].join('\n')
  }

  /**
   * A name as one line of text: what a person typed as a project's title or
   * their own name is laid out by the email, never the other way round.
   */
  private static clean(value: string): string {
    return value
      .split(/[\p{Cc}\s]+/u)
      .join(' ')
      .trim()
  }
}
