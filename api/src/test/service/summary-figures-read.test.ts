import { suite, test, timeout } from '@testdeck/mocha'
import { expect } from 'chai'
import { randomUUID } from 'crypto'

import { Project } from '@/entity/project'
import { TimeAgent } from '@/entity/time-agent'
import { User } from '@/entity/user'
import { IConfigParameters } from '@/model/config'
import { EProjectState } from '@/model/project'
import { ISummaryPeriod } from '@/model/summary-email'
import { runPromise } from '@/service/effect-bridge'
import { SummaryFigures } from '@/service/summary-figures'
import { UserManager } from '@/service/user-manager'
import { AbstractDatabaseIntegration } from '@/test/abstract-database.integration'
import { ProjectFixture } from '@/test/fixture/project-fixture'
import { TimeFixture } from '@/test/fixture/time-fixture'

const MIN = 60
const HOUR = 3600

const day = (date: string, timeZone = 'UTC'): ISummaryPeriod => ({
  firstDay: date,
  lastDay: date,
  timeZone,
})

/**
 * A summary's figures as they are read (docs/summary-emails.md, "The
 * server"): by the read a shared report uses, for the owner as reader, on
 * the owner's own days, limited to the projects the owner owns.
 */
@suite()
export class SummaryFiguresReadTest extends AbstractDatabaseIntegration {
  private figures: SummaryFigures
  private projects: ProjectFixture
  private times: TimeFixture
  private config: IConfigParameters
  private savedSecret: string

  constructor() {
    super()
    this.figures = this.container.get('SummaryFigures')
    this.projects = this.container.get('ProjectFixture')
    this.times = this.container.get('TimeFixture')
    this.config = this.container.get('parameters')
    this.savedSecret = this.config.entitlementSecret
  }

  async before() {
    await super.before()
    // Hosted, where the Free plan hides history; owners here are on Premium
    // unless a test says otherwise, so a date long past still reads whole.
    this.config.entitlementSecret = 'secret'
  }

  async after() {
    this.config.entitlementSecret = this.savedSecret
    await super.after()
  }

  private async person(
    fields: { name?: string; premium?: boolean } = {},
  ): Promise<User> {
    const user = await this.userFixture.createUser()

    user.name = fields.name as string
    user.premium = fields.premium ?? false

    return runPromise(
      this.container.get<UserManager>('UserManager').saveSingle(user),
    )
  }

  private async project(
    owner: User,
    title: string,
    workers: User[] = [],
  ): Promise<Project> {
    const project = await this.projects.createPersonal(owner, 60)

    project.title = title
    project.user = owner
    project.workerAddresses = workers.map((worker) => worker.address)

    return this.conn.getRepository(Project).save(project)
  }

  /** An entry of `minutes` that starts at this instant. */
  private track(project: Project, author: User, from: string, minutes: number) {
    const start = Date.parse(from)

    return this.times.create(
      project,
      new Date(start),
      new Date(start + minutes * 60000),
      author,
    )
  }

  /** A run of the worker's agent, working from one instant to another. */
  private async run(
    project: Project,
    worker: User,
    agent: { id: string; name: string },
    from: string,
    to: string,
  ): Promise<void> {
    await this.conn.getRepository(TimeAgent).save({
      runKey: randomUUID().split('-').join(''),
      userId: worker.id,
      projectId: project.id,
      agentId: agent.id,
      product: 'claude-code',
      status: 'completed',
      surface: 'cli',
      sourceInstanceId: randomUUID(),
      sourceSessionId: 'summary',
      sourceRunId: randomUUID(),
      sourceAgentId: 'root',
      fromAt: new Date(from),
      toAt: new Date(to),
      prompt: null,
      segments: [
        { state: 'running', fromAt: from, toAt: to, evidence: 'summary' },
      ],
      measurement: {
        coverage: 'run',
        mode: 'timer',
        waitCoverage: 'none',
        liveness: false,
        provisional: false,
        qualification: 'unqualified',
        normalizerRevision: 1,
        adapterVersion: '0',
        runtimeVersion: '0',
        schemaVersion: 1,
      },
    })

    const stored = await this.conn
      .getRepository(User)
      .findOneByOrFail({ id: worker.id })

    if (!stored.agents.some(({ id }) => id === agent.id)) {
      await this.conn.getRepository(User).update(worker.id, {
        agents: [
          ...stored.agents,
          {
            ...agent,
            slug: agent.id,
            product: 'claude-code',
            isDefault: false,
            bindings: [],
            createdAt: new Date().toISOString(),
            removedAt: null,
          },
        ],
      })
    }
  }

  @test()
  @timeout(10000)
  async anOwnersDayIsTheTimeOnTheProjectsTheyOwn() {
    const owner = await this.person({ name: 'Olga Owner', premium: true })
    const ana = await this.person({ name: 'Ana Lima' })
    // No name set: the Dashboard names him by his address, and so does this.
    const ben = await this.person()
    const boss = await this.person({ name: 'Boss', premium: true })
    const web = await this.project(owner, 'Website redesign', [ana, ben])
    const mobile = await this.project(owner, 'Mobile app', [ana])
    const gone = await this.project(owner, 'Deleted project', [ana])
    const elsewhere = await this.project(boss, 'Someone else’s', [owner])
    const claude = { id: randomUUID(), name: 'Claude Code' }
    const codex = { id: randomUUID(), name: 'Codex' }

    // Closed is still owned, and still in a summary.
    await this.conn
      .getRepository(Project)
      .update(mobile.id, { state: EProjectState.INACTIVE })

    await this.track(web, ana, '2026-11-10T09:00:00Z', 60)
    await this.track(web, ana, '2026-11-10T10:00:00Z', 60)
    await this.track(web, owner, '2026-11-10T15:00:00Z', 30)
    await this.track(mobile, ana, '2026-11-10T12:00:00Z', 180)
    await this.track(gone, ana, '2026-11-10T16:00:00Z', 60)
    // The owner's own time on a project that is someone else's.
    await this.track(elsewhere, owner, '2026-11-10T17:00:00Z', 240)
    // An entry belongs to the day it starts on: the evening before and the
    // first minute of the day after are other days'.
    await this.track(web, ana, '2026-11-09T23:30:00Z', 60)
    await this.track(web, ana, '2026-11-11T00:00:00Z', 60)
    // Ben tracked nothing, and his agent worked.
    await this.run(
      web,
      ben,
      codex,
      '2026-11-10T12:00:00Z',
      '2026-11-10T12:50:00Z',
    )
    // A run counts for the part of it inside the day.
    await this.run(
      web,
      ana,
      claude,
      '2026-11-09T23:00:00Z',
      '2026-11-10T01:00:00Z',
    )
    await this.run(
      elsewhere,
      owner,
      { id: randomUUID(), name: 'Mine' },
      '2026-11-10T08:00:00Z',
      '2026-11-10T09:00:00Z',
    )
    await this.conn.getRepository(Project).softDelete({ id: gone.id })

    expect(await this.figures.read(owner, day('2026-11-10'))).to.deep.equal({
      peopleSeconds: 5 * HOUR + 30 * MIN,
      agentsSeconds: HOUR + 50 * MIN,
      projects: [
        {
          id: mobile.id,
          title: 'Mobile app',
          peopleSeconds: 3 * HOUR,
          agentsSeconds: 0,
          people: [
            { id: ana.id, name: 'Ana Lima', seconds: 3 * HOUR, agents: [] },
          ],
        },
        {
          id: web.id,
          title: 'Website redesign',
          peopleSeconds: 2 * HOUR + 30 * MIN,
          agentsSeconds: HOUR + 50 * MIN,
          people: [
            {
              id: ben.id,
              name: ben.address,
              seconds: null,
              agents: [{ id: codex.id, name: 'Codex', seconds: 50 * MIN }],
            },
            {
              id: ana.id,
              name: 'Ana Lima',
              seconds: 2 * HOUR,
              agents: [{ id: claude.id, name: 'Claude Code', seconds: HOUR }],
            },
            { id: owner.id, name: 'Olga Owner', seconds: 30 * MIN, agents: [] },
          ],
        },
      ],
    })
  }

  @test()
  @timeout(10000)
  async aDayTheClocksChangeIsReadFromMidnightToMidnight() {
    const owner = await this.person({ name: 'Olga Owner', premium: true })
    const project = await this.project(owner, 'Website redesign')
    const agent = { id: randomUUID(), name: 'Claude Code' }
    const lisbon = (date: string) => day(date, 'Europe/Lisbon')

    // Lisbon's 25 October 2026 is 25 hours long: summer time until 01:00
    // UTC, an hour behind it after. Half past midnight that morning is still
    // the 24th in UTC, and half past eleven that night is an hour later than
    // it would be on any other day.
    await this.track(project, owner, '2026-10-24T23:30:00Z', 30)
    await this.track(project, owner, '2026-10-25T23:30:00Z', 30)
    // Half past eleven the evening before, and midnight after.
    await this.track(project, owner, '2026-10-24T22:30:00Z', 60)
    await this.track(project, owner, '2026-10-26T00:00:00Z', 60)
    // An agent that worked through all of it.
    await this.run(
      project,
      owner,
      agent,
      '2026-10-24T20:00:00Z',
      '2026-10-26T05:00:00Z',
    )

    const long = await this.figures.read(owner, lisbon('2026-10-25'))

    expect(long).to.include({ peopleSeconds: HOUR, agentsSeconds: 25 * HOUR })
    expect(await this.figures.read(owner, lisbon('2026-10-24'))).to.include({
      peopleSeconds: HOUR,
      agentsSeconds: 3 * HOUR,
    })
    expect(await this.figures.read(owner, lisbon('2026-10-26'))).to.include({
      peopleSeconds: HOUR,
      agentsSeconds: 5 * HOUR,
    })

    // And 29 March 2026 is 23 hours long.
    await this.run(
      project,
      owner,
      agent,
      '2026-03-28T12:00:00Z',
      '2026-03-30T12:00:00Z',
    )
    expect(await this.figures.read(owner, lisbon('2026-03-29'))).to.include({
      peopleSeconds: 0,
      agentsSeconds: 23 * HOUR,
    })
  }

  @test()
  @timeout(10000)
  async anOwnerFarFromTheServerGetsTheirOwnDay() {
    const owner = await this.person({ name: 'Olga Owner', premium: true })
    const project = await this.project(owner, 'Website redesign')
    const tracked = async (date: string, timeZone: string) =>
      (await this.figures.read(owner, day(date, timeZone))).peopleSeconds

    // Half past ten in the morning in UTC is half past midnight the next day
    // on Kiritimati (UTC+14) and half past eleven the night before in Pago
    // Pago (UTC-11).
    await this.track(project, owner, '2026-11-10T10:30:00Z', 30)

    expect(await tracked('2026-11-10', 'UTC')).to.equal(30 * MIN)
    expect(await tracked('2026-11-11', 'Pacific/Kiritimati')).to.equal(30 * MIN)
    expect(await tracked('2026-11-10', 'Pacific/Kiritimati')).to.equal(0)
    expect(await tracked('2026-11-09', 'Pacific/Pago_Pago')).to.equal(30 * MIN)
    expect(await tracked('2026-11-10', 'Pacific/Pago_Pago')).to.equal(0)
  }

  @test()
  @timeout(10000)
  async nothingTrackedAndNothingOwnedReadAsNothing() {
    const nothing = { peopleSeconds: 0, agentsSeconds: 0, projects: [] }
    const owner = await this.person({ name: 'Olga Owner', premium: true })
    const boss = await this.person({ name: 'Boss', premium: true })
    const worked = await this.project(boss, 'Someone else’s', [owner])

    await this.track(worked, owner, '2026-11-10T10:00:00Z', 60)

    // Owns no project, though they tracked that day.
    expect(await this.figures.read(owner, day('2026-11-10'))).to.deep.equal(
      nothing,
    )

    const own = await this.project(owner, 'Website redesign')

    await this.track(own, owner, '2026-11-09T10:00:00Z', 60)

    // Owns one, with no time on the day.
    expect(await this.figures.read(owner, day('2026-11-10'))).to.deep.equal(
      nothing,
    )
    expect(await this.figures.read(owner, day('2026-11-09'))).to.include({
      peopleSeconds: HOUR,
    })
  }

  /** SPEC.md, "What premium governs": hidden before it is counted. */
  @test()
  @timeout(10000)
  async whatAFreePlanHidesIsNotCounted() {
    const free = await this.person({ name: 'Free Owner' })
    const premium = await this.person({ name: 'Paying Owner', premium: true })
    const limited = await this.project(free, 'Limited')
    const kept = await this.project(premium, 'Kept')
    const twentyDaysAgo = new Date(Date.now() - 20 * 86400000)
    const date = twentyDaysAgo.toISOString().slice(0, 10)
    const noon = `${date}T12:00:00Z`

    await this.track(limited, free, noon, 60)
    await this.track(kept, premium, noon, 60)

    expect(await this.figures.read(free, day(date))).to.include({
      peopleSeconds: 0,
    })
    expect(await this.figures.read(premium, day(date))).to.include({
      peopleSeconds: HOUR,
    })
  }
}
