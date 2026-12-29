// Skills that come with Dev Squad. Plain know-how, no commands and no links.
const skill=(id,name,words,lines)=>({id:'ready-'+id,name,words,text:lines.map(line=>'- '+line).join('\n')});
export const readyMade=[
 skill('bookings','Bookings and time slots','booking, book, appointment, reservation, time slot, schedule, calendar',[
  'Check that a slot is free at the moment of saving, in the same step that saves it. Two people can press the button at the same time.',
  'Two visits overlap when each starts before the other ends. A visit that starts exactly when another ends is fine.',
  'Refuse times in the past, on closed days and outside opening hours. Say why, and keep what the person typed.',
  'Store each time with one clear rule about the time zone. Test the last slot of the day and a day when clocks change.',
  'Pressing the button twice makes one booking. Show a clear confirmation with the date, time and what was booked.',
  'Say how a booking is changed or cancelled, and free the slot again when it is.',
 ]),
 skill('saved','Saved information','save, saved, database, storage, records, history, inventory, stock',[
  'Decide where information is kept and say so. Information kept in one browser is not seen on another device.',
  'Read saved information defensively. Missing, old or damaged entries must not stop the page from opening.',
  'When the shape of saved information changes, carry the old entries over. Test by starting from an old copy.',
  'Tell the person when saving fails. Never show "saved" before it is true.',
  'Ask before deleting, and make clear what will be lost.',
  'Two open tabs or two people can change the same entry. Do not let the older copy silently win.',
 ]),
 skill('offline','Pages that work offline','offline, installable, install on, pwa, service worker, no internet',[
  'Ask the network first for the page itself and use the saved copy only when the network fails, so updates arrive.',
  'Change the name of the saved copy with every release and delete old copies when the new one starts.',
  'List every file the page needs. One missing file can make the whole offline copy fail.',
  'Never keep private answers from a server in the offline copy.',
  'Test three cases: a first visit, no connection after one visit, and a returning visitor who has the old version.',
 ]),
 skill('money','Prices, tips and totals','price, tip, tax, total, invoice, discount, payment, cost, checkout, calculator',[
  'Do the arithmetic in whole cents. Decimal numbers lose cents.',
  'Decide where rounding happens and do it once. The parts must add up to the total shown.',
  'When an amount is split, give the leftover cents to someone and say who.',
  'Accept what people type, such as $1,234.50 or .5, and refuse negative or unreadable amounts with a clear message.',
  'Test zero, one cent, a very large amount and an uneven split.',
  'Never ask for or store card numbers. If payment is needed, use a payment service and say it must be set up by the owner.',
 ]),
 skill('signin','Staff sign-in','sign in, sign-in, login, log in, password, staff, admin, account, permission',[
  'Check who the person is on the server for every private page and every action. Hiding a button is not protection.',
  'Store only a salted, slow hash of a password. Never put a password, key or first account in the code.',
  'Give the same message for an unknown name and a wrong password. Slow down repeated tries.',
  'Use a random session in a cookie marked HttpOnly and SameSite, end it on sign-out, and let it expire.',
  'Test a signed-out visitor, a signed-in person without permission, and an expired session, each by calling the address directly.',
  'Say how the first account is made and how someone who forgot a password gets back in.',
 ]),
 skill('forms','Forms people can finish','form, contact, sign up, signup, register, questionnaire, survey, order form',[
  'Give every field a visible label. Put the message about a mistake next to the field, and move to the first one.',
  'Keep everything the person typed when something is refused.',
  'Check answers on the page for speed and again where they are saved for safety.',
  'Use the right field types, so a phone shows the right keyboard and can fill in details.',
  'Block a second press while the first is being sent, and always show how it ended.',
  'Everything must work with the keyboard alone and at phone width.',
 ]),
 skill('reports','Lists, search and reports','report, dashboard, search, filter, export, csv, chart, list of',[
  'Show something useful when there is nothing yet, when nothing matches and while loading.',
  'Say what period and which entries a number covers. The numbers on the page and in the export must match.',
  'Decide if the last day of a period is included, and test an entry on that day.',
  'In a CSV, quote commas, quotes and line breaks, and make a cell that starts with = + - or @ harmless.',
  'Try it with no entries, one entry and a few thousand.',
 ]),
];
