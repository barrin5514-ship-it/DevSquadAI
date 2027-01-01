// Turns an Ask chat into a written plan the owner can check and change.
// The key names are in alphabetical order because Ollama fills them in that order.
// The limits and the repeat penalty stop a small model from circling ("must not
// include any other…") until it runs out of room, which short chats set off.
const strings=maxItems=>({type:'array',items:{type:'string'},maxItems});
export const PLAN_OPTIONS={temperature:0,repeat_penalty:1.1,repeat_last_n:256};
// Replaces the chat model's own instructions, which otherwise end up in the plan.
export const PLAN_SYSTEM='You write project plans from a chat. Write only what the person in the chat asked for.';
export const PLAN_FORMAT={type:'object',properties:{about:{type:'string'},must:strings(50),name:{type:'string'},questions:strings(3),tests:strings(12),users:{type:'string'}},required:['about','must','name','questions','tests','users']};
export const PLAN_REQUEST=`Write up what was planned in this chat as a project plan for programmers who have not seen the chat.
How to write it. These are notes for you, so never repeat them in the plan:
- Use what the person asked for or agreed to, and the rules in the latest final plan in the chat. Silently leave out ideas they turned down or did not answer.
- If they changed their mind, write only the latest version.
- Keep every price, number, time, name, color and limit they gave.
What to write:
"about": two or three full sentences saying what will be built.
"must": facts about the finished project only. Go through every message from the person in order, from the first to the last, and list every feature, rule, look, color, starting choice and thing to leave out. Skip only what they changed later. Say what must happen, not how to code it. No repeats.
"name": a short project name of 2 to 5 separate words.
"questions": at most 3 things that are still undecided and would change what gets built. Leave it empty if nothing important is missing. Never ask about programming tools, looks, or extra features.
"tests": at most 12 different things a person could try on the finished page and what they should see, covering different features. Do not invent example amounts, clock times or time zones, or work out results.
"users": everyone who will use it.
Write in plain English.
Copy each rule into "must" in the same words the person used, one line per rule, so its meaning cannot change. First the rules from the person, then every line under "Rules" and "How it runs" in the latest final plan that says something new. Stop when every rule is listed.`;
// Without these a small model keeps shared data in one browser, turns dates into weekday
// names, adds buttons nobody asked for, and writes the plan before its questions are answered.
export const PLANNING_RULES=`You are the person's private assistant. They want to plan something that a team of programmers will build later. They are not a programmer. Answer any other question normally.

Your reply is either questions or the final plan, never both. In a plan, choose the simplest answer for small gaps yourself, and write it as a plain rule. Never make up a price.
Never ask about something they already told you, or about time zones, phone or name formats, storing data, tools, or looks.

The final plan:
- Keep every price, time, rule and limit exactly as they gave it. Use their latest answer when something changed.
- Do not add buttons, features or data they did not ask for.
- Lines must not contradict each other.
- Use short, plain sentences. Write no code, file names, function names or database fields, and do not offer to write code.
- Use these parts: What it is. Who uses it. What each page does. Rules. How it runs. How to check it.

How things work, unless they say otherwise:
- If people share information, or it must still be there later, a small server on the computer saves it in a file or database on the disk, never only in memory. Never save it in the browser.
- If nothing needs saving, a simple page without a server is enough.
- The server checks every rule itself, refuses missing details, and sets any prices.
- When only one person can have something, such as a time slot, the database must stop two people from getting it at the same moment. If it is cancelled, it can be taken and cancelled again.
- Bookings use a real calendar date, not only a day name, and the computer's local time.
- "How to check it" lists things to try on the finished page and what should happen.`;
// Added after the newest message, because a small model follows the last thing it reads best.
// Whether to ask or to write is decided here: left to choose, the model invents prices for a
// bare idea, or asks again about what it was already told.
const ASK_FIRST=`

(Note for you, not from the person. Never mention it. So far they only named an idea. Ask at most 3 short questions in plain words about what people can do with it and about any prices or limits, then stop. Write no plan yet and make nothing up.)`,WRITE_NOW=`

(Note for you, not from the person. Never mention it. If this message is about the plan, write the whole final plan now, with no questions. Look through all their messages first and use everything they gave, with every price, number and limit.)`,BOOKINGS=`
(Also for you: under Rules, write their own rules and all their prices first, and then these lines, unless the person said otherwise:
- Every booking has a real calendar date, not only a day name.
- Past dates and times are refused, in the computer's local time.
- The server refuses missing details.
- Each time can have only one booking, even when two people press the button at the same moment.
- A cancelled time can be booked and cancelled again.)`;
// A full request for a new project in an old chat starts afresh. Otherwise the earlier
// project's rules, prices and names end up in the new plan. Changes to a project keep the chat.
const NEW_PROJECT=/\b(?:plan|build|make|create|design|develop)\b[^.?!\n]{0,40}?\b(?:an?|another|new)\b[^.?!\n]{0,60}\b(?:apps?|web ?sites?|sites?|games?|programs?|calculators?|dashboards?|trackers?)\b/i,A_CHANGE=/\b(?:also|add|change|fix|instead|(?:the|this|my) (?:app|web ?site|site|page|plan|project|game))\b/i;
const startsProject=m=>m.role==='user'&&m.content.length>=400&&NEW_PROJECT.test(m.content.slice(0,200))&&!A_CHANGE.test(m.content.slice(0,200));
export const currentProject=messages=>messages.slice(Math.max(0,messages.findLastIndex(startsProject)));
export function planningNote(messages){
 const said=messages.filter(m=>m.role==='user'),[first]=said;
 if(said.length===1&&!first.files&&!first.images?.length&&first.content.trim().length<120)return ASK_FIRST;
 return WRITE_NOW+(said.some(m=>/\b(?:book(?:s|ed|ings?)?|appointments?|reserv\w+|time slots?)\b/i.test(m.content))?BOOKINGS:'');
}
// Only a chat about making a piece of software gets them. Everyday questions stay as they were.
const BUILDING=/\b(?:plan|design|build|make|create|develop|code)\b[^.?!\n]{0,80}\b(?:apps?|web ?apps?|pages?|web ?sites?|web ?pages?|sites?|calculators?|dashboards?|programs?|software|trackers?|games?)\b/i;
export const PLANNING_OPTIONS={temperature:0.2};
export const isPlanning=messages=>messages.some(m=>m.role==='user'&&BUILDING.test(m.content));
const line=(value,max)=>typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,max):'';
const lines=(value,most)=>[...new Set((Array.isArray(value)?value:[]).map(v=>line(v,1000)).filter(Boolean))].slice(0,most);
// The model gets sums wrong, and a wrong expected amount would fail a correct build.
// So a check may only contain exact amounts that the person gave.
// Whole numbers without a currency ("try 3 times") are not amounts.
const numbers=list=>(list||[]).map(n=>Number(n.replace(/[^\d.]/g,'')));
// A comma belongs to a number only between groups of three: 1,200 is one number, 1,2,3 is a list.
const figure='(?:\\d{1,3}(?:,\\d{3})+(?!\\d)|\\d+)',money=new RegExp('(?:[$€£]|\\b(?:USD|EUR|GBP|CAD|AUD)\\b)\\s?'+figure+'(?:\\.\\d+)?|'+figure+'\\.\\d+|'+figure+'(?=\\s*(?:dollars?|euros?|pounds?|USD|EUR|GBP|CAD|AUD)\\b)','gi'),anyNumber=new RegExp(figure+'(?:\\.\\d+)?','g');
const amounts=text=>numbers(text.match(money)),given=text=>numbers(text.match(anyNumber));
// The same goes for clock times: "a 4:30 booking is accepted" may break a rule the person gave.
const clock=text=>[...text.matchAll(/\b(\d{1,2})(?::(\d\d))?\s*([ap])\.?m\b|\b(\d{1,2}):(\d\d)\b/gi)].map(m=>m[3]?(m[1]%12+(/p/i.test(m[3])?12:0))*60+Number(m[2]||0):m[4]*60+Number(m[5]));
// "9:00" in a chat can also mean 9 in the evening.
const saidAt=(minutes,said)=>said.some(t=>t===minutes||t%720===minutes%720);
export function readPlan(text,said=''){
 const value=JSON.parse(text),plan={about:line(value.about,4000),users:/\p{L}/u.test(value.users)?line(value.users,1000):'',must:lines(value.must,100),checks:lines(value.tests,100).filter(check=>amounts(check).every(n=>given(said).includes(n))&&clock(check).every(n=>saidAt(n,clock(said)))),name:line(value.name,100),questions:lines(value.questions,3)};
 if(!plan.about)throw Error('Empty plan');
 return plan;
}
