import {
  AlignmentType, BorderStyle, Document, LevelFormat, Paragraph, TextRun, convertInchesToTwip,
  type IParagraphOptions, type IParagraphStyleOptions, type IParagraphStylePropertiesOptions, type IRunOptions,
} from 'docx'
import { parseRichText } from '@/lib/rich-text'
import { letterBlocks } from '@/lib/coverletter/body'
import { letterLocale } from '@/lib/coverletter/header'
import { resolveAccent } from '@/lib/coverletter/accent'
import { scriptRuns } from '@/lib/coverletter/direction'
import type { CoverLetterRenderInput } from '@/lib/coverletter/render-input'
import { mapFont } from './fonts'

const BODY_SIZE = 22 // half-points: 11pt
const NAME_SIZE = 32 // 16pt
const SMALL_SIZE = 20 // 10pt
const BULLET_REF = 'letter-bullets'

const EDGE_INDENT = 240
const EDGE_BAR_SIZE = 32
const RULE_SIZE = 8

/**
 * Named paragraph styles, one per kind of paragraph. Each paragraph also carries
 * the same spacing, alignment and border as direct formatting, which Word uses;
 * Pages drops direct paragraph formatting from a paragraph that has no named
 * style, so the style is what keeps the layout there.
 */
const STYLE = {
  centered: 'LetterCentered',
  centeredRule: 'LetterCenteredRule',
  edge: 'LetterEdge',
  line: 'LetterLine',
  block: 'LetterBlock',
  body: 'LetterBody',
  bullet: 'LetterBullet',
  bulletEnd: 'LetterBulletEnd',
} as const

type RunStyle = Omit<IRunOptions, 'text' | 'children' | 'rightToLeft'>

/**
 * One line of text as runs. In a right-to-left letter the Hebrew parts are marked
 * as such and Latin phrases are left alone: Word orders punctuation and picks the
 * font per run from that mark. `break` goes on the first run only.
 */
function textRuns(text: string, { break: lineBreak, ...style }: RunStyle, rtl: boolean): TextRun[] {
  const runs = rtl ? scriptRuns(text) : [{ text, rtl: false }]
  return runs.map((run, i) => new TextRun({
    ...style,
    text: run.text,
    ...(i === 0 && lineBreak ? { break: lineBreak } : {}),
    ...(run.rtl ? { rightToLeft: true } : {}),
  }))
}

function richTextRuns(text: string, font: string, rtl: boolean): TextRun[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: TextRun[] = []
  lines.forEach((line, i) => {
    if (i > 0) out.push(new TextRun({ text: '', break: 1, font, size: BODY_SIZE }))
    for (const run of parseRichText(line)) {
      out.push(...textRuns(run.text, {
        font,
        size: BODY_SIZE,
        bold: run.bold || false,
        italics: run.italic || false,
        underline: run.underline ? {} : undefined,
      }, rtl))
    }
  })
  return out
}

/**
 * Single-column DOCX for a cover letter, in one of two designs: "classic"
 * (centred header over a thin accent rule) or "accent-edge" (left-aligned header
 * beside a thick accent bar). Reading order is the same in both and in the PDF:
 * name, contact, date, recipient, subject, then the body.
 *
 * Native paragraphs only: no tables, text boxes, floating shapes, images or
 * columns. Lists are real Word bullets, one paragraph per item. `fontScale` is
 * ignored here; the export route applies it to the packed document.
 *
 * A Hebrew letter is right to left: every paragraph and every named style is marked
 * so, which also makes "left" indents count from the right. Two header paragraphs are
 * the exception. The accent-edge header is a left-to-right paragraph aligned right,
 * because in a right-to-left one Word keeps a right border on the right and Apple Pages
 * moves it to the left. The contact line is left to right so a spaced phone number keeps
 * its order.
 */
export function buildCoverLetterDocx(input: CoverLetterRenderInput): Document {
  const { content, design, language, name, contact, date, recipient, subject, title } = input
  const bodyFont = mapFont(input.font ?? 'Arial')
  const nameFont = input.headerFont ? mapFont(input.headerFont) : bodyFont
  // docx wants bare hex, without the "#".
  const accent = resolveAccent(input.accentColor).slice(1)
  const rule = { bottom: { style: BorderStyle.SINGLE, size: RULE_SIZE, color: accent, space: 6 } }
  const rtl = input.language === 'he'
  const bar = { style: BorderStyle.SINGLE, size: EDGE_BAR_SIZE, color: accent, space: 8 }
  const edgeBar = rtl ? { right: bar } : { left: bar }
  const bidi = rtl ? { bidirectional: true } : {}
  const paragraph = (options: IParagraphOptions) => new Paragraph({ ...bidi, ...options })
  // Spread after `bidi`, it overrides the right-to-left setting inherited from Normal.
  const ltr = rtl ? { bidirectional: false } : {}
  const edgeSide = rtl ? { alignment: AlignmentType.RIGHT, indent: { right: EDGE_INDENT } } : { indent: { left: EDGE_INDENT } }
  const letterStyle = (id: string, name: string, layout: IParagraphStylePropertiesOptions): IParagraphStyleOptions =>
    ({ id, name, basedOn: 'Normal', next: 'Normal', quickFormat: true, paragraph: { ...bidi, ...layout } })

  const header: Paragraph[] = []
  if (design === 'accent-edge') {
    if (name || contact) {
      const children: TextRun[] = []
      if (name) children.push(...textRuns(name, { font: nameFont, size: NAME_SIZE, bold: true, color: accent }, rtl))
      if (contact) children.push(...textRuns(contact, { font: bodyFont, size: SMALL_SIZE, break: name ? 1 : undefined }, rtl))
      header.push(paragraph({
        children,
        style: STYLE.edge,
        ...edgeSide,
        ...ltr,
        border: edgeBar,
        spacing: { after: 360 },
      }))
    }
  } else {
    if (name) {
      header.push(paragraph({
        children: textRuns(name, { font: nameFont, size: NAME_SIZE, bold: true }, rtl),
        style: contact ? STYLE.centered : STYLE.centeredRule,
        alignment: AlignmentType.CENTER,
        spacing: { after: contact ? 40 : 360 },
        ...(contact ? {} : { border: rule }),
      }))
    }
    if (contact) {
      header.push(paragraph({
        children: textRuns(contact, { font: bodyFont, size: SMALL_SIZE }, rtl),
        style: STYLE.centeredRule,
        ...ltr,
        alignment: AlignmentType.CENTER,
        spacing: { after: 360 },
        border: rule,
      }))
    }
  }

  const preamble: Paragraph[] = []
  if (date) {
    preamble.push(paragraph({
      children: textRuns(date, { font: bodyFont, size: SMALL_SIZE }, rtl),
      style: STYLE.block,
      spacing: { after: 240 },
    }))
  }
  recipient.forEach((line, i) => {
    const last = i === recipient.length - 1
    preamble.push(paragraph({
      children: textRuns(line, { font: bodyFont, size: BODY_SIZE }, rtl),
      style: last ? STYLE.block : STYLE.line,
      spacing: { after: last ? 240 : 0 },
    }))
  })
  if (subject) {
    preamble.push(paragraph({
      children: textRuns(subject, { font: bodyFont, size: BODY_SIZE, bold: true }, rtl),
      style: STYLE.block,
      spacing: { after: 240 },
    }))
  }

  const body: Paragraph[] = []
  for (const block of letterBlocks(content)) {
    if (block.kind === 'text') {
      body.push(paragraph({ children: richTextRuns(block.text, bodyFont, rtl), style: STYLE.body, spacing: { after: 200 } }))
    } else {
      block.items.forEach((item, i) => {
        const last = i === block.items.length - 1
        body.push(paragraph({
          children: richTextRuns(item, bodyFont, rtl),
          style: last ? STYLE.bulletEnd : STYLE.bullet,
          numbering: { reference: BULLET_REF, level: 0 },
          spacing: { after: last ? 200 : 40 },
        }))
      })
    }
  }

  const locale = letterLocale(language)

  return new Document({
    title,
    creator: name,
    subject: 'Cover Letter',
    numbering: {
      config: [{
        reference: BULLET_REF,
        levels: [{
          level: 0,
          format: LevelFormat.BULLET,
          text: '•',
          alignment: AlignmentType.START,
          style: { paragraph: { indent: { left: 360, hanging: 260 } } },
        }],
      }],
    },
    styles: {
      default: {
        document: { run: { language: language === 'he' ? { value: locale, bidirectional: locale } : { value: locale } } },
      },
      paragraphStyles: [
        { id: 'Normal', name: 'Normal', quickFormat: true, run: { font: bodyFont, size: BODY_SIZE }, paragraph: { spacing: { after: 0 }, ...bidi } },
        letterStyle(STYLE.centered, 'Letter Centered', { alignment: AlignmentType.CENTER, spacing: { after: 40 } }),
        letterStyle(STYLE.centeredRule, 'Letter Centered Rule', { ...(contact ? ltr : {}), alignment: AlignmentType.CENTER, spacing: { after: 360 }, border: rule }),
        letterStyle(STYLE.edge, 'Letter Edge', { ...edgeSide, ...ltr, spacing: { after: 360 }, border: edgeBar }),
        letterStyle(STYLE.line, 'Letter Line', { spacing: { after: 0 } }),
        letterStyle(STYLE.block, 'Letter Block', { spacing: { after: 240 } }),
        letterStyle(STYLE.body, 'Letter Body', { spacing: { after: 200 } }),
        letterStyle(STYLE.bullet, 'Letter Bullet', { spacing: { after: 40 } }),
        letterStyle(STYLE.bulletEnd, 'Letter Bullet End', { spacing: { after: 200 } }),
      ],
    },
    sections: [{
      properties: {
        page: {
          margin: {
            top: convertInchesToTwip(1),
            bottom: convertInchesToTwip(1),
            left: convertInchesToTwip(1),
            right: convertInchesToTwip(1),
          },
        },
      },
      children: [...header, ...preamble, ...body],
    }],
  })
}
