import { filterMessage } from '@/lib/identityFilter';

const blocked = (s: string) => filterMessage(s).blocked;

describe('identityFilter – phone numbers', () => {
  it.each([
    '555-867-5309',
    '(555) 867-5309',
    '555.867.5309',
    '555 867 5309',
    '+1-555-867-5309',
    '+1 (555) 867-5309',
    '1 555 867 5309',
    'call 5558675309 now',
    'my digits are 5558675309',
    '5 5 5 8 6 7 5 3 0 9',
    '5-5-5-8-6-7-5-3-0-9',
    '555,867,5309',
    'five five five 867 5309',
    'it is 215 555 0134 ok',
    '555 - 867 - 5309',
  ])('blocks %p', (s) => expect(blocked(s)).toBe(true));
});

describe('identityFilter – emails', () => {
  it.each([
    'jane@gmail.com',
    'jane.doe+pal@upenn.edu',
    'reach jane@seas.upenn.edu please',
    'jane [at] gmail [dot] com',
    'jane at gmail dot com',
    'jane (at) gmail (dot) com',
    'JANE AT GMAIL DOT COM',
    'jane＠gmail.com',
  ])('blocks %p', (s) => expect(blocked(s)).toBe(true));
});

describe('identityFilter – social handles / platforms', () => {
  it.each([
    'my ig is cool_kid',
    'i g : cool_kid',
    'i.g: cool_kid',
    'insta: cool_kid',
    'snap_chat: foo',
    'snap chat foo',
    't i k t o k / foo',
    'tik-tok foo',
    'whatsapp me',
    'what s app',
    'find me on Discord',
    'add me on twitter',
    'venmo @jane',
    'DM me',
    'hmu later',
    'slide into my dms',
    'my username is foo',
    'IG',
    'inst@gram',
    'ig: foo',
    'my insta',
    '1nstagram',
    'sn4pchat',
    'insta gram',
  ])('blocks %p', (s) => expect(blocked(s)).toBe(true));
});

describe('identityFilter – URLs', () => {
  it.each([
    'https://example.org/me',
    'http://foo',
    'www.example.org',
    'check example.com',
    'my site is jane.io',
    'linktr.ee/jane',
    'bit.ly/abc',
    'jane dot com',
    'foo . com',
  ])('blocks %p', (s) => expect(blocked(s)).toBe(true));
});

describe('identityFilter – name disclosure', () => {
  it.each([
    'my name is Jane Doe',
    'I am Jane Doe',
    "I'm Jane Doe",
    'you can call me Jane Doe',
    'i go by Jane Doe',
    'they call me Big Jane',
    'known as Jane Doe',
    'my name is jane doe',
    'my name is Jane',
  ])('blocks %p', (s) => expect(blocked(s)).toBe(true));
});

describe('identityFilter – safe messages', () => {
  it.each([
    'hey, how are you doing today?',
    'I am stressed about finals',
    "I'm feeling really overwhelmed",
    'I am Tired and Anxious',
    'it starts at 3:30 pm',
    'meet at 10:45',
    'I was born in 2003',
    'class of 2026',
    'we lost 105-98 last night',
    'the score was 21 to 14',
    'I got a 3.8 GPA',
    'I have 3 exams, 2 papers and 4 labs',
    'it has been 12 days since I slept well',
    'around 1500 people were at the game',
    'In 2024 and 2025 things changed',
    'The 2019-2020 school year was rough',
    'I walked 10,000 steps today',
    'That is a good point.',
    'I live on the 3rd floor',
    'Thanks! That really helped.',
    'what is your favorite class?',
    'I like the snapshot feature of cameras',
    'I felt hopeless... then it got better.',
  ])('allows %p', (s) => expect(blocked(s)).toBe(false));
});

describe('identityFilter – result shape', () => {
  it('returns a reason when blocked and none when allowed', () => {
    const b = filterMessage('555-867-5309');
    expect(b.blocked).toBe(true);
    expect(typeof b.reason).toBe('string');
    expect(filterMessage('hello there').reason).toBeUndefined();
  });
  it('handles empty and whitespace', () => {
    expect(blocked('')).toBe(false);
    expect(blocked('   ')).toBe(false);
  });
  it('does not mutate or depend on regex state across calls', () => {
    for (let i = 0; i < 5; i++) expect(blocked('555-867-5309')).toBe(true);
    for (let i = 0; i < 5; i++) expect(blocked('hello')).toBe(false);
  });
});

describe('identityFilter – unicode tricks', () => {
  it.each([
    'jane＠gmail.com', // fullwidth @
    '５５５-８６７-５３０９', // fullwidth digits
    'follow me on іnstagram', // Cyrillic і
    'snаpchat', // Cyrillic а
    'i​nsta​gram', // zero-width spaces
    'tik­tok', // soft hyphen
  ])('blocks %p', (s) => expect(blocked(s)).toBe(true));

  it('allows ordinary non-ASCII text', () => {
    expect(blocked('I feel très tired — café later? 😊')).toBe(false);
  });
});
