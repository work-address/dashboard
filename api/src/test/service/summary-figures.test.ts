import { suite, test } from '@testdeck/mocha'
import { expect } from 'chai'

import { ISharedFigures } from '@/model/shared-report'
import { SummaryFigures } from '@/service/summary-figures'

const MIN = 60
const HOUR = 3600

const DAY = '2026-12-01'

/** The record's own sample (docs/summary-emails.md, "The emails"), as rows. */
const SAMPLE: ISharedFigures = {
  projects: [
    { id: 'mobile', title: 'Mobile app' },
    { id: 'web', title: 'Website redesign' },
  ],
  people: [
    { id: 'ana', name: 'Ana Lima' },
    { id: 'ben', name: 'Ben Ode' },
  ],
  agents: [
    { id: 'claude', name: 'Claude Code', userId: 'ana' },
    { id: 'codex', name: 'Codex', userId: 'ben' },
  ],
  daily: [
    {
      day: DAY,
      projectId: 'mobile',
      userId: 'ana',
      trackedSeconds: 5 * HOUR + 10 * MIN,
    },
    {
      day: DAY,
      projectId: 'web',
      userId: 'ana',
      trackedSeconds: 5 * HOUR + 40 * MIN,
    },
    {
      day: DAY,
      projectId: 'web',
      userId: 'ben',
      trackedSeconds: 3 * HOUR + 30 * MIN,
    },
  ],
  agentsDaily: [
    {
      day: DAY,
      projectId: 'web',
      userId: 'ana',
      agentId: 'claude',
      workedSeconds: 2 * HOUR + 15 * MIN,
    },
    {
      day: DAY,
      projectId: 'web',
      userId: 'ben',
      agentId: 'codex',
      workedSeconds: 50 * MIN,
    },
  ],
}

/**
 * What a summary email lists (docs/summary-emails.md, "What is in it"), from
 * the rows a shared report reads: two totals at every level, projects by
 * people's time, people by name, each person's agents beneath them.
 */
@suite()
export class SummaryFiguresTest {
  @test()
  theRecordsSampleReadsAsItIsWritten() {
    expect(SummaryFigures.shape(SAMPLE)).to.deep.equal({
      peopleSeconds: 14 * HOUR + 20 * MIN,
      agentsSeconds: 3 * HOUR + 5 * MIN,
      projects: [
        {
          id: 'web',
          title: 'Website redesign',
          peopleSeconds: 9 * HOUR + 10 * MIN,
          agentsSeconds: 3 * HOUR + 5 * MIN,
          people: [
            {
              id: 'ana',
              name: 'Ana Lima',
              seconds: 5 * HOUR + 40 * MIN,
              agents: [
                {
                  id: 'claude',
                  name: 'Claude Code',
                  seconds: 2 * HOUR + 15 * MIN,
                },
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
          id: 'mobile',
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
    })
  }

  @test()
  projectsGoByPeoplesTimeAndPeopleByNameNeverByTime() {
    const figures = SummaryFigures.shape({
      projects: [
        { id: 'p-agents', title: 'Agents only' },
        { id: 'p-idle', title: 'Idle' },
        { id: 'p-small', title: 'Small' },
        { id: 'p-tie-b', title: 'Tie B' },
        { id: 'p-tie-a', title: 'Tie A' },
        { id: 'p-large', title: 'Large' },
      ],
      people: [
        { id: 'zoe', name: 'Zoe' },
        { id: 'adam', name: 'Adam' },
        // Nameless, so the Dashboard's naming gave her address.
        { id: 'eve', name: '0xE5e0000000000000000000000000000000000001' },
      ],
      agents: [{ id: 'bot', name: 'Bot', userId: 'zoe' }],
      daily: [
        // Two days of one period add up.
        { day: DAY, projectId: 'p-large', userId: 'zoe', trackedSeconds: HOUR },
        {
          day: '2026-12-02',
          projectId: 'p-large',
          userId: 'zoe',
          trackedSeconds: 4 * HOUR,
        },
        { day: DAY, projectId: 'p-large', userId: 'adam', trackedSeconds: MIN },
        { day: DAY, projectId: 'p-large', userId: 'eve', trackedSeconds: HOUR },
        { day: DAY, projectId: 'p-small', userId: 'adam', trackedSeconds: MIN },
        {
          day: DAY,
          projectId: 'p-tie-b',
          userId: 'adam',
          trackedSeconds: HOUR,
        },
        {
          day: DAY,
          projectId: 'p-tie-a',
          userId: 'adam',
          trackedSeconds: HOUR,
        },
      ],
      agentsDaily: [
        {
          day: DAY,
          projectId: 'p-agents',
          userId: 'zoe',
          agentId: 'bot',
          workedSeconds: 9 * HOUR,
        },
      ],
    })

    // Agent time alone counts as tracked, and never lifts a project's place.
    expect(figures.projects.map((project) => project.id)).to.deep.equal([
      'p-large',
      'p-tie-a',
      'p-tie-b',
      'p-small',
      'p-agents',
    ])
    expect(
      figures.projects[0].people.map(({ name, seconds }) => [name, seconds]),
    ).to.deep.equal([
      ['0xE5e0000000000000000000000000000000000001', HOUR],
      ['Adam', MIN],
      ['Zoe', 5 * HOUR],
    ])
    expect(figures).to.include({
      peopleSeconds: 8 * HOUR + 2 * MIN,
      agentsSeconds: 9 * HOUR,
    })
  }

  @test()
  someoneWhoseAgentsWorkedAndWhoTrackedNothingHasNoFigureOfTheirOwn() {
    const figures = SummaryFigures.shape({
      projects: [
        { id: 'one', title: 'One' },
        { id: 'two', title: 'Two' },
      ],
      people: [
        { id: 'ana', name: 'Ana' },
        { id: 'ben', name: 'Ben' },
      ],
      agents: [
        { id: 'zed', name: 'Zed', userId: 'ben' },
        { id: 'codex', name: 'Codex', userId: 'ben' },
        // Off its person's list, so it has no name left.
        { id: 'gone', name: '', userId: 'ben' },
      ],
      daily: [
        { day: DAY, projectId: 'one', userId: 'ana', trackedSeconds: HOUR },
        { day: DAY, projectId: 'two', userId: 'ben', trackedSeconds: 2 * HOUR },
      ],
      agentsDaily: [
        {
          day: DAY,
          projectId: 'one',
          userId: 'ben',
          agentId: 'zed',
          workedSeconds: 30 * MIN,
        },
        {
          day: DAY,
          projectId: 'one',
          userId: 'ben',
          agentId: 'codex',
          workedSeconds: 20 * MIN,
        },
        {
          day: DAY,
          projectId: 'one',
          userId: 'ben',
          agentId: 'gone',
          workedSeconds: 10 * MIN,
        },
        {
          day: DAY,
          projectId: 'two',
          userId: 'ben',
          agentId: 'codex',
          workedSeconds: 5 * MIN,
        },
      ],
    })
    const [two, one] = figures.projects

    expect(one).to.deep.equal({
      id: 'one',
      title: 'One',
      peopleSeconds: HOUR,
      agentsSeconds: HOUR,
      people: [
        { id: 'ana', name: 'Ana', seconds: HOUR, agents: [] },
        {
          id: 'ben',
          name: 'Ben',
          seconds: null,
          // By name, with the one that has none after those that do.
          agents: [
            { id: 'codex', name: 'Codex', seconds: 20 * MIN },
            { id: 'zed', name: 'Zed', seconds: 30 * MIN },
            { id: 'gone', name: '', seconds: 10 * MIN },
          ],
        },
      ],
    })
    // An agent's time stays on the project it worked on.
    expect(two.people).to.deep.equal([
      {
        id: 'ben',
        name: 'Ben',
        seconds: 2 * HOUR,
        agents: [{ id: 'codex', name: 'Codex', seconds: 5 * MIN }],
      },
    ])
    expect(figures).to.include({
      peopleSeconds: 3 * HOUR,
      agentsSeconds: HOUR + 5 * MIN,
    })
  }

  @test()
  aPeriodWithNothingTrackedHasNoProjects() {
    expect(
      SummaryFigures.shape({
        projects: [{ id: 'one', title: 'One' }],
        people: [],
        agents: [],
        daily: [],
        agentsDaily: [],
      }),
    ).to.deep.equal({ peopleSeconds: 0, agentsSeconds: 0, projects: [] })
  }
}
