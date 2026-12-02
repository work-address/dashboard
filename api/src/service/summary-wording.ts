import {
  ISummaryPeriod,
  SummaryKind,
  SummaryLanguage,
} from '@/model/summary-email'

/**
 * The words of a summary email in one language. `{{name}}` marks where a
 * value goes. The four translations were written by a model and not reviewed
 * by a native reader, as the dashboard's are (docs/summary-emails.md, "The
 * server").
 *
 * The wording rules of the product hold here: the text says "time on your
 * projects", and never "activity", "monitoring" or "performance".
 */
export interface ISummaryWording {
  /** The locale dates and times are told in. */
  locale: string
  /** The dashboard's `common.duration.*`, word for word. */
  duration: { hoursAndMinutes: string; hoursOnly: string; minutesOnly: string }
  /** Each kind's name, as its checkbox on the tab is labelled. */
  title: Record<SummaryKind, string>
  /**
   * A week within one month: `{{first}}` and `{{last}}` are its two ends
   * with their months, `{{firstDay}}` and `{{lastDay}}` their numbers alone.
   */
  weekInMonth: string
  /** A week that runs over a month's end: `{{first}}` and `{{last}}`. */
  weekOverMonths: string
  /** `{{title}}` and `{{period}}`. */
  subject: string
  people: string
  agents: string
  /** A project's agent time beside its people's: `{{time}}`. */
  projectAgents: string
  /** `{{people}}`, `{{agents}}` and `{{projects}}`. */
  preview: string
  /** How many projects, for the preview: `{{count}}`. */
  onProjects: { one: string; other: string }
  previewNothing: string
  /** A test email about a day with no time on it. */
  nothingTracked: string
  openDashboard: string
  /** `{{time}}`, `{{date}}` and `{{timeZone}}`. */
  readAt: string
  since: string
  testNote: string
  /** Why a ticked summary came: `{{title}}` is the checkbox's label. */
  tickedNote: string
  /** The link that stops each kind, said as what it does. */
  stop: Record<SummaryKind, string>
  emailSettings: string
  /** An agent that is off its person's list: the dashboard's `agents.charts.unnamed`. */
  removedAgent: string
  /** The email that confirms a wallet account's profile email. */
  confirm: {
    subject: string
    title: string
    /** Which account asked: `{{account}}`. */
    asked: string
    button: string
    once: string
    ignore: string
  }
}

const WORDING: Record<SummaryLanguage, ISummaryWording> = {
  en: {
    locale: 'en-US',
    duration: {
      hoursAndMinutes: '{{hours}} hr {{minutes}} min',
      hoursOnly: '{{hours}} hr',
      minutesOnly: '{{minutes}} min',
    },
    title: {
      daily: 'Daily summary',
      weekly: 'Weekly summary',
      monthly: 'Monthly summary',
    },
    weekInMonth: '{{first}} to {{lastDay}}',
    weekOverMonths: '{{first}} to {{last}}',
    subject: '{{title}}: {{period}}',
    people: 'People',
    agents: 'Agents',
    projectAgents: 'agents {{time}}',
    preview: 'People {{people}}, agents {{agents}}, {{projects}}',
    onProjects: {
      one: 'on {{count}} project',
      other: 'on {{count}} projects',
    },
    previewNothing: 'No time tracked on your projects',
    nothingTracked: 'No time was tracked on your projects that day.',
    openDashboard: 'Open the Dashboard',
    readAt: 'Read at {{time}} on {{date}}, {{timeZone}} time.',
    since: 'The Dashboard has anything recorded since.',
    testNote:
      'This is a test email. You asked for it with “Send a test email” in your Work Address settings.',
    tickedNote:
      'You get this because “{{title}}” is ticked in your Work Address settings.',
    stop: {
      daily: 'Stop the daily summary',
      weekly: 'Stop the weekly summary',
      monthly: 'Stop the monthly summary',
    },
    emailSettings: 'Email settings',
    removedAgent: 'Removed agent',
    confirm: {
      subject: 'Confirm your email for Work Address summaries',
      title: 'Confirm your email',
      asked:
        'The Work Address account {{account}} asked to get its email summaries at this address.',
      button: 'Confirm this address',
      once: 'The link works once, for 24 hours.',
      ignore:
        'If you did not ask for this, ignore this email and nothing will be sent.',
    },
  },
  es: {
    locale: 'es',
    duration: {
      hoursAndMinutes: '{{hours}} h {{minutes}} min',
      hoursOnly: '{{hours}} h',
      minutesOnly: '{{minutes}} min',
    },
    title: {
      daily: 'Resumen diario',
      weekly: 'Resumen semanal',
      monthly: 'Resumen mensual',
    },
    weekInMonth: '{{firstDay}} al {{last}}',
    weekOverMonths: '{{first}} al {{last}}',
    subject: '{{title}}: {{period}}',
    people: 'Personas',
    agents: 'Agentes',
    projectAgents: 'agentes {{time}}',
    preview: 'Personas {{people}}, agentes {{agents}}, {{projects}}',
    onProjects: {
      one: 'en {{count}} proyecto',
      other: 'en {{count}} proyectos',
    },
    previewNothing: 'Sin tiempo registrado en tus proyectos',
    nothingTracked: 'Ese día no se registró tiempo en tus proyectos.',
    openDashboard: 'Abrir el Panel',
    readAt: 'Leído el {{date}}, {{time}}, hora de {{timeZone}}.',
    since: 'El Panel tiene todo lo registrado desde entonces.',
    testNote:
      'Este es un correo de prueba. Lo pediste con «Enviar un correo de prueba» en tus ajustes de Work Address.',
    tickedNote:
      'Recibes este correo porque «{{title}}» está marcado en tus ajustes de Work Address.',
    stop: {
      daily: 'Dejar de recibir el resumen diario',
      weekly: 'Dejar de recibir el resumen semanal',
      monthly: 'Dejar de recibir el resumen mensual',
    },
    emailSettings: 'Ajustes de correo',
    removedAgent: 'Agente eliminado',
    confirm: {
      subject: 'Confirma tu correo para los resúmenes de Work Address',
      title: 'Confirma tu correo',
      asked:
        'La cuenta de Work Address {{account}} pidió recibir sus resúmenes por correo en esta dirección.',
      button: 'Confirmar esta dirección',
      once: 'El enlace funciona una sola vez, durante 24 horas.',
      ignore: 'Si no lo pediste, ignora este correo y no se enviará nada.',
    },
  },
  ja: {
    locale: 'ja',
    duration: {
      hoursAndMinutes: '{{hours}}時間{{minutes}}分',
      hoursOnly: '{{hours}}時間',
      minutesOnly: '{{minutes}}分',
    },
    title: {
      daily: '日次サマリー',
      weekly: '週次サマリー',
      monthly: '月次サマリー',
    },
    weekInMonth: '{{first}}～{{lastDay}}日',
    weekOverMonths: '{{first}}～{{last}}',
    subject: '{{title}}：{{period}}',
    people: 'メンバー',
    agents: 'エージェント',
    projectAgents: 'エージェント {{time}}',
    preview: 'メンバー {{people}}、エージェント {{agents}}、{{projects}}',
    onProjects: {
      one: '{{count}}件のプロジェクト',
      other: '{{count}}件のプロジェクト',
    },
    previewNothing: 'プロジェクトで記録された時間はありません',
    nothingTracked:
      'この日、あなたのプロジェクトで記録された時間はありません。',
    openDashboard: 'ダッシュボードを開く',
    readAt: '{{date}} {{time}}（{{timeZone}} 時間）時点の集計です。',
    since: 'それ以降の記録はダッシュボードで確認できます。',
    testNote:
      'これはテストメールです。Work Address の設定で「テストメールを送信」を押したため送信されました。',
    tickedNote:
      'Work Address の設定で「{{title}}」にチェックが入っているため、このメールをお送りしています。',
    stop: {
      daily: '日次サマリーを停止する',
      weekly: '週次サマリーを停止する',
      monthly: '月次サマリーを停止する',
    },
    emailSettings: 'メール設定',
    removedAgent: '削除されたエージェント',
    confirm: {
      subject: 'Work Address のサマリー用メールアドレスの確認',
      title: 'メールアドレスの確認',
      asked:
        'Work Address のアカウント {{account}} が、このアドレスでメールサマリーを受け取るよう申請しました。',
      button: 'このアドレスを確認する',
      once: 'このリンクは 24 時間以内に 1 回だけ使えます。',
      ignore:
        '心当たりがない場合は、このメールを無視してください。何も送信されません。',
    },
  },
  ru: {
    locale: 'ru',
    duration: {
      hoursAndMinutes: '{{hours}} ч {{minutes}} мин',
      hoursOnly: '{{hours}} ч',
      minutesOnly: '{{minutes}} мин',
    },
    title: {
      daily: 'Ежедневная сводка',
      weekly: 'Еженедельная сводка',
      monthly: 'Ежемесячная сводка',
    },
    weekInMonth: '{{firstDay}}–{{last}}',
    weekOverMonths: '{{first}} – {{last}}',
    subject: '{{title}}: {{period}}',
    people: 'Люди',
    agents: 'Агенты',
    projectAgents: 'агенты {{time}}',
    preview: 'Люди {{people}}, агенты {{agents}}, {{projects}}',
    onProjects: {
      one: 'в {{count}} проекте',
      other: 'в {{count}} проектах',
    },
    previewNothing: 'В ваших проектах время не учитывалось',
    nothingTracked: 'В этот день в ваших проектах время не учитывалось.',
    openDashboard: 'Открыть Панель',
    readAt: 'Получено в {{time}} {{date}} по времени {{timeZone}}.',
    since: 'Всё, что записано позже, есть на Панели.',
    testNote:
      'Это тестовое письмо. Вы запросили его кнопкой «Отправить тестовое письмо» в настройках Work Address.',
    tickedNote:
      'Вы получаете это письмо, потому что в настройках Work Address отмечена «{{title}}».',
    stop: {
      daily: 'Отключить ежедневную сводку',
      weekly: 'Отключить еженедельную сводку',
      monthly: 'Отключить ежемесячную сводку',
    },
    emailSettings: 'Настройки писем',
    removedAgent: 'Удалённый агент',
    confirm: {
      subject: 'Подтвердите почту для сводок Work Address',
      title: 'Подтвердите почту',
      asked:
        'Аккаунт Work Address {{account}} запросил отправку сводок на этот адрес.',
      button: 'Подтвердить этот адрес',
      once: 'Ссылка работает один раз, в течение 24 часов.',
      ignore:
        'Если вы этого не запрашивали, проигнорируйте это письмо, и ничего отправляться не будет.',
    },
  },
  zh: {
    locale: 'zh-CN',
    duration: {
      hoursAndMinutes: '{{hours}} 小时 {{minutes}} 分钟',
      hoursOnly: '{{hours}} 小时',
      minutesOnly: '{{minutes}} 分钟',
    },
    title: {
      daily: '每日摘要',
      weekly: '每周摘要',
      monthly: '每月摘要',
    },
    weekInMonth: '{{first}}至{{lastDay}}日',
    weekOverMonths: '{{first}}至{{last}}',
    subject: '{{title}}：{{period}}',
    people: '人员',
    agents: '智能体',
    projectAgents: '智能体 {{time}}',
    preview: '人员 {{people}}，智能体 {{agents}}，{{projects}}',
    onProjects: {
      one: '共 {{count}} 个项目',
      other: '共 {{count}} 个项目',
    },
    previewNothing: '你的项目没有记录时间',
    nothingTracked: '这一天你的项目没有记录时间。',
    openDashboard: '打开工作台',
    readAt: '数据读取于 {{date}} {{time}}（{{timeZone}} 时间）。',
    since: '之后记录的内容可在工作台查看。',
    testNote:
      '这是一封测试邮件。你在 Work Address 设置中点击了“发送测试邮件”。',
    tickedNote:
      '你收到这封邮件，是因为在 Work Address 设置中勾选了“{{title}}”。',
    stop: {
      daily: '停止发送每日摘要',
      weekly: '停止发送每周摘要',
      monthly: '停止发送每月摘要',
    },
    emailSettings: '邮件设置',
    removedAgent: '已移除的智能体',
    confirm: {
      subject: '确认用于接收 Work Address 摘要的邮箱',
      title: '确认你的邮箱',
      asked: 'Work Address 账户 {{account}} 申请在此地址接收邮件摘要。',
      button: '确认此地址',
      once: '此链接仅可使用一次，24 小时内有效。',
      ignore: '如果这不是你的操作，请忽略此邮件，我们不会发送任何内容。',
    },
  },
}

/**
 * The no-break and narrow no-break spaces a locale puts before "AM". In an
 * email they are plain spaces: a reader may see its plain-text copy raw.
 */
const ODD_SPACES = [String.fromCodePoint(0xa0), String.fromCodePoint(0x202f)]

/**
 * A summary email's words, and the figures, dates and times as they are told
 * in each language: durations as the dashboard writes them, dates and times
 * as the language's readers do.
 */
export class SummaryWording {
  public static of(language: SummaryLanguage): ISummaryWording {
    return WORDING[language]
  }

  /** A template with its `{{name}}` places filled. */
  public static fill(
    template: string,
    values: Record<string, string | number>,
  ): string {
    // Cut at the places, their names fall on every second part.
    return template
      .split(/{{(\w+)}}/)
      .map((part, index) =>
        index % 2 === 1 && part in values ? String(values[part]) : part,
      )
      .join('')
  }

  /**
   * Seconds as the dashboard writes a duration: rounded to the minute,
   * `14 hr 20 min`, `3 hr` on the hour and `50 min` under one.
   */
  public static duration(seconds: number, language: SummaryLanguage): string {
    const { duration } = WORDING[language]
    const total = Math.max(0, Math.round(seconds / 60))
    const hours = Math.floor(total / 60)
    const minutes = total % 60

    if (hours === 0) {
      return SummaryWording.fill(duration.minutesOnly, { minutes })
    }
    if (minutes === 0) {
      return SummaryWording.fill(duration.hoursOnly, { hours })
    }

    return SummaryWording.fill(duration.hoursAndMinutes, { hours, minutes })
  }

  /** A calendar day with its weekday: `Tuesday, December 1`. */
  public static day(day: string, language: SummaryLanguage): string {
    return SummaryWording.told(
      new Date(`${day}T12:00:00Z`),
      { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' },
      language,
    )
  }

  /**
   * The days a summary of a kind covers, as its language writes them: a
   * daily's day with its weekday, a weekly's two ends, a monthly's month
   * with its year.
   */
  public static period(
    kind: SummaryKind,
    { firstDay, lastDay }: ISummaryPeriod,
    language: SummaryLanguage,
  ): string {
    if (kind === 'daily') return SummaryWording.day(firstDay, language)

    const on = (day: string, options: Intl.DateTimeFormatOptions) =>
      SummaryWording.told(
        new Date(`${day}T12:00:00Z`),
        { ...options, timeZone: 'UTC' },
        language,
      )

    if (kind === 'monthly') {
      return on(firstDay, { month: 'long', year: 'numeric' })
    }

    const wording = WORDING[language]
    const sameMonth = firstDay.slice(0, 7) === lastDay.slice(0, 7)

    return SummaryWording.fill(
      sameMonth ? wording.weekInMonth : wording.weekOverMonths,
      {
        first: on(firstDay, { month: 'long', day: 'numeric' }),
        last: on(lastDay, { month: 'long', day: 'numeric' }),
        firstDay: Number(firstDay.slice(8)),
        lastDay: Number(lastDay.slice(8)),
      },
    )
  }

  /** The date of an instant in a time zone: `December 2`. */
  public static date(
    at: Date,
    timeZone: string,
    language: SummaryLanguage,
  ): string {
    return SummaryWording.told(
      at,
      { month: 'long', day: 'numeric', timeZone },
      language,
    )
  }

  /** The time of an instant in a time zone: `8:00 AM`. */
  public static time(
    at: Date,
    timeZone: string,
    language: SummaryLanguage,
  ): string {
    return SummaryWording.told(
      at,
      { hour: 'numeric', minute: '2-digit', timeZone },
      language,
    )
  }

  /** How many projects, in the form the count calls for. */
  public static onProjects(count: number, language: SummaryLanguage): string {
    const { locale, onProjects } = WORDING[language]
    const form =
      new Intl.PluralRules(locale).select(count) === 'one'
        ? onProjects.one
        : onProjects.other

    return SummaryWording.fill(form, { count })
  }

  private static told(
    at: Date,
    options: Intl.DateTimeFormatOptions,
    language: SummaryLanguage,
  ): string {
    return ODD_SPACES.reduce(
      (text, space) => text.split(space).join(' '),
      new Intl.DateTimeFormat(WORDING[language].locale, options).format(at),
    )
  }
}
