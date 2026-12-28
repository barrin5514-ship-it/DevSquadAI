// Turns an Ask chat into a written plan the owner can check and change.
// The key names are in alphabetical order because Ollama fills them in that order.
const strings={type:'array',items:{type:'string'}};
export const PLAN_FORMAT={type:'object',properties:{about:{type:'string'},must:strings,name:{type:'string'},questions:strings,tests:strings,users:{type:'string'}},required:['about','must','name','questions','tests','users']};
export const PLAN_REQUEST=`Write up what was planned in this chat as a project plan for programmers who have not seen the chat.
How to write it. These are notes for you, so never repeat them in the plan:
- Use only what the person asked for or agreed to. Silently leave out ideas they turned down or did not answer.
- If they changed their mind, write only the latest version.
- Keep every price, number, time, name, color and limit they gave.
What to write:
"about": two or three full sentences saying what will be built.
"must": facts about the finished project only. Go through every message from the person in order, from the first to the last, and list every feature, rule, look, color, starting choice and thing to leave out. A long list is fine. Skip only what they changed later. No repeats.
"name": a short project name of 2 to 5 separate words.
"questions": at most 3 things that are still undecided and would change what gets built. Leave it empty if nothing important is missing.
"tests": at most 12 different things a person could try on the finished page and what they should see, covering different features. Do not invent example amounts or work out results.
"users": everyone who will use it.
Write in plain English.`;
const line=(value,max)=>typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,max):'';
const lines=(value,most)=>[...new Set((Array.isArray(value)?value:[]).map(v=>line(v,1000)).filter(Boolean))].slice(0,most);
// The model gets sums wrong, and a wrong expected amount would fail a correct build.
// So a check may only contain exact amounts that the person gave.
const amounts=text=>text.match(/\d+\.\d+/g)||[];
export function readPlan(text,said=''){
 const value=JSON.parse(text),plan={about:line(value.about,4000),users:line(value.users,1000),must:lines(value.must,100),checks:lines(value.tests,100).filter(check=>amounts(check).every(n=>amounts(said).includes(n))),name:line(value.name,100),questions:lines(value.questions,3)};
 if(!plan.about)throw Error('Empty plan');
 return plan;
}
