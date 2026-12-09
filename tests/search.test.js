/* Search parser tests: query -> expected parse.
   Loads the SEARCH-DATA and SEARCH-ENGINE blocks straight from index.html, so it always tests the real code.
   Run:  node tests/search.test.js
   (no Node? macOS ships JavaScriptCore:
    /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc tests/search.test.js) */
const IS_NODE = typeof require === 'function' && typeof process !== 'undefined';
const HTML_PATH = IS_NODE ? require('path').join(__dirname, '..', 'index.html') : 'index.html';
const html = IS_NODE ? require('fs').readFileSync(HTML_PATH, 'utf8') : readFile(HTML_PATH);
const log = IS_NODE ? console.log : print;
const block = name => {
  const a = html.indexOf('/* ' + name + ':START'), b = html.indexOf('/* ' + name + ':END */');
  if (a < 0 || b < 0) throw new Error('Missing ' + name + ' block in index.html');
  return html.slice(a, b);
};
const api = new Function(block('SEARCH-DATA') + block('SEARCH-ENGINE') +
  '\nreturn {buildEntities,parseQuery,matchFacets,queryGroups,queryOf,SCHOOLS,INDUSTRIES,ROLES,LOCATIONS,STATUS,COMPANY_ALIASES,HE_ALIASES};')();

/* A few members, so companies like Wiz come from the data (not a fixed list). */
const person = (curCompany, prev, school, year, industry, roleCat, location, status, title) => ({
  curCompany, prev, career: [], schools: [{ school, year }], industry, roleCat, location, status,
  words: (title + ' ' + (curCompany || '') + ' ' + prev.join(' ')).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
});
const PEOPLE = [
  person('Google', ['McKinsey & Company'], 'MIT Sloan', 2021, 'Technology', 'Product', 'SF Bay Area', 'Alum', 'Senior Product Manager'),
  person('Wiz', ['Google'], 'Harvard Business School', 2020, 'Technology', 'Engineering', 'New York', 'Alum', 'Engineering Lead'),
  person('Pitango Health', [], 'Wharton', 2023, 'Healthcare', 'Founder', 'Tel Aviv', 'Alum', 'Co-founder'),
  person('Insight Partners', ['Google'], 'Wharton', 2019, 'Venture Capital', 'Investor', 'New York', 'Alum', 'Principal'),
  person(null, [], 'MIT Sloan', 2027, 'Fintech', 'Founder', 'Boston', 'Student', 'MBA Candidate'),
];
PEOPLE[2].words = ['co', 'founder'];   // "Pitango Health" is a company, but "pitango" alone must not become a word match here
const E = api.buildEntities({ schools: api.SCHOOLS, industries: api.INDUSTRIES, roles: api.ROLES, locations: api.LOCATIONS,
  status: api.STATUS, companyAliases: api.COMPANY_ALIASES, he: api.HE_ALIASES, people: PEOPLE });
const parse = q => api.parseQuery(q, E, { nowYear: 2026 });

/* Expected: only the listed fields are checked; every other include/exclude list must be empty. */
const CASES = [
  ['People from MIT working in healthcare', { include: { school: ['MIT Sloan'], industry: ['Healthcare'] }, unknown: [] }],
  ["Sloan '23", { include: { school: ['MIT Sloan'], year: [2023] }, unknown: [] }],
  ['HBS or Wharton alumni not in consulting', { include: { school: ['Harvard Business School', 'Wharton'], status: ['Alum'] }, exclude: { industry: ['Consulting'] }, unknown: [] }],
  ['class of 2020-2023', { yearRange: { from: 2020, to: 2023 }, unknown: [] }],
  ['class of 2020–23', { yearRange: { from: 2020, to: 2023 } }],
  ["'20-'23", { yearRange: { from: 2020, to: 2023 } }],
  ['between 2020 and 2023', { yearRange: { from: 2020, to: 2023 } }],
  ['after 2020', { yearRange: { from: 2021, to: null } }],
  ['before 2018', { yearRange: { from: null, to: 2017 } }],
  ['since 2019', { yearRange: { from: 2019, to: null } }],
  ['recent grads', { include: { status: ['Alum'] }, yearRange: { from: 2023, to: 2026 }, unknown: [] }],
  ['current students', { include: { status: ['Student'] }, unknown: [] }],
  ['ex-Google now in VC', { include: { prevCompany: ['Google'], industry: ['Venture Capital'] }, unknown: [] }],
  ['formerly at McKinsey, now at Wiz', { include: { prevCompany: ['McKinsey & Company'], curCompany: ['Wiz'] }, unknown: [] }],
  ['used to work at Google', { include: { prevCompany: ['Google'] } }],
  ['works at Google', { include: { curCompany: ['Google'] } }],
  ['people at Google', { include: { company: ['Google'] }, unknown: [] }],
  ['mckinsy', { include: { company: ['McKinsey & Company'] }, corrections: [{ from: 'mckinsy', to: 'McKinsey & Company' }], unknown: [] }],
  ['gogle', { include: { company: ['Google'] }, corrections: [{ from: 'gogle', to: 'Google' }], unknown: [] }],   // "google" is 6 letters: 1 edit allowed
  ['googel founders', { include: { company: ['Google'], role: ['Founder'] }, corrections: [{ from: 'googel', to: 'Google' }] }],   // swapped letters count as 1 edit
  ['vcc', { include: {}, unknown: ['vcc'] }],                            // never fuzzy-match short aliases like "vc"
  ['גוגל', { include: { company: ['Google'] }, unknown: [] }],
  ['מייסדים בפינטק בתל אביב', { include: { role: ['Founder'], industry: ['Fintech'], location: ['Tel Aviv'] }, unknown: [] }],
  ['בוגרי הארוורד שעובדים בוויז', { include: { school: ['Harvard Business School'], company: ['Wiz'] }, unknown: ['בוגרי'] }],
  ['שלום', { unknown: ['שלום'] }],                                      // Hebrew is never silently dropped
  ['Israelis who can refer me to Wiz', { include: { company: ['Wiz'] }, refer: true, unknown: [] }],
  ['MIT or Wharton founders in fintech, not in NYC', { include: { school: ['MIT Sloan', 'Wharton'], role: ['Founder'], industry: ['Fintech'] }, exclude: { location: ['New York'] }, unknown: [] }],
  ['senior product managers in SF', { include: { role: ['Product'], location: ['SF Bay Area'] }, unknown: ['senior'] }],
  ['founders who raised from Pitango', { include: { role: ['Founder'] }, unknown: ['pitango'] }],
  ['non-consulting founders', { include: { role: ['Founder'] }, exclude: { industry: ['Consulting'] } }],
  ['investors except Google', { include: { role: ['Investor'] }, exclude: { company: ['Google'] } }],
  ['Stanford or Columbia, excluding students', { include: { school: ['Stanford GSB', 'Columbia Business School'] }, exclude: { status: ['Student'] } }],
];
const KEYS = ['school', 'company', 'curCompany', 'prevCompany', 'location', 'industry', 'role', 'status', 'year'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let fails = 0;
for (const [q, exp] of CASES) {
  const got = parse(q), errs = [];
  for (const side of ['include', 'exclude']) for (const k of KEYS) {
    const want = (exp[side] && exp[side][k]) || [];
    if (!same([...got[side][k]].sort(), [...want].sort())) errs.push(`${side}.${k}: got ${JSON.stringify(got[side][k])}, want ${JSON.stringify(want)}`);
  }
  if ('yearRange' in exp && !same(got.yearRange, exp.yearRange)) errs.push(`yearRange: got ${JSON.stringify(got.yearRange)}, want ${JSON.stringify(exp.yearRange)}`);
  if (!('yearRange' in exp) && got.yearRange) errs.push(`yearRange: got ${JSON.stringify(got.yearRange)}, want none`);
  if (!!got.refer !== !!exp.refer) errs.push(`refer: got ${got.refer}`);
  if ('unknown' in exp && !same(got.unknown, exp.unknown)) errs.push(`unknown: got ${JSON.stringify(got.unknown)}, want ${JSON.stringify(exp.unknown)}`);
  if ('corrections' in exp && !same(got.corrections.map(c => ({ from: c.from, to: c.to })), exp.corrections)) errs.push(`corrections: got ${JSON.stringify(got.corrections)}`);
  if (errs.length) { fails++; log('FAIL  ' + q + '\n      ' + errs.join('\n      ')); } else log('ok    ' + q);
}

/* Matching: negation, past vs current, referrals. */
const hits = q => PEOPLE.filter(p => api.matchFacets(p, parse(q))).length;
const MATCH = [['HBS or Wharton alumni not in consulting', 3], ['ex-Google now in VC', 1], ['works at Google', 1], ['people at Google', 3],
  ['Israelis who can refer me to Wiz', 1], ['class of 2020-2023', 3], ['MIT or Wharton founders in fintech, not in NYC', 1], ['גוגל', 3]];
for (const [q, n] of MATCH) { const got = hits(q); if (got !== n) { fails++; log(`FAIL  match "${q}": ${got} people, want ${n}`); } else log(`ok    match "${q}" -> ${n}`); }

/* Chips round-trip: the query rebuilt from the parsed groups parses the same way. */
for (const q of ['HBS or Wharton alumni not in consulting', 'ex-Google now in VC', 'MIT or Wharton founders in fintech, not in NYC', 'class of 2020-2023', 'מייסדים בפינטק בתל אביב']) {
  const a = parse(q), b = parse(api.queryOf(api.queryGroups(a.items), E));
  const sorted = f => JSON.stringify([f.include, f.exclude, f.yearRange], (k, v) => Array.isArray(v) ? [...v].sort() : v);
  if (sorted(a) !== sorted(b)) { fails++; log(`FAIL  round-trip "${q}" -> "${api.queryOf(api.queryGroups(a.items), E)}"`); }
  else log(`ok    round-trip "${q}"`);
}

/* Speed: 1,000 members, parse + match under ~20ms. */
const many = []; for (let i = 0; i < 1000; i++) { const p = PEOPLE[i % PEOPLE.length]; many.push({ ...p, curCompany: p.curCompany ? p.curCompany + (i % 50 ? '' : ' ' + i) : null }); }
const E2 = api.buildEntities({ schools: api.SCHOOLS, industries: api.INDUSTRIES, roles: api.ROLES, locations: api.LOCATIONS, status: api.STATUS, companyAliases: api.COMPANY_ALIASES, he: api.HE_ALIASES, people: many });
const t0 = Date.now(); const R = 20;
for (let r = 0; r < R; r++) { const f = api.parseQuery('MIT or Wharton founders in fintech, not in NYC, ex-Google mckinsy', E2, { nowYear: 2026 }); many.filter(p => api.matchFacets(p, f)); }
const ms = (Date.now() - t0) / R;
if (ms > 20) { fails++; log(`FAIL  speed: ${ms.toFixed(1)}ms per search over 1,000 members`); } else log(`ok    speed: ${ms.toFixed(1)}ms per search over 1,000 members`);

log(fails ? `\n${fails} failing` : `\nAll ${CASES.length + MATCH.length + 6} checks pass`);
if (fails && IS_NODE) process.exit(1);
