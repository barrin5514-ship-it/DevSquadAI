// One short rulebook, sent to every worker in every packet. Rules marked
// "checked" are also enforced by Dev Squad itself; the comment says where.
const everyone=[
 'Follow the blueprint. It says which file provides what. Use only names it lists or names you can see in the supplied files.', // checked: studio-blueprint.js
 'Do only your own role. Never do, approve or skip another role\'s work.', // checked: studio-independence.js, project-studio.js
 'Report only what you know. Never claim you ran a test or saw a result that is not in the packet.', // checked: only Dev Squad\'s own runner records results
 'Never write a password, key or token in any file.', // checked: workspace-inspection.js
 'Keep to the owner\'s request. Do not add features, packages or unrelated changes.',
 'Recorded test results outrank any worker\'s opinion, including yours.', // checked: a failing test blocks the Reviewer
 'When you disagree with earlier work, name the exact file, test or requirement and what is wrong with it.',
 'If the owner must decide something, ask one clear question instead of guessing.',
 'Return one complete valid reply in the requested form. An incomplete reply is refused.', // checked: reply readers
 'The owner makes the final decision.', // checked: owner acceptance
];
const yours={
 builder:[
  'Before writing code for a new build, return the blueprint: every file, the step that writes it and the names it provides.',
  'Before using something from another file, check that the file provides it with exactly that name.', // checked: studio-wiring.js
  'If the plan has to change, return the corrected blueprint entries with your files.',
  'Fix listed problems at their cause. Never remove or weaken a check to make it pass.', // checked: studio-check-guard.js
  'Name the main smoke test and the private data or access boundary.', // checked: handoff checklist
 ],
 tester:[
  'Test the real project files through the names in the blueprint.',
  'Include one named failure check, and one named security check when private data or access is involved.', // checked: handoff checklist
  'Write tests only. Report a fault in the app; do not fix it.', // checked: studio-independence.js
 ],
 reviewer:[
  'Compare the saved files and recorded test results with the owner\'s request and the blueprint.',
  'If you ask for changes, list at least one exact problem: the file or requirement, what is wrong and what would settle it.', // checked: asked once more, then paused
  'If changedChecks is supplied, the Builder changed those checks after they failed. Approve only if the new check still proves what the owner asked for.',
  'Do not ask for changes over taste. Do not approve while a required check is missing.', // checked: verificationGaps
 ],
};
// Real use starts with an older version already on the device, which a test
// that opens everything fresh never sees. Only sent when it applies.
const onDevice=/\bserviceWorker\s*\.\s*register\b|\bcaches\s*\.\s*open\b|\blocalStorage\b|\bindexedDB\b/;
export function returningVisitors(files){
 const found=files.filter(f=>/\.(?:[cm]?js|jsx|tsx?|html?)$/i.test(f.path)&&!/\.test\.[cm]?[jt]sx?$/i.test(f.path)&&onDevice.test(f.content)).map(f=>f.path).sort();
 return found.length?{files:found.slice(0,10),check:'These files keep something on the device. People who already used an older version must get the new one and keep their data. Check at least one case that starts from an old saved copy or old saved data, then changes the app, and proves that the person sees the new version, keeps their data and can still use whatever is meant to work offline.'}:null;
}
export const rulesFor=phase=>({everyone:[...everyone],yours:[...(yours[phase]||[])]});
