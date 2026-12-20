import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockCreate = vi.fn()
const mockParse = vi.fn()

vi.mock('@/lib/ai/models', () => ({
  getAnthropic: vi.fn(() => ({ messages: { create: mockCreate, parse: mockParse } })),
  DEFAULT_MODEL: 'claude-haiku-4-5-20251001',
  COVER_LETTER_MODEL: 'claude-haiku-5-5',
  COVER_LETTER_THINKING: { effort: 'low' },
}))

import { generateCoverLetter } from '@/scripts/cover-letter-eval/baseline-pipeline'
import { applyFixes, frameText, writeClassicCoverLetter } from '../classic'
import { NOT_REVIEWED_APPROVAL, NOT_REVIEWED_NOTICE } from '../write-with-critique'
import { FIXTURE_CV } from './fixture-cv'

const POSTING = { company: 'Globex', role: 'Data Analyst', jobText: 'Globex needs an analyst who can speed up reporting.' }
const OPEN = 'I am writing to express my strong interest in the Data Analyst role at Globex.'
const TRUE_LINE = 'At Acme, I cut report time by 40%.'
const FALSE_LINE = 'At Acme, I cut report time by 40% through automation.'
const CLOSE = 'I would welcome the opportunity to discuss how I can contribute.'

const letter = (middle: string, closing = 'Sincerely,') => `Dear Hiring Manager,\n\n${OPEN}\n\n${middle}\n\n${CLOSE}\n\n${closing}\nDana Levi`
const drafted = (text: string, stop_reason = 'end_turn') => ({ content: [{ type: 'text', text }], stop_reason, usage: {} })
const checked = (...fixes: { quote: string; reason: string; replacement: string }[]) => ({ parsed_output: { fixes }, stop_reason: 'end_turn', content: [], usage: {} })
const run = (opts: Parameters<typeof writeClassicCoverLetter>[2] = {}, posting = POSTING) => writeClassicCoverLetter(FIXTURE_CV, posting, opts)

beforeEach(() => {
  mockCreate.mockReset()
  mockParse.mockReset()
})

describe('the writing call', () => {
  it('sends the same prompt to the same model as the writer the owner preferred', async () => {
    mockCreate.mockResolvedValue(drafted(letter(TRUE_LINE)))
    mockParse.mockResolvedValue(checked())
    await generateCoverLetter(FIXTURE_CV, POSTING.jobText, { companyName: POSTING.company, roleName: POSTING.role })
    await run()
    const [old, now] = mockCreate.mock.calls.map(([body]) => body)
    expect(now.messages).toEqual(old.messages)
    expect(now.model).toBe(old.model)
  })

  it('adds the candidate notes, and asks for Hebrew on a Hebrew posting', async () => {
    mockCreate.mockResolvedValue(drafted(letter(TRUE_LINE)))
    mockParse.mockResolvedValue(checked())
    await run({ notes: { motivation: 'I love small tools.', explain: 'A year of parental leave.' } }, { ...POSTING, jobText: 'אנחנו מחפשים אנליסט נתונים שיאיץ את הדיווח בצוות.' })
    const prompt = mockCreate.mock.calls[0][0].messages[0].content
    expect(prompt).toContain('I love small tools.')
    expect(prompt).toContain('A year of parental leave.')
    expect(prompt).toMatch(/correct Hebrew/)
    expect(prompt).toMatch(/never write slash forms/)
  })

  it('writes Hebrew with the newer model, whose Hebrew is correct, and reads past a thinking block', async () => {
    mockCreate.mockResolvedValue({ content: [{ type: 'thinking', thinking: '...' }, { type: 'text', text: letter(TRUE_LINE) }], stop_reason: 'end_turn', usage: {} })
    mockParse.mockResolvedValue(checked())
    const result = await run({}, { ...POSTING, jobText: 'אנחנו מחפשים אנליסט נתונים שיאיץ את הדיווח בצוות.' })
    expect(mockCreate.mock.calls[0][0].model).toBe('claude-haiku-5-5')
    expect(result.content).toContain(TRUE_LINE)
  })

  it('fails on a letter cut off at the token limit instead of storing half of it', async () => {
    mockCreate.mockResolvedValue(drafted(`Dear Hiring Manager,\n\n${OPEN}`, 'max_tokens'))
    await expect(run()).rejects.toThrow(/cut off/)
  })
})

describe('the fact check', () => {
  it('changes only the false sentence and leaves every other word alone', async () => {
    mockCreate.mockResolvedValue(drafted(letter(`I have a proven track record. ${FALSE_LINE} I also enjoy it.`)))
    mockParse.mockResolvedValueOnce(checked({ quote: FALSE_LINE, reason: 'The CV mentions no automation.', replacement: TRUE_LINE })).mockResolvedValueOnce(checked())
    const result = await run()
    expect(result.content).toBe(letter(`I have a proven track record. ${TRUE_LINE} I also enjoy it.`))
    expect(result.pendingApprovals).toEqual([])
    expect(result.reviewed).toBe(true)
  })

  it('checks once when nothing is wrong, and again after a fix', async () => {
    mockCreate.mockResolvedValue(drafted(letter(TRUE_LINE)))
    mockParse.mockResolvedValue(checked())
    await run()
    expect(mockParse).toHaveBeenCalledTimes(1)
    expect(mockParse.mock.calls[0][0].model).toBe('claude-haiku-5-5')
  })

  it('asks for approval of a fix it cannot place in the letter', async () => {
    mockCreate.mockResolvedValue(drafted(letter(TRUE_LINE)))
    mockParse.mockResolvedValueOnce(checked({ quote: 'A sentence that is not there.', reason: 'Not in the CV.', replacement: '' })).mockResolvedValue(checked())
    const result = await run()
    expect(result.content).toBe(letter(TRUE_LINE))
    expect(result.pendingApprovals).toEqual(['A sentence that is not there.: Not in the CV.'])
  })

  it('corrects a sentence a second time without asking about it', async () => {
    const second = 'At Acme, I cut report time by 40% with new reports.'
    mockCreate.mockResolvedValue(drafted(letter(FALSE_LINE)))
    mockParse
      .mockResolvedValueOnce(checked({ quote: FALSE_LINE, reason: 'No automation.', replacement: second }))
      .mockResolvedValueOnce(checked({ quote: second, reason: 'No new reports.', replacement: TRUE_LINE }))
    const result = await run()
    expect(result.content).toBe(letter(TRUE_LINE))
    expect(result.pendingApprovals).toEqual([])
  })

  it('flags a skill the CV lacks that is still in the final letter', async () => {
    mockCreate.mockResolvedValue(drafted(letter('At Acme, I ran Kubernetes clusters.')))
    mockParse.mockResolvedValue(checked())
    const result = await run()
    expect(mockParse.mock.calls[0][0].messages[0].content).toMatch(/not in the CV: .*kubernetes/i)
    expect(result.pendingApprovals).toEqual(['At Acme, I ran Kubernetes clusters.: The CV does not mention "kubernetes".'])
  })

  it('tells the checker that a length of experience the CV states is true', async () => {
    mockCreate.mockResolvedValue(drafted(letter(TRUE_LINE)))
    mockParse.mockResolvedValue(checked())
    await run()
    expect(mockParse.mock.calls[0][0].messages[0].content).toMatch(/length of experience the fact sheet itself states .* is true/)
  })

  it('does not flag an executive title the posting uses, or an amount with its currency sign moved', async () => {
    mockCreate.mockResolvedValue(drafted(letter('At Acme, I ran a $12M budget and would support your CMO.')))
    mockParse.mockResolvedValue(checked())
    const cv = { ...FIXTURE_CV, work: [{ ...FIXTURE_CV.work![0], highlights: ['Ran a budget of 12M$'] }] }
    const posting = { ...POSTING, jobText: 'You report to the CMO.' }
    expect((await writeClassicCoverLetter(cv, posting)).pendingApprovals).toEqual([])
    mockCreate.mockResolvedValue(drafted(letter('At Acme, I ran a $13M budget.')))
    expect((await writeClassicCoverLetter(cv, posting)).pendingApprovals).toHaveLength(1)
  })

  it('does not flag what the candidate wrote in the notes', async () => {
    mockCreate.mockResolvedValue(drafted(letter('I run Kubernetes clusters at home.')))
    mockParse.mockResolvedValue(checked())
    expect((await run({ notes: { motivation: 'I run Kubernetes at home.' } })).pendingApprovals).toEqual([])
  })

  it('keeps the letter, flagged, when the check fails or there is no time for it', async () => {
    mockCreate.mockResolvedValue(drafted(letter(TRUE_LINE)))
    mockParse.mockRejectedValue(new Error('overloaded'))
    const failed = await run()
    expect(failed.content).toBe(letter(TRUE_LINE))
    expect(failed.pendingApprovals).toEqual([NOT_REVIEWED_APPROVAL])
    expect(failed.notices).toContain(NOT_REVIEWED_NOTICE)
    mockParse.mockClear()
    let t = 0
    mockCreate.mockImplementation(async () => {
      t = 45_000
      return drafted(letter(TRUE_LINE))
    })
    const late = await run({ deadlineAt: 50_000, now: () => t })
    expect(mockParse).not.toHaveBeenCalled()
    expect(late.reviewed).toBe(false)
  })
})

describe('frameText', () => {
  it.each(['Warm regards,', 'Warmly,', 'Kind regards,', 'Yours truly,'])('replaces "%s" with Best regards', (closing) => {
    expect(frameText(letter(TRUE_LINE, closing), { name: 'Dana Levi' }).signOff).toBe('Best regards,\nDana Levi')
  })

  it.each(['Sincerely,', 'Best regards', 'Best regards,'])('keeps "%s"', (closing) => {
    expect(frameText(letter(TRUE_LINE, closing), { name: 'Dana Levi' }).signOff).toBe(`${closing.replace(/,$/, '')},\nDana Levi`)
  })

  it('greets the hiring manager from the notes and adds a missing sign-off', () => {
    const framed = frameText(`Dear Hiring Manager,\n\n${OPEN}`, { name: 'Dana Levi', notes: { hiringManager: 'Sam Cohen' } })
    expect(framed).toEqual({ greeting: 'Dear Sam Cohen,', body: [OPEN], signOff: 'Best regards,\nDana Levi' })
  })

  it('closes a Hebrew letter in Hebrew and drops em-dashes', () => {
    const framed = frameText('שלום רב,\n\nאני מעוניינת בתפקיד — מאוד.\n\nבכבוד רב,\nדנה לוי', { name: 'דנה לוי' })
    expect(framed).toEqual({ greeting: 'שלום לצוות הגיוס,', body: ['אני מעוניינת בתפקיד - מאוד.'], signOff: 'בברכה,\nדנה לוי' })
  })
})

describe('applyFixes', () => {
  it('removes a sentence, and the paragraph it leaves empty, without stray spaces', () => {
    const out = applyFixes(['One. Two. Three.', 'Four.'], [
      { quote: 'Two.', reason: 'x', replacement: '' },
      { quote: 'Four.', reason: 'x', replacement: '' },
    ])
    expect(out).toEqual({ body: ['One. Three.'], unplaced: [] })
  })

  it('writes a replacement with "$" signs literally', () => {
    expect(applyFixes(['I saved money.'], [{ quote: 'I saved money.', reason: 'x', replacement: 'I saved $& and $1M.' }]).body).toEqual(['I saved $& and $1M.'])
  })
})
