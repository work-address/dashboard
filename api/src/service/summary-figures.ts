import { inject, injectable } from 'inversify'

import { User } from '@/entity/user'
import { ISharedFigures } from '@/model/shared-report'
import {
  ISummaryAgent,
  ISummaryFigures,
  ISummaryPeriod,
  ISummaryPerson,
  ISummaryProject,
} from '@/model/summary-email'
import { ProjectRepository } from '@/repository/project-repository'
import { runPromise } from '@/service/effect-bridge'
import { StatisticsManager } from '@/service/statistics-manager'
import { SummaryPeriod } from '@/service/summary-period'

/**
 * The figures of a summary email (docs/summary-emails.md, "What is in it"):
 * the time tracked on the projects an owner owns over a closed period.
 */
@injectable()
export class SummaryFigures {
  @inject('ProjectRepository') protected projects: ProjectRepository
  @inject('StatisticsManager') protected statistics: StatisticsManager

  /**
   * An owner's figures for a period, read as a shared report's are: in the
   * owner's own scope, on the days of the period's time zone, after the
   * history a plan hides has been hidden. Only the projects the owner owns
   * count, closed ones included; their own time on someone else's project
   * does not. People are named as the Dashboard names them to the owner.
   */
  public async read(
    owner: User,
    period: ISummaryPeriod,
  ): Promise<ISummaryFigures> {
    const projectIds = await runPromise(this.projects.findOwnedIds(owner))
    const scope = projectIds.length
      ? await this.statistics.remainingScope(
          { ...SummaryPeriod.span(period), projectIds },
          owner,
        )
      : null

    if (!scope) return SummaryFigures.shape(SummaryFigures.NOTHING)

    return SummaryFigures.shape(
      await this.statistics.sharedFigures(scope, false, 'reader'),
    )
  }

  private static readonly NOTHING: ISharedFigures = {
    projects: [],
    people: [],
    agents: [],
    daily: [],
    agentsDaily: [],
  }

  /**
   * The rows a shared report reads, as a summary lists them: projects with
   * time, most people's time first; the people on each by name; each
   * person's agents beneath them. Someone whose agents have time and who
   * tracked none is listed with no figure of their own.
   */
  public static shape(rows: ISharedFigures): ISummaryFigures {
    const personNames = new Map(rows.people.map(({ id, name }) => [id, name]))
    const agentNames = new Map(
      rows.agents.map(({ id, name, userId }) => [`${userId}/${id}`, name]),
    )
    const byProject = new Map<
      string,
      {
        peopleSeconds: number
        people: Map<string, number>
        agents: Map<string, ISummaryAgent & { userId: string }>
      }
    >()
    const of = (projectId: string) => {
      const project = byProject.get(projectId) ?? {
        peopleSeconds: 0,
        people: new Map(),
        agents: new Map(),
      }

      byProject.set(projectId, project)

      return project
    }

    for (const { projectId, userId, trackedSeconds } of rows.daily) {
      const project = of(projectId)

      project.peopleSeconds += trackedSeconds
      if (userId) {
        project.people.set(
          userId,
          (project.people.get(userId) ?? 0) + trackedSeconds,
        )
      }
    }

    for (const {
      projectId,
      userId,
      agentId,
      workedSeconds,
    } of rows.agentsDaily) {
      const key = `${userId}/${agentId}`
      const agents = of(projectId).agents
      const agent = agents.get(key) ?? {
        id: agentId,
        name: agentNames.get(key) ?? '',
        seconds: 0,
        userId,
      }

      agent.seconds += workedSeconds
      agents.set(key, agent)
    }

    const projects = rows.projects
      .flatMap(({ id, title }): ISummaryProject[] => {
        const project = byProject.get(id)

        if (!project) return []

        const agents = [...project.agents.values()].filter(
          (agent) => agent.seconds > 0,
        )
        const agentsSeconds = agents.reduce(
          (total, agent) => total + agent.seconds,
          0,
        )

        if (project.peopleSeconds <= 0 && agentsSeconds <= 0) return []

        const people = [
          ...new Set([
            ...project.people.keys(),
            ...agents.map((agent) => agent.userId),
          ]),
        ]
          .map(
            (personId): ISummaryPerson => ({
              id: personId,
              name: personNames.get(personId) ?? '',
              seconds: project.people.get(personId) ?? null,
              agents: agents
                .filter((agent) => agent.userId === personId)
                .map(({ id: agentId, name, seconds }) => ({
                  id: agentId,
                  name,
                  seconds,
                }))
                .sort(SummaryFigures.byName),
            }),
          )
          .sort(SummaryFigures.byName)

        return [
          {
            id,
            title,
            peopleSeconds: project.peopleSeconds,
            agentsSeconds,
            people,
          },
        ]
      })
      .sort(
        (a, b) =>
          b.peopleSeconds - a.peopleSeconds ||
          a.title.localeCompare(b.title) ||
          a.id.localeCompare(b.id),
      )

    return {
      peopleSeconds: projects.reduce(
        (total, project) => total + project.peopleSeconds,
        0,
      ),
      agentsSeconds: projects.reduce(
        (total, project) => total + project.agentsSeconds,
        0,
      ),
      projects,
    }
  }

  /**
   * By name, the nameless after the named, and by id between two of one name,
   * so the order never moves.
   */
  private static byName(
    a: { name: string; id: string },
    b: { name: string; id: string },
  ): number {
    return (
      Number(!a.name) - Number(!b.name) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id)
    )
  }
}
