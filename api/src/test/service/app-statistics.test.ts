import { expect } from 'chai'
import { Effect } from 'effect'
import { suite, test } from '@testdeck/mocha'
import { AbstractDatabaseIntegration } from '@/test/abstract-database.integration'
import { ProjectFixture } from '@/test/fixture/project-fixture'
import { TimeManager } from '@/service/time-manager'
import { StatisticsManager } from '@/service/statistics-manager'
import { TimeRepository } from '@/repository/time-repository'
import AccessException from '@/exception/access-exception'
import { AppUsage } from '@/entity/app-usage'
import { Project } from '@/entity/project'
import { Time } from '@/entity/time'
import { TimeAgent } from '@/entity/time-agent'
import { randomUUID } from 'crypto'
import { AppUsagePolicy } from '@/service/app-usage-policy'
import { EProjectState } from '@/model/project'
import { TimeCreateDto } from '@/model/dto/time'
import { runPromise } from '@/service/effect-bridge'
import { AgentRepository } from '@/repository/agent-repository'

@suite()
export class AppStatisticsTest extends AbstractDatabaseIntegration {
  private payload(projectId: string): TimeCreateDto {
    const end = Date.now() - 60000
    return {
      projectId,
      fromAt: new Date(end - 600000).toISOString(),
      toAt: new Date(end).toISOString(),
      fromIndex: 0,
      toIndex: 1,
      note: '',
      minutesActive: 7,
      keyboardKeys: 1,
      mouseKeys: 0,
      mouseDistance: 0,
      appsStatus: 'ok',
      apps: [
        {
          name: 'Code',
          seconds: 420,
          titles: [{ title: 'Example', domain: 'example.com', seconds: 420 }],
        },
      ],
    }
  }
  @test() async savesBreakdownAtomicallyAndDeduplicatesRetries() {
    const owner = await this.userFixture.createPremiumUser()
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .create(owner, EProjectState.ACTIVE)
    project.trackProcesses = true
    await this.conn.manager.save(project)
    const manager = this.container.get<TimeManager>('TimeManager')
    const input = this.payload(project.id)
    const [first] = await runPromise(manager.createOrUpdateMany([input], owner))
    expect(first.error).to.equal(undefined)
    expect(first.appsAccepted).to.equal(true)
    const [second] = await runPromise(
      manager.createOrUpdateMany([input], owner),
    )
    expect(second.id).to.equal(first.id)
    const rows = await this.conn.getRepository(AppUsage).find()
    expect(rows).to.have.length(1)
    expect(rows[0].seconds).to.equal(420)
    expect(rows[0].title).to.equal(null)
    expect(rows[0].domain).to.equal(null)
  }
  @test() async publicationPreservesAnUploadCommittedAfterItsOwnershipCheck() {
    const owner = await this.userFixture.createPremiumUser()
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .createPersonal(owner)
    project.trackProcesses = true
    await this.conn.manager.save(project)
    const manager = this.container.get<TimeManager>('TimeManager')
    const repo = this.container.get<TimeRepository>('TimeRepository')
    Object.assign(manager, { timeRepository: repo })
    const input = {
      ...this.payload(project.id),
      minutesActive: 1,
      apps: [{ name: 'Code', seconds: 60 }],
    }
    const [first] = await runPromise(manager.createOrUpdateMany([input], owner))
    expect(first.error).to.equal(undefined)
    const updated = {
      ...input,
      minutesActive: 5,
      note: 'Updated upload',
      toAt: new Date(Date.parse(input.toAt) + 60000).toISOString(),
      apps: [{ name: 'Code', seconds: 300 }],
    }
    const original = repo.findByIdsAsAuthor.bind(repo)
    let interleaved = false
    repo.findByIdsAsAuthor = (ids, user) =>
      original(ids, user).pipe(
        Effect.flatMap((times) =>
          Effect.promise(async () => {
            const [result] = await runPromise(
              manager.createOrUpdateMany([updated], owner),
            )
            expect(result.error).to.equal(undefined)
            interleaved = true
            return times
          }),
        ),
      )
    try {
      await runPromise(manager.publish([first.id!], owner))
    } finally {
      repo.findByIdsAsAuthor = original
    }
    expect(interleaved).to.equal(true)
    const saved = await this.conn.manager.findOneByOrFail(Time, {
      id: first.id,
    })
    expect(saved).to.include({ minutesActive: 5, note: updated.note })
    expect(saved.toAt.toISOString()).to.equal(updated.toAt)
    expect(saved.publishedAt).to.be.instanceOf(Date)
    expect(
      (await this.conn.manager.find(AppUsage)).map((row) => row.seconds),
    ).to.deep.equal([300])
    await runPromise(manager.publish([first.id!, first.id!], owner))
    const repeated = await this.conn.manager.findOneByOrFail(Time, {
      id: first.id,
    })
    expect(repeated.publishedAt).to.deep.equal(saved.publishedAt)
  }
  @test() async separatesWorkersAndHidesDetailUntilReview() {
    const owner = await this.userFixture.createPremiumUser()
    const worker = await this.userFixture.createUser()
    const colleague = await this.userFixture.createUser()
    const viewer = await this.userFixture.createUser()
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .create(owner, EProjectState.ACTIVE)
    Object.assign(project, {
      workerAddresses: [worker.address, colleague.address],
      viewerAddresses: [viewer.address],
      trackProcesses: true,
    })
    await this.conn.manager.save(project)
    const manager = this.container.get<TimeManager>('TimeManager')
    const input = this.payload(project.id)
    const [a] = await runPromise(manager.createOrUpdateMany([input], worker))
    const [b] = await runPromise(manager.createOrUpdateMany([input], colleague))
    expect(a.error).to.equal(undefined)
    expect(b.error).to.equal(undefined)
    expect(a.id).not.to.equal(b.id)
    const repo = this.container.get<TimeRepository>('TimeRepository')
    const time = Object.assign(new Time(), { id: a.id })
    expect(
      (await runPromise(repo.findOneConfirmUser(time, worker))).apps,
    ).to.have.length(1)
    expect(
      (await runPromise(repo.findOneConfirmUser(time, owner))).apps,
    ).to.equal(undefined)
    const [hidden] = await runPromise(
      repo.findAndCount(
        {
          filter: { projectId: project.id, minutesActiveFrom: 1 },
          sort: { createdAt: 'ASC' },
          page: 0,
        },
        owner,
      ),
    )
    expect(hidden).to.have.length(0)
    await this.conn
      .getRepository(Time)
      .update(a.id!, { publishedAt: new Date() })
    expect(
      (await runPromise(repo.findOneConfirmUser(time, owner))).apps,
    ).to.have.length(1)
    for (const refused of [colleague, viewer]) {
      let error: unknown
      try {
        await runPromise(repo.findOneConfirmUser(time, refused))
      } catch (e: unknown) {
        error = e
      }
      expect(error).to.be.instanceOf(AccessException)
    }
    const query = {
      projectIds: [project.id],
      from: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
      to: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      timeZone: 'UTC',
    }
    const statistics =
      this.container.get<StatisticsManager>('StatisticsManager')
    const report = (await statistics.read('summary', query, owner)) as any
    expect(report.apps).to.have.length(1)
    expect(Number(report.apps[0].seconds)).to.equal(420)
    expect(Number(report.totals[0].trackedSeconds)).to.equal(1200)
    let denied = false
    try {
      await statistics.read('titles', query, viewer)
    } catch {
      denied = true
    }
    expect(denied).to.equal(true)
  }
  @test() async browserTimeIsDomainsPerProjectForOwnersAndViewers() {
    const owner = await this.userFixture.createPremiumUser()
    const worker = await this.userFixture.createUser()
    const colleague = await this.userFixture.createUser()
    const viewer = await this.userFixture.createUser()
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .create(owner, EProjectState.ACTIVE)
    Object.assign(project, {
      workerAddresses: [worker.address, colleague.address],
      viewerAddresses: [viewer.address],
      trackProcesses: true,
      trackBrowserDomains: true,
    })
    await this.conn.manager.save(project)
    const manager = this.container.get<TimeManager>('TimeManager')
    const [entry] = await runPromise(
      manager.createOrUpdateMany(
        [
          {
            ...this.payload(project.id),
            apps: [
              {
                name: 'Google Chrome',
                seconds: 360,
                titles: [
                  { title: null, domain: 'github.com', seconds: 240 },
                  { title: null, domain: 'docs.github.com', seconds: 60 },
                ],
              },
              { name: 'Code', seconds: 60 },
            ],
          } as TimeCreateDto,
        ],
        worker,
      ),
    )
    expect(entry.error).to.equal(undefined)
    const query = {
      projectIds: [project.id],
      from: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
      to: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      timeZone: 'UTC',
    }
    const statistics =
      this.container.get<StatisticsManager>('StatisticsManager')
    type Row = { projectId: string; domain: string; seconds: unknown }
    const rows = async (user: typeof owner, extra = {}) =>
      (
        (await statistics.read('domains', { ...query, ...extra }, user)) as {
          rows: Row[]
        }
      ).rows.map((row) => ({ ...row, seconds: Number(row.seconds) }))
    const expected = [
      { projectId: project.id, domain: 'github.com', seconds: 240 },
      { projectId: project.id, domain: 'docs.github.com', seconds: 60 },
    ]
    // Unpublished, only its author sees it: not the owner, a viewer or a
    // colleague on the same project.
    expect(await rows(worker)).to.deep.equal(expected)
    for (const reader of [owner, viewer, colleague])
      expect(await rows(reader)).to.deep.equal([])
    await this.conn
      .getRepository(Time)
      .update(entry.id!, { publishedAt: new Date() })
    expect(await rows(owner)).to.deep.equal(expected)
    // A viewer gets the project's totals by website, never by person.
    expect(await rows(viewer)).to.deep.equal(expected)
    // A colleague still sees only their own.
    expect(await rows(colleague)).to.deep.equal([])
    let refused = false
    try {
      await rows(viewer, { userIds: [worker.id] })
    } catch (error) {
      refused = error instanceof AccessException
    }
    expect(refused).to.equal(true)
  }
  @test() async omittedProjectsMeanEveryVisibleProject() {
    const owner = await this.userFixture.createPremiumUser()
    const worker = await this.userFixture.createUser()
    const other = await this.userFixture.createPremiumUser()
    const viewer = await this.userFixture.createUser()
    const projects = this.container.get<ProjectFixture>('ProjectFixture')
    const own = await projects.create(owner, EProjectState.ACTIVE)
    Object.assign(own, {
      workerAddresses: [worker.address],
      viewerAddresses: [viewer.address],
    })
    await this.conn.manager.save(own)
    // The owner also works on someone else's project.
    const theirs = await projects.create(other, EProjectState.ACTIVE)
    theirs.workerAddresses = [owner.address]
    await this.conn.manager.save(theirs)
    const manager = this.container.get<TimeManager>('TimeManager')
    const [paid] = await runPromise(
      manager.createOrUpdateMany([this.payload(own.id)], worker),
    )
    await runPromise(
      manager.createOrUpdateMany([this.payload(theirs.id)], owner),
    )
    await this.conn.getRepository(Time).update(paid.id!, { isPaid: true })
    const statistics =
      this.container.get<StatisticsManager>('StatisticsManager')
    const range = {
      from: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
      to: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      timeZone: 'UTC',
    }
    const ids = (report: any) =>
      report.totals.map((row: any) => row.projectId).sort()

    const all = (await statistics.read('overview', range, owner)) as any
    expect(ids(all)).to.deep.equal([own.id, theirs.id].sort())
    const ownRow = all.totals.find((row: any) => row.projectId === own.id)
    expect(Number(ownRow.paidSeconds)).to.equal(600)

    // Filtering by a worker narrows "all" to the projects the owner owns,
    // rather than refusing because of the one they only work on.
    const people = (await statistics.read(
      'overview',
      { ...range, userIds: [worker.id] },
      owner,
    )) as any
    expect(ids(people)).to.deep.equal([own.id])

    const viewed = (await statistics.read('overview', range, viewer)) as any
    expect(ids(viewed)).to.deep.equal([own.id])
    expect(viewed.totals[0].paidSeconds).to.equal(undefined)

    const nobody = await this.userFixture.createUser()
    expect(await statistics.read('overview', range, nobody)).to.deep.equal({
      totals: [],
      apps: [],
      gaps: [],
    })
    expect(await statistics.read('projects', range, nobody)).to.deep.equal({
      rows: [],
    })
  }
  @test() async dashboardRoutesKeepInsightsPersonalAndTeamsToOwners() {
    const owner = await this.userFixture.createPremiumUser()
    const worker = await this.userFixture.createUser()
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .create(owner, EProjectState.ACTIVE)
    project.workerAddresses = [worker.address]
    await this.conn.manager.save(project)
    const manager = this.container.get<TimeManager>('TimeManager')
    const [own] = await runPromise(
      manager.createOrUpdateMany([this.payload(project.id)], worker),
    )
    expect(own.error).to.equal(undefined)
    const time = await this.conn
      .getRepository(Time)
      .findOneByOrFail({ id: own.id })
    // The worker's agent ran for the length of their entry and 10 more
    // minutes after it: 10 assisted, 10 autonomous.
    const end = +time.toAt + 600000
    await this.conn.getRepository(TimeAgent).save({
      runKey: randomUUID().split('-').join(''),
      userId: worker.id,
      projectId: project.id,
      agentId: randomUUID(),
      product: 'claude-code',
      surface: 'cli',
      sourceInstanceId: randomUUID(),
      sourceSessionId: 's',
      sourceRunId: 'r',
      sourceAgentId: 'a',
      fromAt: time.fromAt,
      toAt: new Date(end),
      status: 'completed',
      prompt: null,
      segments: [
        {
          state: 'running',
          fromAt: time.fromAt.toISOString(),
          toAt: new Date(end).toISOString(),
          evidence: 'fixture',
        },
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
    const statistics =
      this.container.get<StatisticsManager>('StatisticsManager')
    const range = {
      from: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
      to: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      timeZone: 'UTC',
    }

    const daily = await statistics.timeDaily(range, owner)
    expect(daily.rows).to.deep.equal([
      {
        day: time.fromAt.toISOString().slice(0, 10),
        projectId: project.id,
        trackedSeconds: 600,
      },
    ])

    const hourly = await statistics.timeDaily(
      { ...range, bucket: 'hour' },
      owner,
    )
    expect(hourly.rows[0].day).to.equal(time.fromAt.toISOString().slice(0, 13))

    // Insights describe the reader, whoever the people filter selects.
    const mine = await statistics.insightsMe(
      { ...range, userIds: [worker.id] },
      owner,
    )
    expect(mine.activeRatio).to.equal(null)
    expect((await statistics.timeHourly(range, owner)).rows).to.deep.equal([])
    const theirs = await statistics.insightsMe(range, worker)
    expect(theirs.activeRatio).to.equal(0.7)
    expect((await statistics.timeHourly(range, worker)).rows).to.have.length(1)

    const agents = await statistics.agentsDaily(range, owner)
    expect(agents.runs).to.deep.equal([
      { product: 'claude-code', status: 'completed', count: 1 },
    ])
    const total = agents.daily.reduce(
      (sum, row) => ({
        assisted: sum.assisted + row.assistedSeconds,
        autonomous: sum.autonomous + row.autonomousSeconds,
      }),
      { assisted: 0, autonomous: 0 },
    )
    expect(total).to.deep.equal({ assisted: 600, autonomous: 600 })

    const team = await statistics.team(range, owner)
    expect(team.rows).to.have.length(1)
    expect(team.rows[0]).to.include({
      userId: worker.id,
      trackedSeconds: 600,
      unpaidSeconds: 600,
      agentSeconds: 1200,
    })
    // The worker's entry is still in its review window: no activity yet.
    expect(team.rows[0].activeSeconds).to.equal(0)
    let denied = false
    try {
      await statistics.team(range, worker)
    } catch {
      denied = true
    }
    expect(denied).to.equal(true)
  }

  /** A run of `agentId`'s, working from `fromAt` to `toAt`. */
  private agentRun(
    run: Pick<
      TimeAgent,
      'userId' | 'projectId' | 'agentId' | 'product' | 'status'
    > & { fromAt: Date; toAt: Date },
  ) {
    return this.conn.getRepository(TimeAgent).save({
      runKey: randomUUID().split('-').join(''),
      surface: 'cli',
      sourceInstanceId: randomUUID(),
      sourceSessionId: 's',
      sourceRunId: 'r',
      sourceAgentId: 'a',
      prompt: null,
      segments: [
        {
          state: 'running',
          fromAt: run.fromAt.toISOString(),
          toAt: run.toAt.toISOString(),
          evidence: 'fixture',
        },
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
      ...run,
    })
  }

  @test()
  async agentRowsComeWithTheNamesOfTheirAgentsAndPeople() {
    const owner = await this.userFixture.createPremiumUser()
    const worker = await this.userFixture.createUser()
    worker.name = 'Wanda Worker'
    await this.conn.manager.save(worker)
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .create(owner, EProjectState.ACTIVE)
    project.workerAddresses = [worker.address]
    await this.conn.manager.save(project)

    const agents = this.container.get<AgentRepository>('AgentRepository')
    const agent = (name: string, slug: string, product: string) =>
      agents.save(
        worker,
        { name, slug, product, isDefault: false, bindings: [] },
        true,
      )
    const kept = await agent('My Codex', 'my-codex', 'codex')
    const removed = await agent('Old Claude', 'old-claude', 'claude-code')
    // An id the worker's list has never held, as a deleted agent's would be.
    const gone = randomUUID()

    const noon = new Date().setUTCHours(0, 0, 0, 0) - 86400000 + 12 * 3600000
    const dayKey = (offset: number) =>
      new Date(noon + offset * 86400000).toISOString().slice(0, 10)
    for (const [agentId, product] of [
      [kept.id, 'codex'],
      [removed.id, 'claude-code'],
      [gone, 'codex'],
    ]) {
      await this.agentRun({
        projectId: project.id,
        userId: worker.id,
        agentId,
        product,
        status: 'completed',
        fromAt: new Date(noon),
        toAt: new Date(noon + 600000),
      })
    }
    // Removed after it ran: it stays on its worker's list, and keeps its name.
    await agents.remove(worker, removed.id)

    const statistics =
      this.container.get<StatisticsManager>('StatisticsManager')
    const range = { from: dayKey(-1), to: dayKey(1), timeZone: 'UTC' }
    const answer = await statistics.agentsDaily(range, owner)

    // Every agent in the rows, by name; nameless only when off the list.
    expect(answer.agents).to.deep.equal(
      [
        { id: gone, name: '', userId: worker.id },
        { id: kept.id, name: 'My Codex', userId: worker.id },
        { id: removed.id, name: 'Old Claude', userId: worker.id },
      ].sort(
        (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      ),
    )
    expect(answer.people).to.deep.equal([
      { id: worker.id, name: 'Wanda Worker' },
    ])
    expect(new Set(answer.daily.map((row) => row.agentId))).to.deep.equal(
      new Set(answer.agents.map((item) => item.id)),
    )

    // The agent filter narrows the names with the rows.
    const one = await statistics.agentsDaily(
      { ...range, agentIds: [kept.id] },
      owner,
    )
    expect(one.agents.map((item) => item.name)).to.deep.equal(['My Codex'])

    // A period with no runs names nobody.
    const quiet = await statistics.agentsDaily(
      { from: dayKey(-9), to: dayKey(-8), timeZone: 'UTC' },
      owner,
    )
    expect(quiet.agents).to.deep.equal([])
    expect(quiet.people).to.deep.equal([])
  }

  @test()
  async agentTimeIsKeptPerWorkerAndAgentAndRunsCountOnTheDayTheyStart() {
    const owner = await this.userFixture.createPremiumUser()
    const worker = await this.userFixture.createUser()
    const colleague = await this.userFixture.createUser()
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .create(owner, EProjectState.ACTIVE)
    project.workerAddresses = [worker.address, colleague.address]
    await this.conn.manager.save(project)

    // Yesterday in UTC, so nothing here depends on the hour the test runs.
    const MIN = 60000
    const midnight = new Date().setUTCHours(0, 0, 0, 0) - 86400000
    const noon = midnight + 12 * 3600000
    const at = (from: number, minutes: number) => ({
      fromAt: new Date(from),
      toAt: new Date(from + minutes * MIN),
    })
    const dayKey = (offset: number) =>
      new Date(midnight + offset * 86400000).toISOString().slice(0, 10)
    const [first, second, theirs] = [randomUUID(), randomUUID(), randomUUID()]
    const on = { projectId: project.id }
    // Two agents of one product, run by one worker at the same time.
    await this.agentRun({
      ...on,
      userId: worker.id,
      agentId: first,
      product: 'claude-code',
      status: 'completed',
      ...at(noon, 30),
    })
    await this.agentRun({
      ...on,
      userId: worker.id,
      agentId: second,
      product: 'claude-code',
      status: 'failed',
      ...at(noon, 10),
    })
    // A colleague's run that crosses midnight: 10 minutes before, 20 after.
    await this.agentRun({
      ...on,
      userId: colleague.id,
      agentId: theirs,
      product: 'codex',
      status: 'completed',
      ...at(midnight - 10 * MIN, 30),
    })

    const statistics =
      this.container.get<StatisticsManager>('StatisticsManager')
    const range = { from: dayKey(-2), to: dayKey(2), timeZone: 'UTC' }
    const rowsOf = (
      answer: Awaited<ReturnType<typeof statistics.agentsDaily>>,
    ) =>
      answer.daily
        .map((row) => [row.day, row.userId, row.agentId, row.autonomousSeconds])
        .sort((a, b) => String(a).localeCompare(String(b)))
    const sorted = (rows: (string | number)[][]) =>
      rows.sort((a, b) => String(a).localeCompare(String(b)))

    const everyone = await statistics.agentsDaily(range, owner)
    expect(rowsOf(everyone)).to.deep.equal(
      sorted([
        [dayKey(-1), colleague.id, theirs, 600],
        [dayKey(0), colleague.id, theirs, 1200],
        [dayKey(0), worker.id, first, 1800],
        [dayKey(0), worker.id, second, 600],
      ]),
    )
    // The product is still on every row, for a reader who sums by it.
    expect(
      everyone.daily
        .filter((row) => row.product === 'claude-code')
        .reduce((sum, row) => sum + row.autonomousSeconds, 0),
    ).to.equal(2400)
    expect(everyone.runs).to.deep.equal([
      { product: 'claude-code', status: 'completed', count: 1 },
      { product: 'claude-code', status: 'failed', count: 1 },
      { product: 'codex', status: 'completed', count: 1 },
    ])
    // A run counts once, on the day it started.
    expect(everyone.runsDaily).to.deep.equal([
      { day: dayKey(-1), status: 'completed', count: 1 },
      { day: dayKey(0), status: 'completed', count: 1 },
      { day: dayKey(0), status: 'failed', count: 1 },
    ])

    // A worker reads their own agents and nobody else's.
    const own = await statistics.agentsDaily(range, worker)
    expect(rowsOf(own)).to.deep.equal(
      sorted([
        [dayKey(0), worker.id, first, 1800],
        [dayKey(0), worker.id, second, 600],
      ]),
    )
    expect(own.runsDaily).to.deep.equal([
      { day: dayKey(0), status: 'completed', count: 1 },
      { day: dayKey(0), status: 'failed', count: 1 },
    ])

    // The agent filter narrows the rows and both run counts.
    const one = await statistics.agentsDaily(
      { ...range, agentIds: [second] },
      owner,
    )
    expect(rowsOf(one)).to.deep.equal([[dayKey(0), worker.id, second, 600]])
    expect(one.runs).to.deep.equal([
      { product: 'claude-code', status: 'failed', count: 1 },
    ])
    expect(one.runsDaily).to.deep.equal([
      { day: dayKey(0), status: 'failed', count: 1 },
    ])
    // Someone else's agent is not a way round the worker's own scope.
    const notMine = await statistics.agentsDaily(
      { ...range, agentIds: [theirs] },
      worker,
    )
    expect(notMine).to.deep.equal({
      daily: [],
      runs: [],
      runsDaily: [],
      people: [],
      agents: [],
    })
    // An empty list narrows nothing.
    expect(
      rowsOf(await statistics.agentsDaily({ ...range, agentIds: [] }, owner)),
    ).to.deep.equal(rowsOf(everyone))

    // Cut by hour, the time is keyed by hour and the runs still by day.
    const hourly = await statistics.agentsDaily(
      { ...range, bucket: 'hour', agentIds: [first] },
      owner,
    )
    expect(hourly.daily.map((row) => row.day)).to.deep.equal([
      `${dayKey(0)}T12`,
    ])
    expect(hourly.runsDaily).to.deep.equal([
      { day: dayKey(0), status: 'completed', count: 1 },
    ])

    // A run that began before the period is cut to it, and counted on the
    // day it began: the counts always add up to `runs`.
    const later = await statistics.agentsDaily(
      { ...range, from: dayKey(0), agentIds: [theirs] },
      owner,
    )
    expect(rowsOf(later)).to.deep.equal([
      [dayKey(0), colleague.id, theirs, 1200],
    ])
    expect(later.runsDaily).to.deep.equal([
      { day: dayKey(-1), status: 'completed', count: 1 },
    ])

    // No other route reads the agent filter.
    const team = await statistics.team({ ...range, agentIds: [second] }, owner)
    expect(
      team.rows.map((row) => [row.userId, row.agentSeconds]).sort(),
    ).to.deep.equal(
      [
        [colleague.id, 1800],
        [worker.id, 2400],
      ].sort(),
    )
  }

  @test()
  async rejectsInvalidUsageWithoutLosingTimeAndNeverEchoesAcknowledgement() {
    const owner = await this.userFixture.createPremiumUser()
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .create(owner, EProjectState.ACTIVE)
    project.trackProcesses = true
    await this.conn.manager.save(project)
    const input = this.payload(project.id)
    input.apps = [{ name: 'Code', seconds: 99999 }]
    const manager = this.container.get<TimeManager>('TimeManager')
    const [result] = await runPromise(
      manager.createOrUpdateMany([input], owner),
    )
    expect(result.appsAccepted).to.equal(true)
    expect(
      (await this.conn.getRepository(Time).findOneByOrFail({ id: result.id }))
        .appsStatus,
    ).to.equal('invalid')
    expect(await this.conn.getRepository(AppUsage).count()).to.equal(0)
    const [failure] = await runPromise(
      manager.createOrUpdateMany(
        [
          {
            ...input,
            projectId: '00000000-0000-4000-8000-000000000000',
            appsAccepted: true,
          } as any,
        ],
        owner,
      ),
    )
    expect(failure.error).not.to.equal(undefined)
    expect(failure.appsAccepted).to.equal(undefined)
  }
  @test() async publishedUsageStaysFrozenAndExpiredScreenshotsArePurged() {
    const owner = await this.userFixture.createPremiumUser()
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .create(owner, EProjectState.ACTIVE)
    Object.assign(project, { trackProcesses: true, screenshotRetentionDays: 1 })
    await this.conn.manager.save(project)
    const manager = this.container.get<TimeManager>('TimeManager')
    const repo = this.container.get<TimeRepository>('TimeRepository')
    const input = this.payload(project.id)
    const [saved] = await runPromise(manager.createOrUpdateMany([input], owner))
    await runPromise(manager.publish([saved.id!], owner))
    input.apps = [{ name: 'Changed after publication', seconds: 420 }]
    const [retried] = await runPromise(
      manager.createOrUpdateMany([input], owner),
    )
    expect(retried.appsAccepted).to.equal(true)
    const rows = await this.conn.getRepository(AppUsage).find()
    expect(rows.map((r) => r.app)).to.deep.equal(['Code'])
    await this.conn.getRepository(Time).update(saved.id!, {
      toAt: new Date(Date.now() - 2 * 86400000),
      screenshot: 'old-image',
    })
    await runPromise(repo.purgeExpiredScreenshots([project.id]))
    expect(
      (await this.conn.getRepository(Time).findOneByOrFail({ id: saved.id }))
        .screenshot,
    ).to.equal(null)
    expect(await this.conn.getRepository(AppUsage).count()).to.equal(1)
  }

  @test() normalizesPrivateLocalAndDisabledDetailsAndPartialMinutes() {
    const project = Object.assign(new Project(), {
      trackProcesses: true,
      trackBrowserDomains: true,
      trackWindowTitles: true,
    })
    const input = this.payload('unused')
    input.apps = [
      {
        name: 'Chrome',
        seconds: 420,
        titles: [
          { title: 'Private browsing', domain: 'secret.test', seconds: 120 },
          { title: 'Local', domain: '127.0.0.1', seconds: 300 },
        ],
      },
    ]
    const rows = AppUsagePolicy.normalize(input, project).rows
    expect(rows[0].domain).to.equal(null)
    expect(rows[1].domain).to.equal('local')
    input.toAt = new Date(Date.parse(input.fromAt) + 10000).toISOString()
    expect(AppUsagePolicy.normalize(input, project).status).to.equal('invalid')
    project.trackProcesses = false
    expect(AppUsagePolicy.normalize(input, project)).to.deep.equal({
      status: 'off',
      reason: null,
      truncated: false,
      rows: [],
    })
  }

  @test() async accountingCanChangeOnlyBeforePublication() {
    const owner = await this.userFixture.createPremiumUser()
    const project = await this.container
      .get<ProjectFixture>('ProjectFixture')
      .create(owner, EProjectState.ACTIVE)
    project.trackProcesses = true
    await this.conn.manager.save(project)
    const manager = this.container.get<TimeManager>('TimeManager')
    const input = this.payload(project.id)
    const [first] = await runPromise(manager.createOrUpdateMany([input], owner))
    const shorter = {
      ...input,
      toAt: new Date(Date.parse(input.fromAt) + 60000).toISOString(),
      minutesActive: 1,
      apps: [{ name: 'Code', seconds: 60 }],
    }
    const [updated] = await runPromise(
      manager.createOrUpdateMany([shorter], owner),
    )
    expect(updated.error).to.equal(undefined)
    expect(updated.id).to.equal(first.id)
    await runPromise(manager.publish([first.id!], owner))
    for (const changed of [
      input,
      { ...shorter, minutesActive: 0 },
      {
        ...shorter,
        toAt: new Date(Date.parse(shorter.toAt) + 1000).toISOString(),
      },
    ]) {
      const [result] = await runPromise(
        manager.createOrUpdateMany([changed], owner),
      )
      expect(result.error?.name).to.equal('BadRequestError')
      expect(result.appsAccepted).to.equal(undefined)
    }
    const [retry] = await runPromise(
      manager.createOrUpdateMany([shorter], owner),
    )
    expect(retry.error).to.equal(undefined)
    expect(retry.appsAccepted).to.equal(true)
    const saved = await this.conn
      .getRepository(Time)
      .findOneByOrFail({ id: first.id })
    expect(+saved.toAt - +saved.fromAt).to.equal(60000)
    expect(saved.minutesActive).to.equal(1)
    expect(
      (await this.conn.getRepository(AppUsage).find())[0].seconds,
    ).to.equal(60)
  }
}
