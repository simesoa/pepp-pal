import { PRIVACY_SECTIONS, TERMS_SECTIONS, GUIDELINES_SECTIONS } from '@/lib/policyContent';
import { MIN_SIGNUP_AGE } from '@/lib/config';

const text = (s: { heading?: string; body: string }[]) => s.map((x) => `${x.heading ?? ''}\n${x.body}`).join('\n\n');

describe('policy content matches the code', () => {
  const privacy = text(PRIVACY_SECTIONS);

  it('keeps the existing structure (numbered headings, contact last)', () => {
    expect(PRIVACY_SECTIONS[0].heading).toBeUndefined();
    expect(PRIVACY_SECTIONS[PRIVACY_SECTIONS.length - 1].heading).toMatch(/Contact/);
    expect(TERMS_SECTIONS.length).toBe(11);
    expect(GUIDELINES_SECTIONS.length).toBe(9);
  });

  it('discloses the data the app really collects', () => {
    for (const needle of [/email/i, /graduation year/i, /school domain/i, /messages/i, /push/i, /usage|analytics/i, /Sentry/, /crisis/i, /report/i]) {
      expect(privacy).toMatch(needle);
    }
  });

  it('states deletion removes the conversation for both users (not "anonymised messages")', () => {
    expect(privacy).toMatch(/removes that conversation for both/i);
    expect(privacy).not.toMatch(/may be retained in anonymised form/i);
  });

  it('states the retention windows implemented in migration 015 defaults', () => {
    expect(privacy).toMatch(/365 days/);
    expect(privacy).toMatch(/400 days/);
  });

  it('mentions data export, rights and the 300-character flag excerpt', () => {
    expect(privacy).toMatch(/download a copy/i);
    expect(privacy).toMatch(/rights/i);
    expect(privacy).toMatch(/300 characters/);
  });

  it('uses the configured minimum age in Privacy and Terms', () => {
    expect(privacy).toContain(`${MIN_SIGNUP_AGE} or older`);
    expect(text(TERMS_SECTIONS)).toContain(`${MIN_SIGNUP_AGE} years old`);
  });

  it('never renders the internal legal-review markers', () => {
    const all = privacy + text(TERMS_SECTIONS) + text(GUIDELINES_SECTIONS);
    expect(all).not.toMatch(/LEGAL REVIEW REQUIRED/);
  });

  it('crisis flagging is disclosed in Guidelines and Terms', () => {
    expect(text(GUIDELINES_SECTIONS)).toMatch(/flag the message/i);
    expect(text(TERMS_SECTIONS)).toMatch(/automatically flags/i);
  });
});
