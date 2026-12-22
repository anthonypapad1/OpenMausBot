// The only words a session note may hold (src: common English for how a piece of work went, and a real estate agent's kinds
// of work). Security: given names, surnames and street names that are also words (grace, mark, bill, hill, rose, park, main,
// oak, may, hunter) are left out on purpose, so a note that needs one is dropped.
const BASE = `
a about above accept access account across act action active activity actually add address adjust after again against ago ahead ai
all allow almost along already also although always am among amount an analysis and another answer any anyone anything apart
app apparent appear apply appointment approach approve are area around arrange arrive as ask assistant at attach
attachment attempt attention automatic automation available avoid aware away
back background bad balance base basic be became because become been before began begin behind being below best better
between big bit blank block both break brief briefly bring broke broken browser budget build building built bulk business busy but
buyer by
calendar call came can cancel cannot card care case catch category cause certain change chat check checklist choice choose
chose clarify clean clear clearly client close closing code collect come comment common communicate company compare
comparison complete completely compliance computer concern confirm confirmation conflict confuse confusing connect connection
consider consistent contact contain content context continue contract control conversation convert copy correct correctly
correction cost could count couple course cover create creation current currently custom customer cut
daily data date day deadline deal decide decision deep default delay delete deliver depend describe description desk detail
determine did differ difference different difficult direct direction disclosure disconnect discuss do document does done double
down download draft drive drop due duplicate during
each earlier early easily easy edit effort eight either else email empty end engine enough ensure enter entire entry error
especially estate estimate even event eventually ever every everything exact exactly example except exchange exist expect
expense expire explain explanation export extra extract
fact fail failure fairly false far fast feature feedback feel felt few field figure file fill final finally find fine finish first fit five
fix flow focus follow followed for form format forward found four free frequent friendly from front full fully function further future
gap gather gave general generate get give given go goal goes going gone good got great group guess guide
had half hand handle happen happy hard has have he heading headline help helpful her here high him his hit hold home hour
house how however
i idea identify if image import important improve in include incomplete incorrect information initial input insert inside inspection
instead instruction interest into introduce invoice is issue it item its itself
job join just
keep kept key kind knew know known
label lack language large last late later latest lead learn least leave left length less let letter level like likely limit line link list
listing little live load local locate location log login long longer look lose loss lost lot low
made mail make manage manual manually many marketing match matter me mean meant meeting mention menu message met
method middle might minor minute miss missing mistake mode model moment month monthly more morning mortgage most mostly
move much multiple must my
name near nearly necessary need needed neither never new next nine no nobody none nor normal not note nothing notice now
number
object obtain obvious of off offer office often ok okay old on once one only onto open opening option or order organize original
other our out outcome outline output outside over overall overview own
page paper paperwork paragraph part partial partially particular party pass past pattern pause pay payment pdf people per
percent perfect perhaps period permission person personal phone photo phrase pick piece place plain plan platform please
plus point polish poor portal position possible post potential practice prefer prepare present pretty prevent preview previous
probably problem procedure proceed process produce product professional profile progress project prompt proof proper
properly property proposal propose provide publish pull purpose push put
quality question quick quickly quiet quite quote
ran rate rather reach read reader ready real realize really reason receive recent recently recommend record recover red reduce
refer reference refine refuse regard regular reject related relevant remain remember remind reminder remove rename repeat
repeatedly replace reply report request require research reset resolve respond response rest result retry return review revise
revision rewrite right roughly round routine row rule run
said same sample satisfy save saw say schedule screen script search second section see seem seen select sell seller send
sense sent sentence separate sequence series serve service session set setting setup seven several share she sheet short
shorten should show showing side sign signature similar simple simply since single site situation six skip slightly slow slowly
small smooth smoothly so social software some someone something sometimes soon sort source space specific spell spend
split spreadsheet stage standard start state statement status stay step still stop store structure stuck style subject submit
succeed success successful successfully such suggest suggestion summarize summary support suppose sure switch system
table take taken talk target task team tell template ten term test text than thank that the their them themselves then there
therefore these they thing think third this those though thought three through throughout time timeline timing title to today
together told tomorrow tone too took tool top topic total touch toward track transaction transfer translate tried trigger trouble true
try turn twice two type typical
unable unclear under understand understood unexpected unfinished unknown unless until unusual up update upload upon us
usable use used useful user usual usually
valid value various vendor verify version very via view visible visit voice
wait want was way we web website week weekly well went were what when where whether which while who whole why 
window wish with within without word work workflow worth would write written wrong wrote
year yes yesterday yet you your yourself zero
buyers sellers agent agents broker brokerage brokers appraisal lender lenders lending loan loans title escrow earnest escrowed
contingency contingencies addendum amendment counteroffer commission closings walkthrough showings newsletter
flyer flyers brochure postcard caption captions hashtag hashtags bedroom bathroom kitchen garage yard neighborhood
inbox folder spam unread subject recipient signature esign spreadsheet formatting formatted scanned scan signed initialed
summarized organized unanswered reworded rephrased proofread
warm item repair misunderstand misunderstood misread mislabel invent assume assumption correction apology apologize attempted
abandon accurate accuracy adjust appeal appropriate arrival attractive audience awkward blurry bullet button campaign cautious cite
click column combine concise confident consult convince crash crop cute deadline decline dense dependable detailed double duration
efficient elegant emphasis encourage enthusiastic excel expected factual false familiar fancy fetch filter flag flat formal
generic gentle grammar guidance highlight hallway hesitate history human ideal ignore illustrate inaccurate inconsistent informal inquiry
insist install interrupt investigate irrelevant layout lengthy literal locked logic luxury mild misplace mismatch modest monitor
narrow neat notes notify occupy offline online opinion outdated overlap overly overwhelm patient pending phrasing polite
precise pressure previously priority private promise punctuation random raw reachable reasonable reassure reliable reluctant
remaining rental renter tenant landlord lease rephrase reschedule resend reuse robotic rough salesy scope scratch scroll seasonal
serious signal skill slide sloppy slot specifics stale stall stiff straightforward strategy strong subtle suitable summaries suspicious
tab tag technical tidy timely tiny tolerate tour trim trust typo unanswered undo unhappy unlock unnecessary unrelated unsure unusable
urgent vague weak wide wizard wording zoom buyer seller lender broker higher lower larger smaller shorter longer clearer simpler
easier harder faster slower cleaner newer older closer stronger weaker warmer softer friendlier reader writer helper folder reminder header
footer user computer number order
isn't wasn't didn't doesn't don't couldn't wouldn't can't won't hasn't haven't hadn't weren't aren't it's that's there's
didnt couldnt wasnt cant wont
`;
export const NOTE_WORDS = new Set(BASE.trim().split(/\s+/));

/** Surnames that would pass as a listed word with an ending on it. */
const SURNAMES = new Set(["wells", "fields", "downs", "goods", "givens"]);
const DOUBLED = /([bdgklmnprt])\1$/;
/** A listed word, or one with a plain English ending on it. */
export function noteWord(word) {
  if (NOTE_WORDS.has(word)) return true;
  if (SURNAMES.has(word)) return false;
  const stems = [];
  if (word.endsWith("'s")) stems.push(word.slice(0, -2));
  for (const [ending, least] of [["s", 3], ["es", 3], ["ed", 3], ["d", 3], ["ing", 3], ["ly", 3]]) {
    if (word.endsWith(ending) && word.length - ending.length >= least) {
      const stem = word.slice(0, -ending.length);
      stems.push(stem);
      if (ending === "ing" || ending === "ed") stems.push(`${stem}e`, ...(DOUBLED.test(stem) ? [stem.slice(0, -1)] : []));
      if (stem.endsWith("i")) stems.push(`${stem.slice(0, -1)}y`);
    }
  }
  return stems.some(stem => NOTE_WORDS.has(stem));
}
