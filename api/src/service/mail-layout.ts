/** The Grey-blue colours, and their counterparts for a dark mail app. */
export const COLOR = {
  canvas: '#f1f2f4',
  surface: '#ffffff',
  ink: '#23252b',
  text: '#30333a',
  muted: '#666a73',
  line: '#e6e7ea',
  blue: '#3f67a4',
  onBlue: '#ffffff',
  dark: {
    canvas: '#16181d',
    surface: '#1f2228',
    ink: '#f1f2f4',
    text: '#dcdee2',
    muted: '#a4a7af',
    line: '#353941',
    blue: '#6d9be8',
    onBlue: '#16181d',
    link: '#9dbcf0',
  },
}

/** The most characters of a name or a title an email shows. */
const MAX_NAME = 80

/** System fonts: an email loads none. */
export const FACE =
  "font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;"

/**
 * The page every email from this server is laid on (docs/summary-emails.md,
 * "What is in it", "Look"): one sheet on a quiet canvas in the Grey-blue
 * colours, system fonts, no pictures, readable in a dark mail app. Simple
 * tables and inline styles, which is what mail apps render alike.
 */
export class MailLayout {
  /** A whole email: the sheet's rows inside the page around them. */
  public static document(page: {
    language: string
    subject: string
    /** What a mail app shows beside the subject, and the page itself hides. */
    preview: string
    /** `<tr>` rows of the sheet, top to bottom. */
    rows: string[]
  }): string {
    const esc = MailLayout.escape

    return [
      '<!doctype html>',
      `<html lang="${esc(page.language)}">`,
      '<head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<meta name="color-scheme" content="light dark">',
      '<meta name="supported-color-schemes" content="light dark">',
      `<title>${esc(page.subject)}</title>`,
      '<style>',
      ':root { color-scheme: light dark; supported-color-schemes: light dark; }',
      '@media (prefers-color-scheme: dark) {',
      `.wa-page { background-color: ${COLOR.dark.canvas} !important; }`,
      `.wa-sheet { background-color: ${COLOR.dark.surface} !important; border-color: ${COLOR.dark.line} !important; }`,
      `.wa-ink { color: ${COLOR.dark.ink} !important; }`,
      `.wa-text { color: ${COLOR.dark.text} !important; }`,
      `.wa-muted { color: ${COLOR.dark.muted} !important; }`,
      `.wa-line { border-color: ${COLOR.dark.line} !important; }`,
      `.wa-button { background-color: ${COLOR.dark.blue} !important; }`,
      `.wa-button a { color: ${COLOR.dark.onBlue} !important; }`,
      `.wa-link { color: ${COLOR.dark.link} !important; }`,
      '}',
      '</style>',
      '</head>',
      `<body class="wa-page" style="margin:0;padding:0;background-color:${COLOR.canvas};">`,
      `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${COLOR.canvas};">${esc(page.preview)}</div>`,
      `<table role="presentation" class="wa-page" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${COLOR.canvas};">`,
      '<tr><td align="center" style="padding:24px 12px;">',
      `<table role="presentation" class="wa-sheet" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:${COLOR.surface};border:1px solid ${COLOR.line};border-radius:12px;">`,
      ...page.rows,
      '</table>',
      '</td></tr>',
      '</table>',
      '</body>',
      '</html>',
      '',
    ].join('\n')
  }

  /** One row of the sheet, with the space around what it holds. */
  public static sheet(padding: string, content: string): string {
    return `<tr><td style="padding:${padding};">${content}</td></tr>`
  }

  public static heading(title: string): string {
    return `<h1 class="wa-ink" style="${FACE}margin:0;font-size:22px;line-height:30px;font-weight:600;color:${COLOR.ink};">${MailLayout.escape(title)}</h1>`
  }

  /** A paragraph of the email's own words. */
  public static text(words: string): string {
    return `<p class="wa-text" style="${FACE}margin:0;font-size:16px;line-height:24px;color:${COLOR.text};">${MailLayout.escape(words)}</p>`
  }

  /** A smaller, quieter line under what the email is about. */
  public static note(words: string): string {
    return `<p class="wa-muted" style="${FACE}margin:0;font-size:14px;line-height:20px;color:${COLOR.muted};">${MailLayout.escape(words)}</p>`
  }

  /** The one thing the email asks its reader to press. */
  public static button(label: string, url: string): string {
    const esc = MailLayout.escape

    return [
      '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>',
      `<td class="wa-button" bgcolor="${COLOR.blue}" style="border-radius:12px;background-color:${COLOR.blue};">`,
      `<a href="${esc(url)}" style="${FACE}display:inline-block;padding:10px 20px;font-size:16px;line-height:24px;font-weight:600;color:${COLOR.onBlue};text-decoration:none;">${esc(label)}</a>`,
      '</td>',
      '</tr></table>',
    ].join('\n')
  }

  /** A link in a line of text. */
  public static link(label: string, url: string): string {
    const esc = MailLayout.escape

    return `<a class="wa-link" href="${esc(url)}" style="color:${COLOR.blue};text-decoration:underline;">${esc(label)}</a>`
  }

  /**
   * What someone typed as a name or a title, as one line of text no longer
   * than a name is: an email lays a name out, never the other way round.
   * Line breaks become spaces, characters that turn the direction of the
   * text around them are dropped, and the rest is cut at 80 characters, so
   * a name can neither fill the email nor read as a message in it.
   */
  public static typedName(value: string): string {
    // Never all of it: nothing limits how long a stored name is.
    const line = value
      .slice(0, 1000)
      .split(/[\p{Bidi_Control}\p{Cs}]/u)
      .join('')
      .split(/[\p{Cc}\s]+/u)
      .join(' ')
      .trim()
    const letters = [...line]

    return letters.length > MAX_NAME
      ? `${letters
          .slice(0, MAX_NAME - 1)
          .join('')
          .trimEnd()}…`
      : line
  }

  public static escape(value: string): string {
    return [
      ['&', '&amp;'],
      ['<', '&lt;'],
      ['>', '&gt;'],
      ['"', '&quot;'],
      ["'", '&#39;'],
    ].reduce((text, [mark, entity]) => text.split(mark).join(entity), value)
  }
}
