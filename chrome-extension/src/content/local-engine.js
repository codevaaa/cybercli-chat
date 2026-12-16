// Offline rule engine. Runs on every keystroke, so it is regex only and
// allocation-light. Every issue carries source: 'local'.
const SPELLING = Object.fromEntries(`teh:the thier:their recieve:receive recieved:received reciept:receipt definately:definitely definatly:definitely
accomodate:accommodate acheive:achieve acheived:achieved beleive:believe beleived:believed calender:calendar collegue:colleague concious:conscious
embarass:embarrass embarassed:embarrassed enviroment:environment existance:existence foriegn:foreign goverment:government grammer:grammar gaurd:guard
harrass:harass independant:independent liason:liaison maintainance:maintenance neccessary:necessary necessary:necessary noticable:noticeable
occassion:occasion occured:occurred occurence:occurrence persistant:persistent privelege:privilege publically:publicly reccomend:recommend
refered:referred relevent:relevant succesful:successful succesfully:successfully tommorow:tomorrow tomorow:tomorrow truely:truly unfortunatly:unfortunately
wierd:weird writen:written alot:a lot seperate:separate seperately:separately untill:until wich:which wiht:with adn:and becuase:because becasue:because
beacuse:because befor:before begining:beginning buisness:business bussiness:business comming:coming commitee:committee compatable:compatible
completly:completely definitly:definitely dissapear:disappear dissapoint:disappoint eigth:eighth embarasing:embarrassing experiance:experience
finaly:finally freind:friend freinds:friends fourty:forty happend:happened hieght:height immediatly:immediately importent:important intresting:interesting
knowlege:knowledge lenght:length libary:library lisence:license mispell:misspell morgage:mortgage nessesary:necessary neice:niece ocasionally:occasionally
oppurtunity:opportunity paralel:parallel particulary:particularly peice:piece posession:possession prefered:preferred probaly:probably
profesional:professional promiss:promise pronounciation:pronunciation realy:really recomend:recommend rember:remember resistence:resistance
responsability:responsibility rythm:rhythm sieze:seize sincerly:sincerely speach:speech strenght:strength suprise:surprise suprised:surprised
tendancy:tendency therefor:therefore threshhold:threshold twelth:twelfth tyrany:tyranny underate:underrate vaccum:vacuum vehical:vehicle
wellcome:welcome whereever:wherever wether:whether yeild:yield youre:you're dont:don't doesnt:doesn't cant:can't wont:won't isnt:isn't
didnt:didn't wasnt:wasn't couldnt:couldn't shouldnt:shouldn't wouldnt:wouldn't im:I'm ive:I've thats:that's`.split(/\s+/).map(pair => pair.split(':')))

const AGREEMENT = {
  'this are': 'this is', 'that are': 'that is', 'these is': 'these are', 'those is': 'those are', 'he are': 'he is', 'she are': 'she is',
  'it are': 'it is', 'they is': 'they are', 'we is': 'we are', 'you is': 'you are', 'i is': 'I am', 'i are': 'I am', 'i has': 'I have',
  'we has': 'we have', 'they has': 'they have', 'you has': 'you have', 'he have': 'he has', 'she have': 'she has', 'it have': 'it has',
  'he dont': "he doesn't", 'she dont': "she doesn't", 'it dont': "it doesn't",
}
const PHRASES = [
  [/\b(could|should|would|must) of\b/gi, m => `${m[1]} have`, 'grammar', 'Use “have”, not “of”'],
  [/\b(a)\s+(?=[aeio][a-z]{2})(?!one|once)/gi, m => m[1] === 'A' ? 'An' : 'an', 'grammar', 'Use “an” before a vowel sound', true],
  [/\s+([,.;:!?])(?=\s|$)/g, m => m[1], 'punctuation', 'No space before punctuation'],
  [/ {2,}/g, () => ' ', 'punctuation', 'Extra space'],
  [/\b(its)\s+(a|the|an|been|not|very)\b/gi, m => `it's ${m[2]}`, 'grammar', 'Use “it’s” for “it is”'],
  [/\bthen\s+(me|him|her|them|us)\b/gi, m => `than ${m[1]}`, 'grammar', 'Use “than” for comparisons'],
]

const keepCase = (original, replacement) => original === original.toUpperCase() && original.length > 1 ? replacement.toUpperCase()
  : /^[A-Z]/.test(original) ? replacement[0].toUpperCase() + replacement.slice(1) : replacement

function overlaps(list, start, end) { return list.some(issue => start < issue.end && end > issue.start) }

export function localCheck(text, dictionary = []) {
  const issues = []
  const push = (start, original, suggestion, type, reason) => {
    if (original === suggestion || overlaps(issues, start, start + original.length)) return
    issues.push({ start, end: start + original.length, original, suggestion, type, reason, source: 'local' })
  }
  const dict = new Set(dictionary.map(word => word.normalize('NFKC').toLocaleLowerCase()))
  for (const m of text.matchAll(/\b[a-zA-Z]+\b/g)) {
    const lower = m[0].toLowerCase()
    const fix = Object.hasOwn(SPELLING, lower) && SPELLING[lower]
    if (!fix || fix === lower || dict.has(lower)) continue
    push(m.index, m[0], keepCase(m[0], fix), 'spelling', 'Possible misspelling')
  }
  for (const m of text.matchAll(/\b(?:this|that|these|those|he|she|it|they|we|you|i)\s+(?:is|are|has|have|dont)\b/gi)) {
    const fix = AGREEMENT[m[0].toLowerCase().replace(/\s+/g, ' ')]
    if (fix) push(m.index, m[0], keepCase(m[0], fix), 'grammar', 'Check subject–verb agreement')
  }
  for (const m of text.matchAll(/\b([a-zA-Z]+)\s+\1\b/gi)) push(m.index, m[0], m[1], 'grammar', 'Repeated word')
  for (const m of text.matchAll(/\bi\b(?!['’])/g)) push(m.index, m[0], 'I', 'grammar', 'Capitalize the pronoun “I”')
  for (const [pattern, replace, type, reason, article] of PHRASES) {
    for (const m of text.matchAll(pattern)) {
      if (article) { push(m.index, m[1], replace(m), type, reason); continue }
      push(m.index, m[0], replace(m), type, reason)
    }
  }
  for (const m of text.matchAll(/(^|[.!?]\s+)([a-z])(?=([a-z]*)\b)/g)) {
    if (dict.has(m[2] + m[3])) continue
    const start = m.index + m[1].length
    if (start > 0 && /\b(?:e\.g|i\.e|etc|vs|approx)\.\s*$/i.test(text.slice(Math.max(0, start - 8), start))) continue
    push(start, m[2], m[2].toUpperCase(), 'grammar', 'Start the sentence with a capital letter')
  }
  return issues.sort((a, b) => a.start - b.start)
}
