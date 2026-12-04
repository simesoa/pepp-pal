import { matchesCrisisLanguage } from '@/lib/crisisDetect';

describe('matchesCrisisLanguage', () => {
  it.each([
    'I want to die',
    "i wanna die tonight",
    'sometimes I think about killing myself',
    'I feel suicidal',
    "I don’t want to be alive",            // curly apostrophe
    'there is no reason to go on',
    'I have been hurting myself',
    'thinking about self-harm',
    'I just want to end it all',
    'taking my own life',
  ])('matches: %s', (text) => {
    expect(matchesCrisisLanguage(text)).toBe(true);
  });

  it.each([
    '',
    'hello how was your exam',
    'this exam is killing me',                // idiom, not a self-harm phrase
    'I could die of embarrassment',
    'my phone died',
    'we should end the call soon',
    'the suicide squad movie was fun',        // known conservative limit: "suicide" word boundary
  ])('does not match (false-positive guard): %s', (text) => {
    // The last case documents a known limit rather than an endorsement.
    const expected = /suicide squad/.test(text);
    expect(matchesCrisisLanguage(text)).toBe(expected);
  });

  it('ignores null-ish input', () => {
    expect(matchesCrisisLanguage(undefined as unknown as string)).toBe(false);
  });
});
