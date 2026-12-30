import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {randomUUID} from 'node:crypto'

// Load the real dashboard conversations module in a small vm context and keep
// the window object it writes to. No browser, no network, no workers.
function loadConversation(){
  const storage = new Map()
  const window = {
    history: {replaceState(){}},
    location: {hash: ''},
    addEventListener(){},
    scrollTo(){}
  }
  const document = {
    body: {append(){}, querySelectorAll: () => []},
    createElement: () => ({style: {}, setAttribute(){}, append(){}}),
    createTextNode: () => ({}),
    querySelectorAll: () => [],
    getElementById: () => null
  }
  const context = vm.createContext({
    window,
    document,
    crypto: {randomUUID},
    localStorage: {
      getItem(k){return storage.has(k) ? storage.get(k) : null},
      setItem(k, v){storage.set(k, String(v))},
      removeItem(k){storage.delete(k)}
    },
    queueMicrotask(){},
    setTimeout: () => 0,
    clearTimeout(){},
    URL: {createObjectURL: () => 'blob:fixture', revokeObjectURL(){}},
    fetch: () => new Promise(() => {})
  })
  vm.runInContext(
    fs.readFileSync(new URL('../../src/dashboard/conversations.js', import.meta.url), 'utf8'),
    context
  )
  const conv = window.workspaceConversation
  assert.ok(conv, 'conversations.js must expose window.workspaceConversation')
  return conv
}

// ---------------------------------------------------------------------------
// F101
// Promise: src/services/studio-recovery.js failureMessage() — every failure
// code the app can record has a plain-English reason, and the message always
// says earlier saved files were preserved (the owner is never told work was
// lost when it was not).
// ---------------------------------------------------------------------------
test('F101 every recorded failure code has a plain reason that says saved files were preserved', async () => {
  const codes = [
    'owner_stop', 'provider_unavailable', 'auth_missing', 'review_conflict',
    'provider_outage', 'incomplete', 'response_truncated', 'auth_expired',
    'auth_timeout', 'inactivity_timeout', 'connection_error', 'sandbox_error',
    'schema_error', 'usage_limit', 'rate_limit', 'payment_required',
    'insufficient_balance', 'pricing_unverified', 'balance_unverified',
    'prepaid_limit', 'timeout', 'session_limit', 'project_context_incomplete',
    'output_limit', 'body_limit', 'answer_limit'
  ]
  const {failureMessage} = await import('../../src/services/studio-recovery.js')
  for (const code of codes) {
    const msg = failureMessage('deepseek', 'builder', code)
    assert.equal(typeof msg, 'string')
    assert.ok(msg.length > 20, `code ${code} produced a too-short message: ${msg}`)
    assert.match(msg, /Earlier saved files and history were preserved\./,
      `code ${code} must tell the owner saved work is safe: ${msg}`)
    // The generic fallback wording must not leak for a known code.
    assert.doesNotMatch(msg, /inspect the saved error details/,
      `code ${code} fell through to the generic reason: ${msg}`)
  }
  // An unknown code still gets a safe, truthful message.
  const unknown = failureMessage('deepseek', 'builder', 'some_new_code')
  assert.match(unknown, /Earlier saved files and history were preserved\./)
  assert.match(unknown, /inspect the saved error details/)
})

// ---------------------------------------------------------------------------
// F102
// Promise: src/dashboard/conversations.js plainFailure() — a usage/rate limit
// is reported as "could not finish", never as a failed test, and the owner is
// pointed at Team or retry. This is the wording the owner actually reads.
// ---------------------------------------------------------------------------
test('F102 a usage limit is told to the owner as "could not finish", not as a failed test', () => {
  const conv = loadConversation()
  const state = {
    phase: 'tester',
    failure: {agent: 'nemotron', phase: 'tester', code: 'usage_limit'}
  }
  const text = conv.plainFailure(state)
  assert.match(text, /NVIDIA Nemotron could not finish the tester step\./,
    `unexpected wording: ${text}`)
  assert.match(text, /Your saved files are safe\./)
  assert.match(text, /Check Team or retry the step\./)
  assert.doesNotMatch(text, /failed test/i,
    'a usage limit must never be described as a failed test')
})

// ---------------------------------------------------------------------------
// F103
// Promise: src/dashboard/conversations.js plainFailure() — when no independent
// worker can take over, the owner is told independence is the reason, not
// given a vague "check Team".
// ---------------------------------------------------------------------------
test('F103 no independent fallback is explained as an independence problem', () => {
  const conv = loadConversation()
  const state = {
    phase: 'reviewer',
    failure: {
      agent: 'claude-code',
      phase: 'reviewer',
      code: 'review_conflict',
      fallbackDecision: {reason: 'no_eligible_worker', candidates: [{code: 'review_conflict'}]}
    }
  }
  const text = conv.plainFailure(state)
  assert.match(text, /No available independent worker could take over the reviewer step\./,
    `unexpected wording: ${text}`)
  assert.match(text, /Your findings and saved files are safe\./)
  assert.match(text, /Check Team before retrying\./)
})

// ---------------------------------------------------------------------------
// F104
// Promise: src/dashboard/conversations.js plainFailure() — an unreadable reply
// says no project files from that step were saved, so the owner does not
// believe a broken reply changed their project.
// ---------------------------------------------------------------------------
test('F104 an unreadable reply says no files from that step were saved', () => {
  const conv = loadConversation()
  const state = {
    phase: 'builder',
    failure: {agent: 'deepseek', phase: 'builder', code: 'schema_error', message: 'invalid JSON in reply'}
  }
  const text = conv.plainFailure(state)
  assert.match(text, /DeepSeek sent a reply Dev Squad could not read, so no project files from that step were saved\./,
    `unexpected wording: ${text}`)
  assert.match(text, /Retry this step or open the details\./)
})

// ---------------------------------------------------------------------------
// F105
// Promise: src/dashboard/conversations.js plainFailure() — an unknown worker
// outcome is never presented as a normal pause; the owner is told completion
// could not be confirmed and no new files were accepted.
// ---------------------------------------------------------------------------
test('F105 an unknown worker outcome is reported as unconfirmed, not a normal pause', () => {
  const conv = loadConversation()
  const state = {
    phase: 'builder',
    failure: {agent: 'deepseek', phase: 'builder', code: 'connection_error'},
    writeAccess: {status: 'released', unknownOutcome: true}
  }
  const text = conv.plainFailure(state)
  assert.match(text, /Dev Squad could not confirm completion\. No new files from that step were accepted\./)
  assert.match(text, /Check the saved details before retrying\./)
})

// ---------------------------------------------------------------------------
// F106
// Promise: src/dashboard/conversations.js plainEvent() — a test result that
// did not run is never shown as a pass; the owner sees "did not run. No pass
// was recorded."
// ---------------------------------------------------------------------------
test('F106 a test result that did not execute is never shown as a pass', () => {
  const conv = loadConversation()
  const event = {
    kind: 'test_results',
    content: {tests: {executed: false, passed: false, summary: 'No tests found'}}
  }
  const text = conv.plainEvent(event)
  assert.match(text, /The independent tests did not run\. No pass was recorded\./)
  assert.doesNotMatch(text, /passed\./i, 'must not claim a pass when nothing ran')
})

// ---------------------------------------------------------------------------
// F107
// Promise: src/dashboard/conversations.js plainEvent() — a repair council that
// could not agree is shown as "no change was applied", so the owner does not
// think a fix landed.
// ---------------------------------------------------------------------------
test('F107 a council disagreement is shown as no change applied', () => {
  const conv = loadConversation()
  const event = {
    kind: 'repair_council_result',
    content: {outcome: 'disagreement', synthesis: {why: 'two different causes'}}
  }
  const text = conv.plainEvent(event)
  assert.match(text, /The squad could not agree on a fix\. No change was applied\./)
})

// ---------------------------------------------------------------------------
// F108
// Promise: src/dashboard/conversations.js plainEvent() — a provider handoff
// names both the worker that could not continue and the one that took over,
// so the owner knows who is now doing the work.
// ---------------------------------------------------------------------------
test('F108 a provider handoff names the worker that stopped and the one that took over', () => {
  const conv = loadConversation()
  const event = {
    kind: 'provider_switched',
    content: {from: 'codex-personal', to: 'claude-code', phase: 'tester'}
  }
  const text = conv.plainEvent(event)
  assert.match(text, /Codex \(Personal\) could not continue\. Claude Code took over the tester step automatically\./)
})

// ---------------------------------------------------------------------------
// F109
// Promise: src/dashboard/conversations.js statusLabel() — a paused handoff is
// labelled "Handoff paused", and a released unknown outcome is labelled
// "Completion unconfirmed", so the owner is not shown a plain "Paused".
// ---------------------------------------------------------------------------
test('F109 status labels tell the owner when a handoff is paused or completion is unconfirmed', () => {
  const conv = loadConversation()
  const handoff = conv.statusLabel({
    status: 'paused',
    state: {failure: {code: 'handoff_recovery'}}
  })
  assert.equal(handoff, 'Handoff paused')

  const unconfirmed = conv.statusLabel({
    status: 'paused',
    state: {writeAccess: {status: 'released', unknownOutcome: true}}
  })
  assert.equal(unconfirmed, 'Completion unconfirmed')

  // A plain pause with no special condition still reads "Paused".
  const plain = conv.statusLabel({status: 'paused', state: {}})
  assert.equal(plain, 'Paused')
})

// ---------------------------------------------------------------------------
// F110
// Promise: src/dashboard/conversations.js warningState() — a saved failure
// from an earlier assignment is historical and must not raise a current
// warning banner; a current failure on the assigned worker does.
// ---------------------------------------------------------------------------
test('F110 a historical failure from a previous assignment does not raise a current warning', () => {
  const conv = loadConversation()
  const historical = conv.warningState({
    status: 'paused',
    state: {
      phase: 'tester',
      roles: {builder: 'deepseek', tester: 'claude-code', reviewer: 'claude-code'},
      failure: {agent: 'nemotron', phase: 'tester', code: 'usage_limit'},
      alert: 'Work paused: usage limit'
    }
  })
  assert.equal(historical.historical, true)
  assert.equal(historical.visible, false,
    'a failure from a worker no longer assigned must not show a current warning')

  const current = conv.warningState({
    status: 'paused',
    state: {
      phase: 'tester',
      roles: {builder: 'deepseek', tester: 'claude-code', reviewer: 'claude-code'},
      failure: {agent: 'claude-code', phase: 'tester', code: 'usage_limit'},
      alert: 'Work paused: usage limit'
    }
  })
  assert.equal(current.historical, false)
  assert.equal(current.visible, true,
    'a failure on the currently assigned worker must show a warning')
})
