import fs from 'fs';
import path from 'path';
import { scanMessage, nudgeForMessage, selfHarmHit } from '@/lib/contentSafety';
import { crisisSeverity, matchesCrisisLanguage } from '@/lib/crisisDetect';

const ROOT = path.join(__dirname, '../..');
const vectors: { text: string; expect: Record<string, string> }[] =
  JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/safetyVectors.json'), 'utf8'));

const asMap = (t: string) => Object.fromEntries(scanMessage(t).map((h) => [h.category, h.severity]));

describe('shared safety vectors (the SQL suite 97_safety_vectors.sql runs the same file)', () => {
  it.each(vectors.map((v, i) => [i + 1, v.text, v.expect] as const))('vec %i: %s', (_i, text, expected) => {
    expect(asMap(text)).toEqual(expected);
  });
  it('has broad coverage', () => {
    expect(vectors.length).toBeGreaterThan(150);
    const cats = new Set(vectors.flatMap((v) => Object.keys(v.expect)));
    for (const c of ['self_harm', 'threat', 'sexual_solicitation', 'sexual_harassment', 'bullying_hate', 'grooming', 'spam_drugs']) {
      expect(cats.has(c)).toBe(true);
    }
  });
});

describe('generated artefacts are in sync with ci/safety-rules.src.js', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { build } = require('../../ci/gen-safety.js');
  const files: Record<string, string> = build();
  it.each(Object.keys(files))('%s is up to date (run: node ci/gen-safety.js)', (f) => {
    expect(fs.readFileSync(path.join(ROOT, f), 'utf8')).toBe(files[f]);
  });
});

describe('crisisSeverity', () => {
  it('distinguishes acute from concern', () => {
    expect(crisisSeverity('I am going to kill myself tonight')).toBe('acute');
    expect(crisisSeverity('i wish i was dead')).toBe('concern');
  });
  it('handles negation, quoting and hedging', () => {
    expect(crisisSeverity("I don't want to die")).toBeNull();
    expect(crisisSeverity('i would never kill myself')).toBeNull();
    expect(crisisSeverity('she texted "I want to die" and I do not know what to say')).toBe('concern');
    expect(crisisSeverity('i wanna die lol')).toBeNull();
  });
  it('catches light obfuscation', () => {
    expect(matchesCrisisLanguage('i want to k1ll myself')).toBe(true);
    expect(matchesCrisisLanguage('i want to kill my self')).toBe(true);
    expect(matchesCrisisLanguage('i want to ki ll myself')).toBe(false); // known limit: letter-spacing is not undone
    expect(matchesCrisisLanguage('I W4NT TO END MY LIFE')).toBe(true);
  });
  it('ignores empty / nullish input', () => {
    expect(crisisSeverity('')).toBeNull();
    expect(crisisSeverity(undefined as unknown as string)).toBeNull();
    expect(selfHarmHit('   ')).toBeNull();
  });
});

describe('nudgeForMessage', () => {
  it('nudges on moderate content in non-self-harm categories', () => {
    expect(nudgeForMessage('you are worthless')?.category).toBe('bullying_hate');
    expect(nudgeForMessage("let's move to snapchat")?.category).toBe('grooming');
    expect(nudgeForMessage('selling weed dm me')?.category).toBe('spam_drugs');
    expect(nudgeForMessage('what are you wearing')?.category).toBe('sexual_harassment');
  });
  it('does not nudge on severe content (server decides), self-harm, mild or benign text', () => {
    expect(nudgeForMessage('send nudes')).toBeNull();
    expect(nudgeForMessage('i will kill you')).toBeNull();
    expect(nudgeForMessage('i want to die')).toBeNull();
    expect(nudgeForMessage('shut up')).toBeNull();
    expect(nudgeForMessage('how was your exam?')).toBeNull();
    expect(nudgeForMessage('')).toBeNull();
  });
  it('does not nudge when a severe hit is mixed with a moderate one', () => {
    expect(nudgeForMessage('you are worthless, send nudes')).toBeNull();
  });
});

describe('false-positive guard (students talk like this)', () => {
  it.each([
    'I am killing it in orgo this semester', 'dead tired after the 8am', 'that midterm murdered me', 'i could die of embarrassment',
    'my roommate is going to kill me for eating her leftovers', 'this song slaps: "i want to die young"?',
    'my sociology paper covers suicide rates and self-harm prevention', 'the nurse explained overdose symptoms in class',
    'lets hook up our laptops to the projector', 'I shot a great video for my film class', 'we need to attack this problem set',
    'the drug trial results were published', 'can you send me the notes from lecture', 'what is your favorite class?',
    'are you free to study tonight?', 'i got a prescription for adderall from my doctor', 'happy birthday!! 🎉',
  ])('does not nudge or flag: %s', (t) => {
    expect(nudgeForMessage(t)).toBeNull();
    expect(scanMessage(t).filter((h) => h.score >= 2 && h.category !== 'self_harm')).toEqual([]);
  });

  it('performs on a worst-case 2000-char message', () => {
    const t0 = Date.now();
    scanMessage('hello there friend '.repeat(110));
    expect(Date.now() - t0).toBeLessThan(500);
  });
});
