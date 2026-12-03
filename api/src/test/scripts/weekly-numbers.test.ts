import { expect } from 'chai'
import { skip, suite, test, timeout } from '@testdeck/mocha'
import { execFileSync, spawnSync } from 'child_process'
import { randomUUID } from 'crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import * as web3 from 'web3'

import { Project } from '@/entity/project'
import { Time } from '@/entity/time'
import { TimeAgent } from '@/entity/time-agent'
import { User } from '@/entity/user'
import { EProjectState } from '@/model/project'
import { EUserRole } from '@/model/user'
import { runPromise } from '@/service/effect-bridge'
import { UserManager } from '@/service/user-manager'
import { AbstractDatabaseIntegration } from '@/test/abstract-database.integration'
import { ProjectFixture } from '@/test/fixture/project-fixture'
import { TimeFixture } from '@/test/fixture/time-fixture'

const SCRIPT = join(__dirname, '../../../../scripts/weekly-numbers.sh')
const HAS_PSQL = spawnSync('psql', ['--version']).status === 0

// A week nothing else in the test database reaches, so what the script counts
// by date changes only by what this test adds.
const AS_OF = '2031-01-15 12:00:00+00'
const IN_WEEK = '2031-01-10T09:00:00Z'
const IN_WEEK_LATER = '2031-01-12T09:00:00Z'
const WEEK_BEFORE = '2031-01-03T09:00:00Z'
const WEEK_BEFORE_LATER = '2031-01-05T09:00:00Z'
const LONG_BEFORE = '2030-06-10T09:00:00Z'

type Numbers = Record<string, number[]>

/**
 * scripts/weekly-numbers.sh against the test database: every query runs on
 * the schema the entities make, and each count moves by what was added.
 * Skipped where psql is not installed.
 */
@suite()
@skip(!HAS_PSQL)
export class WeeklyNumbersScriptTest extends AbstractDatabaseIntegration {
  private projects: ProjectFixture
  private times: TimeFixture
  private users: UserManager
  private folder: string

  constructor() {
    super()

    this.projects = this.container.get('ProjectFixture')
    this.times = this.container.get('TimeFixture')
    this.users = this.container.get('UserManager')
  }

  async before() {
    await super.before()
    this.folder = mkdtempSync(join(tmpdir(), 'wa-weekly-numbers-'))
  }

  async after() {
    rmSync(this.folder, { recursive: true, force: true })
    await super.after()
  }

  @test()
  @timeout(60000)
  async countsWhatWasAddedAndLeavesOutExcludedAccounts() {
    const listedEmail = `${randomUUID()}@listed.dev`
    const exclude = join(this.folder, 'exclude')
    writeFileSync(
      exclude,
      `# the founder\n  ${listedEmail.toUpperCase()}\n\n${randomUUID()}@nobody.dev\n`,
    )

    const before = this.run(exclude)

    // Five accounts that count: two owners and three contributors.
    const premiumOwner = await this.account(IN_WEEK, { premium: true })
    const freeOwner = await this.account(LONG_BEFORE)
    const first = await this.account(WEEK_BEFORE)
    const second = await this.account(LONG_BEFORE)
    const third = await this.account(LONG_BEFORE)
    // Three that do not: an admin, one the file names, one on a test domain.
    const admin = await this.account(IN_WEEK, {
      roles: [EUserRole.ROLE_USER, EUserRole.ROLE_ADMIN],
    })
    const listed = await this.account(IN_WEEK, { email: listedEmail })
    await this.account(IN_WEEK, { address: `${randomUUID()}@example.com` })

    const everyone = [first.address, second.address, third.address]
    // Three contributors who have all signed in. The admin and a second
    // spelling of the first add nobody.
    const premiumProject = await this.project(premiumOwner, [
      ...everyone,
      admin.address,
      ` ${first.address.toUpperCase()} `,
    ])
    // Three listed, and the third has never signed in. The owner on their
    // own list is not a contributor.
    const freeProject = await this.project(freeOwner, [
      freeOwner.address,
      first.address,
      second.address,
      `${randomUUID()}@invited.dev`,
    ])
    const adminProject = await this.project(admin, everyone)
    const listedProject = await this.project(listed, [])

    await this.entry(premiumProject, first, IN_WEEK)
    await this.entry(premiumProject, first, WEEK_BEFORE)
    await this.entry(premiumProject, second, IN_WEEK_LATER)
    // Hidden by the Free plan's 14 days, and recorded all the same.
    await this.entry(premiumProject, second, WEEK_BEFORE, { hidden: true })
    await this.entry(premiumProject, premiumOwner, WEEK_BEFORE_LATER)
    await this.entry(freeProject, freeOwner, IN_WEEK)
    await this.entry(freeProject, freeOwner, LONG_BEFORE)
    // None of these count: an excluded person, or an excluded owner's project.
    await this.entry(premiumProject, admin, IN_WEEK)
    await this.entry(adminProject, third, IN_WEEK)
    await this.entry(listedProject, listed, IN_WEEK)

    await this.agentRun(premiumProject, first, IN_WEEK)
    await this.agentRun(premiumProject, first, IN_WEEK_LATER)
    await this.agentRun(premiumProject, second, WEEK_BEFORE)
    await this.agentRun(premiumProject, admin, IN_WEEK)
    await this.agentRun(adminProject, third, IN_WEEK)

    const output = this.run(exclude)
    const after = WeeklyNumbersScriptTest.numbers(output)
    const added = (line: string): number[] =>
      after[line].map(
        (value, index) =>
          value - WeeklyNumbersScriptTest.numbers(before)[line][index],
      )

    expect(output.split('\n')[0]).to.equal(
      'Work Address, weekly numbers: the 7 days to 15 Jan 2031 12:00 UTC',
    )

    expect(added('Sign-ups / Last')).to.deep.equal([1, 1])
    expect(added('Sign-ups / All time')).to.deep.equal([5])

    expect(added('People who recorded time / Last')).to.deep.equal([3, 3])
    expect(added('People who recorded time / Of them')).to.deep.equal([2])
    expect(added('People who recorded time / In two')).to.deep.equal([3])

    expect(added('Teams / Last')).to.deep.equal([2, 1])
    expect(added('Teams / Of them')).to.deep.equal([1])
    expect(added('Teams / In two')).to.deep.equal([2])

    expect(added('Contributors / Projects')).to.deep.equal([2, 1])
    expect(added('Contributors / Owners')).to.deep.equal([2, 1])
    expect(added('Contributors / Of those')).to.deep.equal([1, 1])

    expect(added('Premium / Accounts')).to.deep.equal([1])

    expect(added('Agent runs / Runs')).to.deep.equal([2, 1])
    expect(added('Agent runs / Accounts')).to.deep.equal([1, 1])
    expect(added('Agent runs / All time')).to.deep.equal([3, 2])

    // Accounts, then admin, exclusion file, demo seed, team or test address.
    expect(added('Left out of every number / Accounts')).to.deep.equal([
      3, 1, 1, 0, 1,
    ])
    expect(after['Left out of every number / Addresses']).to.deep.equal([2, 1])

    // Counts only: nobody's address, email or id.
    for (const account of [premiumOwner, first, admin, listed]) {
      expect(output).not.to.contain(account.id)
      expect(output.toLowerCase()).not.to.contain(account.address.toLowerCase())
    }
    expect(output.toLowerCase()).not.to.contain(listedEmail)
    expect(output).not.to.contain('#excluded')
    expect(output).to.contain('this run did not read')
  }

  @test()
  namesTheDemoSeedWallets() {
    // DEMO_KEYS in src/scripts/seed-demo-data.ts.
    const keys = ['11', '22', '33'].map((byte) => `0x${byte.repeat(32)}`)
    const script = readFileSync(SCRIPT, 'utf8')

    for (const key of keys) {
      const { address } = web3.eth.accounts.privateKeyToAccount(key)

      expect(script).to.contain(`'${address.toLowerCase()}'`)
    }
  }

  @test()
  writesNothing() {
    const sql = readFileSync(SCRIPT, 'utf8')
      .split("<<'SQL'")
      .slice(1)
      .map((block) => block.split('\nSQL\n')[0])

    expect(sql).to.have.length(2)

    for (const block of sql) {
      const statements = block
        .split('\n')
        .map((row) => row.split('--')[0])
        .join('\n')
        .split(';')
        .map((statement) => statement.trim())
        .filter(Boolean)

      expect(statements).to.have.length(3)
      expect(statements[0]).to.equal(
        'BEGIN TRANSACTION READ ONLY, ISOLATION LEVEL REPEATABLE READ',
      )
      expect(statements[1]).to.match(/^WITH /)
      expect(statements[1]).not.to.match(
        /\b(insert|update|delete|truncate|alter|drop|create|grant|copy|call|do|set|lock|nextval|setval)\b/i,
      )
      expect(statements[2]).to.equal('ROLLBACK')
    }
  }

  /** The script's output for the test week, read from this test's database. */
  private run(exclude: string): string {
    const { host, port, username, password, database } =
      this.parameters.database
    const environment = join(this.folder, 'env')

    writeFileSync(
      environment,
      [
        `APP_DB_HOST=${host}`,
        `APP_DB_PORT=${port}`,
        `APP_DB_USERNAME="${username}"`,
        `APP_DB_PASSWORD='${password}'`,
        `APP_DB_NAME=${database} # the test database`,
      ].join('\n'),
    )

    return execFileSync(
      'bash',
      [SCRIPT, '--env', environment, '--exclude', exclude, '--as-of', AS_OF],
      { encoding: 'utf8' },
    )
  }

  /**
   * Each line's counts, keyed by its section's first word or two and how the
   * line starts. The "7" of "7 days" is wording, not a count.
   */
  private static numbers(output: string): Numbers {
    const numbers: Numbers = {}
    let section = ''

    for (const line of output.split('\n').slice(1)) {
      if (!line.startsWith('  ')) {
        section = line.split(/[,:]/)[0]
        continue
      }

      const counts = (line.split('7 days').join('').match(/\d+/g) ?? []).map(
        Number,
      )
      const start = line.trim().split(/\d+/).join('#')

      for (let length = 1; length <= start.length; length++) {
        numbers[`${section} / ${start.slice(0, length)}`] ??= counts
      }
    }

    return numbers
  }

  private async account(
    createdAt: string,
    change: Partial<Pick<User, 'address' | 'email' | 'premium' | 'roles'>> = {},
  ): Promise<User> {
    const user = new User()

    user.address = web3.eth.accounts.create().address
    user.email = `${randomUUID()}@mail.dev`
    user.roles = [EUserRole.ROLE_USER]
    user.tz = 'UTC'
    Object.assign(user, change)

    const saved = await runPromise(this.users.saveSingle(user))

    await this.conn.query(`UPDATE "user" SET "createdAt" = $1 WHERE id = $2`, [
      createdAt,
      saved.id,
    ])

    return saved
  }

  private async project(owner: User, workers: string[]): Promise<Project> {
    const project = await this.projects.create(owner, EProjectState.ACTIVE)

    await this.conn
      .getRepository(Project)
      .update(project.id, { workerAddresses: workers })

    return project
  }

  private async entry(
    project: Project,
    author: User,
    from: string,
    { hidden = false } = {},
  ): Promise<void> {
    const entry = await this.times.create(
      project,
      new Date(from),
      new Date(new Date(from).getTime() + 10 * 60 * 1000),
      author,
    )

    if (hidden) await this.conn.getRepository(Time).softDelete(entry.id)
  }

  private async agentRun(
    project: Project,
    author: User,
    from: string,
  ): Promise<void> {
    const to = new Date(new Date(from).getTime() + 60 * 1000).toISOString()

    await this.conn.getRepository(TimeAgent).save({
      runKey: randomUUID().split('-').join(''),
      userId: author.id,
      projectId: project.id,
      agentId: randomUUID(),
      product: 'claude-code',
      status: 'completed',
      surface: 'cli',
      sourceInstanceId: randomUUID(),
      sourceSessionId: 'weekly-numbers',
      sourceRunId: randomUUID(),
      sourceAgentId: 'root',
      fromAt: new Date(from),
      toAt: new Date(to),
      prompt: null,
      segments: [
        {
          state: 'running',
          fromAt: from,
          toAt: to,
          evidence: 'weekly-numbers',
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
  }
}
