import { describe, expect, it } from 'vitest'
import { calendarDates, speaksAgainstCandidate, speaksAsEmployer } from '../voice'

describe('speaksAsEmployer', () => {
  it.each([
    'We are looking for people who want to build something.',
    "A compromise here is a compromise of the privileged access layer inside our customers’ networks.",
    'I could help us shape the future of IT.',
    "We're building a cloud platform.",
    'אנחנו בונים פלטפורמה חדשה.',
    'אשמח להצטרף לצוות שלנו.',
  ])('catches posting text that speaks for the company: %s', (text) => {
    expect(speaksAsEmployer(text, 'Globex')).toBe(true)
  })

  it.each([
    'I want to help your team ship faster.',
    'I have sold to customers across the US and Europe.',
    'The posting says that "we ship every week", and that pace suits me.',
    'The posting says that “our customers come first”, and I agree.',
    'Focus and trust matter in this work.',
  ])('leaves the candidate\'s own sentences alone: %s', (text) => {
    expect(speaksAsEmployer(text, 'Globex')).toBe(false)
  })

  it('does not read the company name as a pronoun', () => {
    expect(speaksAsEmployer('I would like to join Toys R Us as an analyst.', 'Toys R Us')).toBe(false)
  })
})

describe('calendarDates', () => {
  it('finds years, with the month when one is given', () => {
    expect(calendarDates('From March 2021 to July 2022 I worked at Acme.', [])).toEqual(['March 2021', 'July 2022'])
    expect(calendarDates('I grew the list from 2013-06 to 2016-02.', [])).toEqual(['2013-06', '2016-02'])
    expect(calendarDates('I have worked at Acme since 2021.', [])).toEqual(['2021'])
  })

  it('leaves durations and amounts alone', () => {
    expect(calendarDates('In over 5 years I served 2,000 customers and saved $2000.', [])).toEqual([])
    expect(calendarDates('I trained 2000 nurses.', [])).toEqual([])
  })

  it('leaves a product year, and a year an allowed text states', () => {
    expect(calendarDates('I moved 40 servers to Windows Server 2019.', [])).toEqual([])
    expect(calendarDates('I want to lead the launch in 2027.', ['Lead the launch in 2027'])).toEqual([])
  })
})

describe('speaksAgainstCandidate', () => {
  it.each([
    'I have had no paid role for at least 10 months.',
    'I do not meet the posting’s requirement of three remaining semesters.',
    'A senior title is a stretch from where I am now.',
    'Lead generation is indirect in my record.',
    'That is the closest parallel I have to that kind of fight.',
    'The closest I have come to alert work is the weekly returns report.',
    'My SAS work is the closest example of turning model errors into fixes.',
    'Medicaid claims are a different setting, but the audit taught me a lot.',
    'My model work is adjacent to the output your team evaluates.',
    'I have not used Salesforce yet.',
  ])('catches %s', (text) => expect(speaksAgainstCandidate(text)).toBe(true))

  it.each([
    'I led a falls-prevention audit that cut patient falls by 18%.',
    'I do not stop at the first answer.',
    'I worked closely with product and R&D.',
    'I want to stretch our onboarding programme across more markets.',
  ])('leaves %s', (text) => expect(speaksAgainstCandidate(text)).toBe(false))
})
