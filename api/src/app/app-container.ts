import { AgentRepository } from '@/repository/agent-repository'
import { TeamRepository } from '@/repository/team-repository'
import { TeamManager } from '@/service/team-manager'
import { AgentRunRecord } from '@/service/agent-run-record'
import { Container } from 'inversify'
import { UserSettingsManager } from '@/service/user-settings-manager'
import { StatisticsManager } from '@/service/statistics-manager'
import { KeptHistory } from '@/service/kept-history'
import { ProjectTotals } from '@/service/project-totals'
import { StatisticsRepository } from '@/repository/statistics-repository'
import { SharedReportRepository } from '@/repository/shared-report-repository'
import { SharedReportLimit } from '@/service/shared-report-limit'
import { SharedReportManager } from '@/service/shared-report-manager'
import { SummaryEmailManager } from '@/service/summary-email-manager'
import { SummaryConfirmLimit } from '@/service/summary-confirm-limit'
import { SummaryFigures } from '@/service/summary-figures'
import { SummaryLinks } from '@/service/summary-links'
import { SummaryMailBudget } from '@/service/summary-mail-budget'
import { SummarySender } from '@/service/summary-sender'
import { SummaryEmailRecordRepository } from '@/repository/summary-email-record-repository'
import { SummaryTestLimit } from '@/service/summary-test-limit'

import { IConfigParameters } from '@/model/config'

import { Http } from '@/service/http'
import { OpenApi } from '@/service/open-api'
import { Signer } from '@/service/auth/signer'
import { RedisClient } from '@/service/redis-client'
import { UserFixture } from '@/test/fixture/user-fixture'
import { UserRepository } from '@/repository/user-repository'
import { Filter } from '@/service/filter'
import { Entitlement } from '@/service/entitlement'
import { ProjectAccess } from '@/service/project-access'
import { InvoiceRecord } from '@/service/invoice-record'
import { EntitlementSignature } from '@/service/entitlement-signature'
import { WorkerSeats } from '@/service/worker-seats'
import { Plan } from '@/service/plan'
import { PlanChange } from '@/service/plan-change'
import { Collaborators } from '@/service/collaborators'
import { UserManager } from '@/service/user-manager'
import { AdminUserManager } from '@/service/admin-user-manager'
import { Mailer } from '@/service/mailer'
import { IMailTransport } from '@/model/mail'
import { SmtpTransport } from '@/service/smtp-transport'
import { MailOutbox } from '@/test/fixture/mail-outbox'
import { Faker } from '@/service/faker'
import { Authenticator } from '@/service/auth/authenticator'
import { ProjectRepository } from '@/repository/project-repository'
import { ProjectStatisticsRepository } from '@/repository/project-statistics-repository'
import { ProjectManager } from '@/service/project-manager'
import { ProjectStatisticsManager } from '@/service/project-statistics-manager'
import { TimeFixture } from '@/test/fixture/time-fixture'
import { InvoiceFixture } from '@/test/fixture/invoice-fixture'
import { TimeRepository } from '@/repository/time-repository'
import { InvoiceRepository } from '@/repository/invoice-repository'
import { TimeManager } from '@/service/time-manager'
import { InvoiceManager } from '@/service/invoice-manager'
import { AuthenticatorTimeTracker } from '@/service/auth/authenticator-time-tracker'
import { GoogleAuthProvider } from '@/service/auth/google-auth-provider'
import { ConnectedWallet } from '@/service/connected-wallet'
import { ImageResizer } from '@/service/image-resizer'
import { ProjectFixture } from '@/test/fixture/project-fixture'
import { WinstonClient } from '@/service/winston-client'
import { Logger } from '@/service/logger'
import { ILogger } from '@/model/logging'

export class AppContainer {
  private static container: Container

  public static getContainer(): Container {
    return AppContainer.container
  }

  /**
   * What takes mail off the server's hands: a mail server over SMTP, and in
   * tests an outbox that sends nothing and keeps what it is handed.
   */
  public static mailTransport(env: string): new () => IMailTransport {
    return env === 'test' ? MailOutbox : SmtpTransport
  }

  public static build(parameters: IConfigParameters, env: string) {
    if (AppContainer.container) {
      return AppContainer.getContainer()
    }

    const container = new Container()

    container.bind<string>('env').toConstantValue(env)
    container.bind<IConfigParameters>('parameters').toConstantValue(parameters)
    container.bind<Http>('Http').to(Http)
    container.bind<OpenApi>('OpenApi').to(OpenApi)

    container.bind<StatisticsManager>('StatisticsManager').to(StatisticsManager)
    container.bind<KeptHistory>('KeptHistory').to(KeptHistory)
    container.bind<ProjectTotals>('ProjectTotals').to(ProjectTotals)
    container
      .bind<StatisticsRepository>('StatisticsRepository')
      .to(StatisticsRepository)

    container
      .bind<SharedReportRepository>('SharedReportRepository')
      .to(SharedReportRepository)
    container
      .bind<SharedReportManager>('SharedReportManager')
      .to(SharedReportManager)
    // One allowance per address for the whole process, not one per request.
    container
      .bind<SharedReportLimit>('SharedReportLimit')
      .to(SharedReportLimit)
      .inSingletonScope()

    container
      .bind<UserSettingsManager>('UserSettingsManager')
      .to(UserSettingsManager)

    container.bind<SummaryFigures>('SummaryFigures').to(SummaryFigures)
    container.bind<SummaryLinks>('SummaryLinks').to(SummaryLinks)
    container.bind<SummaryMailBudget>('SummaryMailBudget').to(SummaryMailBudget)
    // One allowance per address for the links that need no sign-in, apart
    // from the shared reports' own.
    container
      .bind<SharedReportLimit>('SummaryLinkLimit')
      .to(SharedReportLimit)
      .inSingletonScope()
    container
      .bind<SummaryEmailManager>('SummaryEmailManager')
      .to(SummaryEmailManager)
    container
      .bind<SummaryEmailRecordRepository>('SummaryEmailRecordRepository')
      .to(SummaryEmailRecordRepository)
    container.bind<SummarySender>('SummarySender').to(SummarySender)
    // One minute per account for the whole process, not one per request.
    container
      .bind<SummaryTestLimit>('SummaryTestLimit')
      .to(SummaryTestLimit)
      .inSingletonScope()

    container
      .bind<SummaryConfirmLimit>('SummaryConfirmLimit')
      .to(SummaryConfirmLimit)
      .inSingletonScope()

    container.bind<AgentRepository>('AgentRepository').to(AgentRepository)
    container.bind<TeamRepository>('TeamRepository').to(TeamRepository)
    container.bind<TeamManager>('TeamManager').to(TeamManager)
    container.bind<AgentRunRecord>('AgentRunRecord').to(AgentRunRecord)

    // Repositories
    container.bind<UserRepository>('UserRepository').to(UserRepository)
    container.bind<ProjectRepository>('ProjectRepository').to(ProjectRepository)
    container
      .bind<ProjectStatisticsRepository>('ProjectStatisticsRepository')
      .to(ProjectStatisticsRepository)
    container.bind<TimeRepository>('TimeRepository').to(TimeRepository)
    container.bind<InvoiceRepository>('InvoiceRepository').to(InvoiceRepository)

    // Services
    container
      .bind<WinstonClient>('WinstonClient')
      .toDynamicValue(() => new WinstonClient(env, parameters))
      .inSingletonScope()
    container.bind<ILogger>('ILogger').to(Logger).inSingletonScope()
    container.bind<Signer>('Signer').to(Signer)
    container.bind<Authenticator>('Authenticator').to(Authenticator)
    container
      .bind<AuthenticatorTimeTracker>('AuthenticatorTimeTracker')
      .to(AuthenticatorTimeTracker)
    container.bind<RedisClient>('RedisClient').to(RedisClient)
    container.bind<Filter>('Filter').to(Filter)
    container.bind<Entitlement>('Entitlement').to(Entitlement)
    container.bind<ProjectAccess>('ProjectAccess').to(ProjectAccess)
    container.bind<WorkerSeats>('WorkerSeats').to(WorkerSeats)
    container.bind<Plan>('Plan').to(Plan)
    container.bind<PlanChange>('PlanChange').to(PlanChange)
    container.bind<Collaborators>('Collaborators').to(Collaborators)
    container
      .bind<EntitlementSignature>('EntitlementSignature')
      .to(EntitlementSignature)
    container.bind<UserManager>('UserManager').to(UserManager)
    container.bind<AdminUserManager>('AdminUserManager').to(AdminUserManager)
    container.bind<TimeManager>('TimeManager').to(TimeManager)
    container.bind<InvoiceManager>('InvoiceManager').to(InvoiceManager)
    container.bind<Mailer>('Mailer').to(Mailer)
    container
      .bind<IMailTransport>('MailTransport')
      .to(AppContainer.mailTransport(env))
      .inSingletonScope()
    container.bind<ImageResizer>('ImageResizer').to(ImageResizer)
    container.bind<ProjectManager>('ProjectManager').to(ProjectManager)
    container.bind<InvoiceRecord>('InvoiceRecord').to(InvoiceRecord)
    container
      .bind<ProjectStatisticsManager>('ProjectStatisticsManager')
      .to(ProjectStatisticsManager)
    container
      .bind<GoogleAuthProvider>('GoogleAuthProvider')
      .to(GoogleAuthProvider)
      .inSingletonScope()
    container.bind<ConnectedWallet>('ConnectedWallet').to(ConnectedWallet)
    container.bind<Faker>('Faker').to(Faker)

    // Fixture
    container.bind<UserFixture>('UserFixture').to(UserFixture)
    container.bind<ProjectFixture>('ProjectFixture').to(ProjectFixture)
    container.bind<InvoiceFixture>('InvoiceFixture').to(InvoiceFixture)
    container.bind<TimeFixture>('TimeFixture').to(TimeFixture)

    AppContainer.container = container

    return container
  }
}
