// SIMULATED DOM and local API replies. Execute dashboard functions unchanged.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const script=name=>fs.readFileSync('src/dashboard/'+name+'.js','utf8')
function screen(data={}){
 let focus=null
 function element(tag){
  return {tag,children:[],isConnected:true,append(...nodes){this.children.push(...nodes)},
   replaceChildren(...nodes){this.children=nodes},focus(){focus=this},
   get textContent(){return [this.label,...this.children.map(n=>n.textContent)].join(' ')},
   set textContent(v){this.label=v}}
 }
 const root=element('main'),toggle=element('button')
 const context=vm.createContext({window:{scrollTo(){}},document:{createElement:element,getElementById:id=>id==='projects-toggle'?toggle:null},
  draw(){},api:async route=>{if(route==='/settings/webhook')return {configured:false,enabled:false}
   if(route==='/studio/model-health')return {source:'local',thresholds:[],workers:[]}
   throw Error('Unexpected request') }})
 const needed=['el','add','p','panel','empty','callout','button','go','showProjects','badge','date','usageFor','mountModelHealth','teamView']
 const lines=script('dashboard').split(/\r?\n/)
 vm.runInContext(lines.filter(l=>/^const (\$|state|names)=/.test(l)||needed.some(n=>l.startsWith('function '+n+'('))).join('\n')+'\nglobalThis.session=state',context)
 context.session.data=data
 vm.runInContext(script('history'),context)
 return {ui:context,history:context.window.workspaceHistory,root,toggle,focused:()=>focus}
}
test('generation unverified never gets the green verified badge',()=>{
 assert.doesNotMatch(screen().ui.badge('CATALOG_VERIFIED_GENERATION_UNVERIFIED').className,/good/)
})
test('invalid saved hello time gets a readable fallback in Settings',()=>{
 const {ui,root}=screen({bigThree:{connections:{last:{created_at:'bad-date',result:[{agent:'codex',ok:true}]}}}})
 ui.teamView(root)
 assert.doesNotMatch(root.textContent,/Invalid Date/)
})
test('one call with unknown tokens uses singular labels',()=>{
 assert.match(screen({usage:[{model:'m',total_tokens:null}]}).ui.usageFor('m'),/1 recorded call\b.*1 unknown token total\b/)
})
test('filtered project with no tasks explains the empty list',()=>{
 const {history,root}=screen()
 history.tasks(root,{taskProjectFilter:'a',data:{studio:{projects:[{id:'a',name:'Alpha'}],chats:[{project_id:'b'}]}}})
 assert.match(root.textContent,/no .*tasks|nothing|empty/i)
})
test('long matching titles retain their distinguishing suffixes',()=>{
 const {history,root}=screen()
 const chats=['North','South'].map(end=>({title:'山'.repeat(150)+end,status:'paused'}))
 history.tasks(root,{data:{studio:{chats,projects:[]}}})
 assert.match(root.textContent,/North.*South/)
})
test('opening projects moves keyboard focus to its toggle',()=>{
 const {ui,toggle,focused}=screen()
 ui.showProjects()
 assert.equal(focused(),toggle)
})
test('fresh Settings marks all three main worker connections as needing setup',()=>{
 const {ui,root}=screen()
 ui.teamView(root)
 assert.equal(root.textContent.match(/SETUP REQUIRED/g)?.length,3)
})
test('a failed hello after installation is not labelled as a reply',()=>{
 const {ui,root}=screen({bigThree:{connections:{claudeInstalled:true,last:{result:[{agent:'claude',ok:false}]}}}})
 ui.teamView(root)
 assert.doesNotMatch(root.textContent,/hello replied/)
})
test('unconfigured messenger help does not imply a handoff token is installed',async()=>{
 const {history,root}=screen()
 await history.tools(root)
 assert.match(root.textContent,/messenger[^.]*\b(if|requires|needs|not configured|when|setup)\b/i)
})
test('empty Zapier setup labels both configuration and delivery',async()=>{
 const {history,root}=screen()
 await history.tools(root)
 assert.match(root.textContent,/Saved webhook: not configured.*delivery disabled/)
})

