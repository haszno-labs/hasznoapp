import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { fitChat, type ChatItem } from './chat'
import { inputText, parsePrompt, type MachineAgent } from './machine'
import { createRecords } from './record'
import { codexItems, codexTalk } from './record-parse'

/**
 * Lines that Codex 0.180.0 really wrote, and screens it really drew, while it talked to a made-up model on the same
 * computer. Left out: what the reader has no use for (ids of turns, usage, times of the end). Folders have another name.
 * "Direct" is a model that calls its tools itself; the newer ones write a program for one tool, "exec" (code mode).
 */
type Line = [at: string, type: string, payload: object]
const REAL = {
  answer: [
    ['2026-12-25T19:36:42.339Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Szia, köszönj röviden!"}]}],
    ['2026-12-25T19:36:42.342Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeb4-9e63-7f80-bae2-5f7a4ffe9538","content":[{"type":"text","text":"Szia, köszönj röviden!"}]},"started_at_ms":1798227402341}],
    ['2026-12-25T19:36:42.817Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_1_0","content":[{"type":"Text","text":"Szia! **Kész** vagyok.\n\n- első pont\n- második pont"}]},"started_at_ms":1798227402715}],
    ['2026-12-25T19:36:42.821Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Szia! **Kész** vagyok.\n\n- első pont\n- második pont"}]}],
  ],
  command: [
    ['2026-12-25T19:36:58.865Z', 'event_msg', {"type":"task_started"}],
    ['2026-12-25T19:36:58.917Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Listázd a mappát!"}]}],
    ['2026-12-25T19:36:58.921Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeb4-df25-7c82-8513-274e6232a892","content":[{"type":"text","text":"Listázd a mappát!"}]},"started_at_ms":1798227418920}],
    ['2026-12-25T19:36:59.300Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_3_0","content":[{"type":"Text","text":"Megnézem a mappát."}]},"started_at_ms":1798227419260}],
    ['2026-12-25T19:36:59.306Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Megnézem a mappát."}]}],
    ['2026-12-25T19:36:59.312Z', 'response_item', {"type":"function_call","status":"completed","name":"exec_command","arguments":"{\"cmd\":\"ls -1\"}","call_id":"call_probe0001"}],
    ['2026-12-25T19:36:59.423Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"call_probe0001","command":["/bin/bash","-lc","ls -1"],"source":"unified_exec_startup","status":"completed","aggregated_output":"ar.js\nleiras.txt\n","exit_code":0},"started_at_ms":1798227419423}],
    ['2026-12-25T19:36:59.433Z', 'response_item', {"type":"function_call_output","call_id":"call_probe0001","output":"Chunk ID: 8bdce3\nWall time: 0.0001 seconds\nProcess exited with code 0\nOriginal token count: 5\nOutput:\nar.js\nleiras.txt\n"}],
    ['2026-12-25T19:36:59.831Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_4_0","content":[{"type":"Text","text":"Két fájl van: `ar.js` és `leiras.txt`."}]},"started_at_ms":1798227419749}],
    ['2026-12-25T19:36:59.832Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Két fájl van: `ar.js` és `leiras.txt`."}]}],
  ],
  patch: [
    ['2026-12-25T19:37:04.504Z', 'event_msg', {"type":"task_started"}],
    ['2026-12-25T19:37:04.520Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Kérlek, javítsd az árat!"}]}],
    ['2026-12-25T19:37:04.521Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeb4-f508-7a93-8ed5-38cfed2c224a","content":[{"type":"text","text":"Kérlek, javítsd az árat!"}]},"started_at_ms":1798227424521}],
    ['2026-12-25T19:37:04.845Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0002","name":"apply_patch","input":"*** Begin Patch\n*** Update File: ar.js\n@@\n-const ar = 100\n+const ar = 120\n+const afa = 27\n*** End Patch\n"}],
    ['2026-12-25T19:37:05.009Z', 'event_msg', {"type":"item_completed","item":{"type":"FileChange","id":"call_probe0002","changes":{"/home/x/bolt/ar.js":{"type":"update","unified_diff":"@@ -1,2 +1,3 @@\n-const ar = 100\n+const ar = 120\n+const afa = 27\n const nev = \"bögre\"\n"}},"status":"completed"},"started_at_ms":1798227424859}],
    ['2026-12-25T19:37:05.021Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0002","output":"Exit code: 0\nWall time: 0.1 seconds\nOutput:\nSuccess. Updated the following files:\nM ar.js\n"}],
    ['2026-12-25T19:37:05.385Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_6_0","content":[{"type":"Text","text":"Átírtam az árat."}]},"started_at_ms":1798227425343}],
    ['2026-12-25T19:37:05.388Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Átírtam az árat."}]}],
  ],
  exit3: [
    ['2026-12-25T19:37:23.664Z', 'event_msg', {"type":"task_started"}],
    ['2026-12-25T19:37:23.684Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Futtass egy hibás parancsot!"}]}],
    ['2026-12-25T19:37:23.685Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeb5-3fe4-7933-bc91-838bc93d8ac0","content":[{"type":"text","text":"Futtass egy hibás parancsot!"}]},"started_at_ms":1798227443685}],
    ['2026-12-25T19:37:24.008Z', 'response_item', {"type":"function_call","status":"completed","name":"exec_command","arguments":"{\"cmd\":\"echo nem jó >&2; exit 3\"}","call_id":"call_probe0003"}],
    ['2026-12-25T19:37:24.175Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"call_probe0003","command":["/bin/bash","-lc","echo nem jó >&2; exit 3"],"source":"unified_exec_startup","status":"failed","aggregated_output":"nem jó\n","exit_code":3},"started_at_ms":1798227444175}],
    ['2026-12-25T19:37:24.187Z', 'response_item', {"type":"function_call_output","call_id":"call_probe0003","output":"Chunk ID: 7256ff\nWall time: 0.0000 seconds\nProcess exited with code 3\nOriginal token count: 2\nOutput:\nnem jó\n"}],
    ['2026-12-25T19:37:24.566Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_8_0","content":[{"type":"Text","text":"A parancs hibával állt meg."}]},"started_at_ms":1798227444506}],
    ['2026-12-25T19:37:24.571Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"A parancs hibával állt meg."}]}],
  ],
  badPatch: [
    ['2026-12-25T19:37:28.311Z', 'event_msg', {"type":"task_started"}],
    ['2026-12-25T19:37:28.324Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Egy rossz folt jöjjön!"}]}],
    ['2026-12-25T19:37:28.325Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeb5-5204-73a2-8b21-ea76695941d2","content":[{"type":"text","text":"Egy rossz folt jöjjön!"}]},"started_at_ms":1798227448325}],
    ['2026-12-25T19:37:28.674Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0004","name":"apply_patch","input":"*** Begin Patch\n*** Update File: ar.js\n@@\n-const nincs = 1\n+const nincs = 2\n*** End Patch\n"}],
    ['2026-12-25T19:37:28.683Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0004","output":"apply_patch verification failed: Failed to find expected lines in /home/x/bolt/ar.js:\nconst nincs = 1"}],
    ['2026-12-25T19:37:29.040Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_10_0","content":[{"type":"Text","text":"Nem sikerült a javítás."}]},"started_at_ms":1798227448999}],
    ['2026-12-25T19:37:29.041Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Nem sikerült a javítás."}]}],
  ],
  declined: [
    ['2026-12-25T19:37:47.577Z', 'event_msg', {"type":"task_started"}],
    ['2026-12-25T19:37:47.601Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Kérj megint engedélyt!"}]}],
    ['2026-12-25T19:37:47.602Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeb5-9d51-7523-821e-9d267af02b5b","content":[{"type":"text","text":"Kérj megint engedélyt!"}]},"started_at_ms":1798227467602}],
    ['2026-12-25T19:37:47.928Z', 'response_item', {"type":"function_call","status":"completed","name":"exec_command","arguments":"{\"cmd\":\"touch /home/x/kint.txt\",\"sandbox_permissions\":\"require_escalated\",\"justification\":\"Létrehozhatom a kint.txt fájlt a mappán kívül?\"}","call_id":"call_probe0006"}],
    ['2026-12-25T19:37:50.565Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"call_probe0006","command":["/bin/bash","-lc","touch /home/x/kint.txt"],"source":"agent","status":"declined"},"started_at_ms":1798227467941}],
    ['2026-12-25T19:37:50.570Z', 'response_item', {"type":"function_call_output","call_id":"call_probe0006","output":"Wall time: 2.6 seconds\naborted by user"}],
    ['2026-12-25T19:37:50.580Z', 'event_msg', {"type":"turn_aborted","reason":"interrupted"}],
  ],
  stopped: [
    ['2026-12-25T19:38:34.908Z', 'event_msg', {"type":"task_started"}],
    ['2026-12-25T19:38:34.936Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Várakozz megint!"}]}],
    ['2026-12-25T19:38:34.939Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeb6-5637-7233-b2e8-ce7b9398ecc8","content":[{"type":"text","text":"Várakozz megint!"}]},"started_at_ms":1798227514938}],
    ['2026-12-25T19:38:35.363Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_17_0","content":[{"type":"Text","text":"Elindítom a hosszú parancsot."}]},"started_at_ms":1798227515300}],
    ['2026-12-25T19:38:35.372Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Elindítom a hosszú parancsot."}]}],
    ['2026-12-25T19:38:35.383Z', 'response_item', {"type":"function_call","status":"completed","name":"exec_command","arguments":"{\"cmd\":\"echo kezdem; sleep 12; echo kész\",\"yield_time_ms\":20000}","call_id":"call_probe0008"}],
    ['2026-12-25T19:38:39.235Z', 'response_item', {"type":"function_call_output","call_id":"call_probe0008","output":"Wall time: 3.8 seconds\naborted by user"}],
    ['2026-12-25T19:38:39.260Z', 'event_msg', {"type":"turn_aborted","reason":"interrupted"}],
  ],
  tag: [
    ['2026-12-25T19:43:15.644Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"<div> elemet kérek, köszönj!"}]}],
    ['2026-12-25T19:43:15.658Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeba-9ebc-7871-bd51-02aed9f62248","content":[{"type":"text","text":"<div> elemet kérek, köszönj!"}]},"started_at_ms":1798227795657}],
  ],
  codeExit3: [
    ['2026-12-25T19:42:34.482Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Futtass egy hibás parancsot!"}]}],
    ['2026-12-25T19:42:34.496Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeb9-fdf2-7d80-bf97-029272b55f85","content":[{"type":"text","text":"Futtass egy hibás parancsot!"}]},"started_at_ms":1798227754496}],
    ['2026-12-25T19:42:34.881Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0010","name":"exec","input":"const r = await tools.exec_command({\"cmd\":\"echo nem jó >&2; exit 3\"});\ntext(r.output ?? r);\n"}],
    ['2026-12-25T19:42:35.227Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-f50fe6c8-e674-4c7c-97e3-5b3c8cade7da","command":["/bin/bash","-lc","echo nem jó >&2; exit 3"],"source":"unified_exec_startup","status":"failed","aggregated_output":"nem jó\n","exit_code":3},"started_at_ms":1798227755098}],
    ['2026-12-25T19:42:35.272Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0010","output":[{"type":"input_text","text":"Script completed\nWall time 0.3 seconds\nOutput:\n"},{"type":"input_text","text":"nem jó\n"}]}],
    ['2026-12-25T19:42:35.701Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_29_0","content":[{"type":"Text","text":"A parancs hibával állt meg."}]},"started_at_ms":1798227755639}],
    ['2026-12-25T19:42:35.712Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"A parancs hibával állt meg."}]}],
  ],
  codeBadPatch: [
    ['2026-12-25T19:42:40.112Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Javítsd az afát!"}]}],
    ['2026-12-25T19:42:40.128Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeba-13ef-7f61-8766-5efda82af126","content":[{"type":"text","text":"Javítsd az afát!"}]},"started_at_ms":1798227760128}],
    ['2026-12-25T19:42:40.521Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0011","name":"exec","input":"const r = await tools.apply_patch(\"*** Begin Patch\\n*** Update File: ar.js\\n@@\\n-const ar = 100\\n+const ar = 120\\n+const afa = 27\\n*** End Patch\\n\");\ntext(r);\n"}],
    ['2026-12-25T19:42:40.576Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0011","output":[{"type":"input_text","text":"Script failed\nWall time 0.0 seconds\nOutput:\n"},{"type":"input_text","text":"Script error:\napply_patch verification failed: Failed to find expected lines in /home/x/bolt/ar.js:\nconst ar = 100"}]}],
    ['2026-12-25T19:42:40.982Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_31_0","content":[{"type":"Text","text":"Átírtam az árat."}]},"started_at_ms":1798227760941}],
    ['2026-12-25T19:42:40.986Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Átírtam az árat."}]}],
  ],
  codePlan: [
    ['2026-12-25T19:42:45.709Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Készíts tervet!"}]}],
    ['2026-12-25T19:42:45.711Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeba-29cd-7533-ad6d-5fca18a3e6ca","content":[{"type":"text","text":"Készíts tervet!"}]},"started_at_ms":1798227765710}],
    ['2026-12-25T19:42:46.113Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0012","name":"exec","input":"await tools.update_plan({\"explanation\":\"Két lépés lesz.\",\"plan\":[{\"step\":\"Megnézem az árat\",\"status\":\"in_progress\"},{\"step\":\"Átírom az árat\",\"status\":\"pending\"}]});\n"}],
    ['2026-12-25T19:42:46.156Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0012","output":"Script completed\nWall time 0.0 seconds\nOutput:\n"}],
    ['2026-12-25T19:42:46.525Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0013","name":"exec","input":"await tools.update_plan({\"plan\":[{\"step\":\"Megnézem az árat\",\"status\":\"completed\"},{\"step\":\"Átírom az árat\",\"status\":\"in_progress\"}]});\n"}],
    ['2026-12-25T19:42:46.559Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0013","output":"Script completed\nWall time 0.0 seconds\nOutput:\n"}],
    ['2026-12-25T19:42:46.915Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_34_0","content":[{"type":"Text","text":"A terv kész."}]},"started_at_ms":1798227766890}],
    ['2026-12-25T19:42:46.927Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"A terv kész."}]}],
  ],
  codeTwoCalls: [
    ['2026-12-25T19:42:51.459Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Kettőt egyszerre!"}]}],
    ['2026-12-25T19:42:51.471Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeba-4043-7fc1-8036-1e7524e076fe","content":[{"type":"text","text":"Kettőt egyszerre!"}]},"started_at_ms":1798227771471}],
    ['2026-12-25T19:42:51.843Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0014","name":"exec","input":"const r = await tools.exec_command({\"cmd\":\"echo egy\"});\ntext(r.output ?? r);\n"}],
    ['2026-12-25T19:42:51.864Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0015","name":"exec","input":"const r = await tools.exec_command({\"cmd\":\"echo ketto\"});\ntext(r.output ?? r);\n"}],
    ['2026-12-25T19:42:52.092Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-6649311e-8e6e-4f40-89c3-a77b8f1e5e1a","command":["/bin/bash","-lc","echo egy"],"source":"unified_exec_startup","status":"completed","aggregated_output":"egy\n","exit_code":0},"started_at_ms":1798227772091}],
    ['2026-12-25T19:42:52.123Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0014","output":[{"type":"input_text","text":"Script completed\nWall time 0.2 seconds\nOutput:\n"},{"type":"input_text","text":"egy\n"}]}],
    ['2026-12-25T19:42:52.356Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-9e679cf2-b41a-4c0c-82a0-bbd141fbe837","command":["/bin/bash","-lc","echo ketto"],"source":"unified_exec_startup","status":"completed","aggregated_output":"ketto\n","exit_code":0},"started_at_ms":1798227772337}],
    ['2026-12-25T19:42:52.367Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0015","output":[{"type":"input_text","text":"Script completed\nWall time 0.2 seconds\nOutput:\n"},{"type":"input_text","text":"ketto\n"}]}],
    ['2026-12-25T19:42:52.753Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_36_0","content":[{"type":"Text","text":"Mindkettő lefutott."}]},"started_at_ms":1798227772708}],
    ['2026-12-25T19:42:52.760Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Mindkettő lefutott."}]}],
  ],
  codePatch: [
    ['2026-12-25T19:43:04.229Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Javítsd megint!"}]}],
    ['2026-12-25T19:43:04.232Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeba-7225-7ef1-92dc-972329465732","content":[{"type":"text","text":"Javítsd megint!"}]},"started_at_ms":1798227784231}],
    ['2026-12-25T19:43:04.569Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0016","name":"exec","input":"const r = await tools.apply_patch(\"*** Begin Patch\\n*** Update File: ar.js\\n@@\\n-const ar = 100\\n+const ar = 120\\n+const afa = 27\\n*** End Patch\\n\");\ntext(r);\n"}],
    ['2026-12-25T19:43:04.683Z', 'event_msg', {"type":"item_completed","item":{"type":"FileChange","id":"exec-18a9de97-769b-4e46-94c8-e412395260a7","changes":{"/home/x/bolt/ar.js":{"type":"update","unified_diff":"@@ -1,2 +1,3 @@\n-const ar = 100\n+const ar = 120\n+const afa = 27\n const nev = \"bögre\"\n"}},"status":"completed"},"started_at_ms":1798227784606}],
    ['2026-12-25T19:43:04.709Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0016","output":[{"type":"input_text","text":"Script completed\nWall time 0.1 seconds\nOutput:\n"},{"type":"input_text","text":"{}"}]}],
  ],
  codeNewFile: [
    ['2026-12-25T19:43:09.908Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Kell egy új fájl!"}]}],
    ['2026-12-25T19:43:09.932Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeba-8854-77a2-b44c-481d69989eef","content":[{"type":"text","text":"Kell egy új fájl!"}]},"started_at_ms":1798227789932}],
    ['2026-12-25T19:43:10.344Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0017","name":"exec","input":"const r = await tools.apply_patch(\"*** Begin Patch\\n*** Add File: uj.txt\\n+első sor\\n+második sor\\n+harmadik sor\\n*** End Patch\\n\");\ntext(r);\n"}],
    ['2026-12-25T19:43:10.570Z', 'event_msg', {"type":"item_completed","item":{"type":"FileChange","id":"exec-36d7fab1-7648-4e86-8412-a356c945d235","changes":{"/home/x/bolt/uj.txt":{"type":"add","content":"első sor\nmásodik sor\nharmadik sor\n"}},"status":"completed"},"started_at_ms":1798227790402}],
    ['2026-12-25T19:43:10.600Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0017","output":[{"type":"input_text","text":"Script completed\nWall time 0.2 seconds\nOutput:\n"},{"type":"input_text","text":"{}"}]}],
  ],
  codeTwoSteps: [
    ['2026-12-25T19:47:06.959Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Legyen két lépés!"}]}],
    ['2026-12-25T19:47:06.987Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aebe-264e-7553-95f0-f2afc28ff638","content":[{"type":"text","text":"Legyen két lépés!"}]},"started_at_ms":1798228026987}],
    ['2026-12-25T19:47:07.342Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0005","name":"exec","input":"const [a, b] = await Promise.all([\n  tools.exec_command({ cmd: \"cat leiras.txt\" }),\n  tools.exec_command({ cmd: `echo \"hiba\" >&2; exit 2` }),\n]);\ntext(a.output);\ntext(b.exit_code);\n"}],
    ['2026-12-25T19:47:07.573Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-0eaa5e7c-0189-4d2c-9ba8-c90dd4a12544","command":["/bin/bash","-lc","cat leiras.txt"],"source":"unified_exec_startup","status":"completed","aggregated_output":"Egy kis próbabolt.\n","exit_code":0},"started_at_ms":1798228027573}],
    ['2026-12-25T19:47:07.636Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-341ad3ac-202e-41d4-93bb-2c6ac7730220","command":["/bin/bash","-lc","echo \"hiba\" >&2; exit 2"],"source":"unified_exec_startup","status":"failed","aggregated_output":"hiba\n","exit_code":2},"started_at_ms":1798228027589}],
    ['2026-12-25T19:47:07.660Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0005","output":[{"type":"input_text","text":"Script completed\nWall time 0.3 seconds\nOutput:\n"},{"type":"input_text","text":"Egy kis próbabolt.\n"},{"type":"input_text","text":"2"}]}],
  ],
  codeBackground: [
    ['2026-12-25T19:47:12.615Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Fusson a háttérben!"}]}],
    ['2026-12-25T19:47:12.619Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aebe-3c67-79a3-a7e9-3817b9dd7439","content":[{"type":"text","text":"Fusson a háttérben!"}]},"started_at_ms":1798228032618}],
    ['2026-12-25T19:47:12.958Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0006","name":"exec","input":"const r = await tools.exec_command({\"cmd\":\"echo indul; sleep 9; echo vége; exit 4\",\"yield_time_ms\":1000});\ntext(r.output ?? r);\n"}],
    ['2026-12-25T19:47:14.164Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0006","output":[{"type":"input_text","text":"Script completed\nWall time 1.2 seconds\nOutput:\n"},{"type":"input_text","text":"indul\n"}]}],
    ['2026-12-25T19:47:14.184Z', 'response_item', {"type":"message","role":"developer","content":[{"type":"input_text","text":"<command_sessions>running 55090</command_sessions>"}]}],
    ['2026-12-25T19:47:14.508Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0007","name":"exec","input":"const r = await tools.exec_command({\"cmd\":\"echo közben\"});\ntext(r.output ?? r);\n"}],
    ['2026-12-25T19:47:14.745Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-a814ced8-0d87-495b-8319-0aa3a4b3525f","command":["/bin/bash","-lc","echo közben"],"source":"unified_exec_startup","status":"completed","aggregated_output":"közben\n","exit_code":0},"started_at_ms":1798228034730}],
    ['2026-12-25T19:47:14.781Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0007","output":[{"type":"input_text","text":"Script completed\nWall time 0.3 seconds\nOutput:\n"},{"type":"input_text","text":"közben\n"}]}],
    ['2026-12-25T19:47:15.221Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_12_0","content":[{"type":"Text","text":"A háttérben futó parancs is megvan."}]},"started_at_ms":1798228035157}],
    ['2026-12-25T19:47:15.231Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"A háttérben futó parancs is megvan."}]}],
    ['2026-12-25T19:47:15.304Z', 'event_msg', {"type":"task_complete"}],
    ['2026-12-25T19:47:22.265Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-98db3479-0bb2-4364-9787-2ab519f89770","command":["/bin/bash","-lc","echo indul; sleep 9; echo vége; exit 4"],"source":"unified_exec_startup","status":"failed","aggregated_output":"indul\nvége\n","exit_code":4},"started_at_ms":1798228033160}],
  ],
  codeWait: [
    ['2026-12-25T19:47:42.872Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Fusson megint egy hosszú szkript!"}]}],
    ['2026-12-25T19:47:42.880Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aebe-b298-7491-bab4-35524d9cad41","content":[{"type":"text","text":"Fusson megint egy hosszú szkript!"}]},"started_at_ms":1798228062880}],
    ['2026-12-25T19:47:43.238Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0001","name":"exec","input":"// @exec: {\"yield_time_ms\": 1000}\nconst r = await tools.exec_command({cmd: \"sleep 5; echo kész\", yield_time_ms: 9000});\ntext(r.output);\n"}],
    ['2026-12-25T19:47:44.263Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0001","output":"Script running with cell ID g2:14\nWall time 1.0 seconds\nOutput:\n"}],
    ['2026-12-25T19:47:44.594Z', 'response_item', {"type":"function_call","status":"completed","name":"wait","arguments":"{\"cell_id\":\"g2:14\",\"yield_time_ms\":10000}","call_id":"call_probe0002"}],
    ['2026-12-25T19:47:48.429Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-c787ae0b-8320-4e06-affd-b9c038ef484a","command":["/bin/bash","-lc","sleep 5; echo kész"],"source":"unified_exec_startup","status":"completed","aggregated_output":"kész\n","exit_code":0},"started_at_ms":1798228063462}],
    ['2026-12-25T19:47:48.449Z', 'response_item', {"type":"function_call_output","call_id":"call_probe0002","output":[{"type":"input_text","text":"Script completed\nWall time 3.8 seconds\nOutput:\n"},{"type":"input_text","text":"kész\n"}]}],
  ],
  codeDeclined: [
    ['2026-12-25T19:47:58.471Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Kérj megint engedélyt!"}]}],
    ['2026-12-25T19:47:58.482Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aebe-ef87-7700-8d99-862e6787b72c","content":[{"type":"text","text":"Kérj megint engedélyt!"}]},"started_at_ms":1798228078481}],
    ['2026-12-25T19:47:58.863Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0004","name":"exec","input":"const r = await tools.exec_command({\"cmd\":\"touch /home/x/kint.txt\",\"sandbox_permissions\":\"require_escalated\",\"justification\":\"Létrehozhatom a kint.txt fájlt a mappán kívül?\"});\ntext(r.output ?? r);\n"}],
    ['2026-12-25T19:48:01.351Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-3b05eab6-e9ce-4498-8a0d-4da639f66254","command":["/bin/bash","-lc","touch /home/x/kint.txt"],"source":"agent","status":"declined"},"started_at_ms":1798228078938}],
    ['2026-12-25T19:48:01.367Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0004","output":"aborted by user after 2.5s"}],
    ['2026-12-25T19:48:01.457Z', 'event_msg', {"type":"turn_aborted","reason":"interrupted"}],
  ],
  message: [
    ['2026-12-25T19:45:56.822Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Üzenj nekem!"}]}],
    ['2026-12-25T19:45:56.845Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aebd-1450-7630-afaa-f5f008610a1b","content":[{"type":"text","text":"Üzenj nekem!"}]},"started_at_ms":1798227956845}],
    ['2026-12-25T19:45:57.339Z', 'response_item', {"type":"function_call","status":"completed","name":"send_message_to_user_async","namespace":"functions","arguments":"{\"message\":\"**Figyelj:** elfogyott a bögre.\"}","call_id":"call_probe0002"}],
    ['2026-12-25T19:45:57.393Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"call_probe0002","content":[{"type":"Text","text":"**Figyelj:** elfogyott a bögre."}],"delivery":"async"},"started_at_ms":1798227957393}],
    ['2026-12-25T19:45:57.418Z', 'response_item', {"type":"function_call_output","call_id":"call_probe0002","output":"{\"accepted\":true}"}],
    ['2026-12-25T19:45:57.809Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_4_0","content":[{"type":"Text","text":"Megírtam."}]},"started_at_ms":1798227957782}],
  ],
  card: [
    ['2026-12-25T19:48:17.232Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Kérek egy kérdőívet!"}]}],
    ['2026-12-25T19:48:17.239Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aebf-38cf-70e2-8be9-cc398a2642d8","content":[{"type":"text","text":"Kérek egy kérdőívet!"}]},"started_at_ms":1798228097239}],
    ['2026-12-25T19:48:17.579Z', 'response_item', {"type":"function_call","status":"completed","name":"request_user_input_async","namespace":"functions","arguments":"{\"questions\":[{\"title\":\"Melyik szín legyen?\",\"options\":[\"Piros\",\"Kék\"]}]}","call_id":"call_probe0006"}],
    ['2026-12-25T19:48:17.593Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"call_probe0006","content":[{"type":"Text","text":"Melyik szín legyen?\n- Piros\n- Kék"}],"delivery":"async","questions":[{"title":"Melyik szín legyen?","options":["Piros","Kék"]}]},"started_at_ms":1798228097590}],
    ['2026-12-25T19:48:17.598Z', 'response_item', {"type":"function_call_output","call_id":"call_probe0006","output":"{\"accepted\":true}"}],
    ['2026-12-25T19:48:17.964Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_9_0","content":[{"type":"Text","text":"Várom a válaszodat."}]},"started_at_ms":1798228097923}],
  ],
  codeMcp: [
    ['2026-12-25T19:52:25.273Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Nézd meg a készletet!"}]}],
    ['2026-12-25T19:52:25.275Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aec3-01b8-73d0-bf41-1cf425db0c1d","content":[{"type":"text","text":"Nézd meg a készletet!"}]},"started_at_ms":1798228345274}],
    ['2026-12-25T19:52:25.621Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0001","name":"exec","input":"const r = await tools.mcp__bolt__keszlet({\"termek\":\"bögre\"});\ntext(r);\n"}],
    ['2026-12-25T19:52:25.738Z', 'event_msg', {"type":"item_completed","item":{"type":"McpToolCall","id":"exec-1a5351a9-1872-4eea-8342-b2d51f7fbe9a","server":"bolt","tool":"keszlet","arguments":{"termek":"bögre"},"status":"completed","result":{"content":[{"type":"text","text":"{\"db\":12}"}]}},"started_at_ms":1798228345730}],
    ['2026-12-25T19:52:25.754Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0001","output":[{"type":"input_text","text":"Script completed\nWall time 0.1 seconds\nOutput:\n"},{"type":"input_text","text":"{\"content\":[{\"type\":\"text\",\"text\":\"{\\\"db\\\":12}\"}]}"}]}],
    ['2026-12-25T19:52:26.079Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe0002","name":"exec","input":"const r = await tools.mcp__bolt__keszlet({\"termek\":\"nincs\"});\ntext(r);\n"}],
    ['2026-12-25T19:52:26.100Z', 'event_msg', {"type":"item_completed","item":{"type":"McpToolCall","id":"exec-10ad3c20-a03c-45fe-8b4e-2dd303808b82","server":"bolt","tool":"keszlet","arguments":{"termek":"nincs"},"status":"failed","result":{"content":[{"type":"text","text":"Nincs ilyen termék."}],"isError":true}},"started_at_ms":1798228346097}],
    ['2026-12-25T19:52:26.109Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe0002","output":[{"type":"input_text","text":"Script completed\nWall time 0.0 seconds\nOutput:\n"},{"type":"input_text","text":"{\"content\":[{\"type\":\"text\",\"text\":\"Nincs ilyen termék.\"}],\"isError\":true}"}]}],
  ]
,
  // The last two are from 0.140.0, which wrote neither notes of its steps nor items of the words.
  codeWords: [
    ['2026-12-25T20:28:22.181Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Szólj közben!"}]}],
    ['2026-12-25T20:28:22.182Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aee3-eb25-7f92-9c1e-c125401dee61","content":[{"type":"text","text":"Szólj közben!"}]},"started_at_ms":1798230502182}],
    ['2026-12-25T20:28:22.560Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe30500497","name":"exec","input":"notify(\"félúton\");\nconst r = await tools.exec_command({ cmd: \"sleep 2; echo megvan\" });\nnotify(\"mindjárt\");\ntext(r.output);\n"}],
    ['2026-12-25T20:28:24.932Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-b6d02c9c-52d0-41f7-9e27-bb12c7dc46e2","command":["/bin/bash","-lc","sleep 2; echo megvan"],"source":"unified_exec_startup","status":"completed","aggregated_output":"megvan\n","exit_code":0},"started_at_ms":1798230502857}],
    ['2026-12-25T20:28:24.940Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500497","output":[{"type":"input_text","text":"Script completed\nWall time 2.4 seconds\nOutput:\n"},{"type":"input_text","text":"megvan\n"}]}],
    ['2026-12-25T20:28:24.945Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500497","name":"exec","output":"félúton"}],
    ['2026-12-25T20:28:24.951Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500497","name":"exec","output":"mindjárt"}],
    ['2026-12-25T20:28:25.287Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_2_0","content":[{"type":"Text","text":"Szóltam."}]},"started_at_ms":1798230505264}],
    ['2026-12-25T20:28:25.290Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Szóltam."}]}],
  ],
  codeLoop: [
    ['2026-12-25T20:28:28.781Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Legyen egy ciklus!"}]}],
    ['2026-12-25T20:28:28.787Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aee4-04ed-7e50-8034-46d5cc8a3b72","content":[{"type":"text","text":"Legyen egy ciklus!"}]},"started_at_ms":1798230508786}],
    ['2026-12-25T20:28:29.131Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe30500498","name":"exec","input":"const out = [];\nfor (const f of [\"ar.js\", \"leiras.txt\", \"nincs.txt\"]) {\n  const r = await tools.exec_command({ cmd: `wc -l ${f}` });\n  out.push(r.exit_code);\n}\ntext(out);\n"}],
    ['2026-12-25T20:28:29.306Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-12e8c74e-b589-4ee9-977a-151ab2ae20ca","command":["/bin/bash","-lc","wc -l ar.js"],"source":"unified_exec_startup","status":"completed","aggregated_output":"2 ar.js\n","exit_code":0},"started_at_ms":1798230509306}],
    ['2026-12-25T20:28:29.443Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-52c0dc4b-61d3-4c6c-8a8d-fa64545c794b","command":["/bin/bash","-lc","wc -l leiras.txt"],"source":"unified_exec_startup","status":"completed","aggregated_output":"1 leiras.txt\n","exit_code":0},"started_at_ms":1798230509442}],
    ['2026-12-25T20:28:29.568Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-76159b16-93ac-4d43-bab0-47c16eee6fc9","command":["/bin/bash","-lc","wc -l nincs.txt"],"source":"unified_exec_startup","status":"failed","aggregated_output":"wc: nincs.txt: No such file or directory\n","exit_code":1},"started_at_ms":1798230509567}],
    ['2026-12-25T20:28:29.590Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500498","output":[{"type":"input_text","text":"Script completed\nWall time 0.4 seconds\nOutput:\n"},{"type":"input_text","text":"[0,0,1]"}]}],
    ['2026-12-25T20:28:29.961Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_4_0","content":[{"type":"Text","text":"Megszámoltam."}]},"started_at_ms":1798230509918}],
    ['2026-12-25T20:28:29.964Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Megszámoltam."}]}],
  ],
  codeMixed: [
    ['2026-12-25T20:28:35.425Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Vegyes munka!"}]}],
    ['2026-12-25T20:28:35.426Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aee4-1ee1-73f1-bf8d-3ff1ea39a6c4","content":[{"type":"text","text":"Vegyes munka!"}]},"started_at_ms":1798230515426}],
    ['2026-12-25T20:28:35.755Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe30500499","name":"exec","input":"// előbb a terv, aztán \"a munka\"\nawait tools.update_plan({plan: [{step: 'Megnézem', status: 'in_progress'}]});\nconst cmd = 'pwd';\nconst r = await tools.exec_command({cmd, workdir: \"/\", yield_time_ms: 1000});\ntext(r.output.split(/\"/)[0]);\n"}],
    ['2026-12-25T20:28:35.959Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-75f50e12-59c5-4329-8f93-75947e6c8cde","command":["/bin/bash","-lc","pwd"],"source":"unified_exec_startup","status":"completed","aggregated_output":"/\n","exit_code":0},"started_at_ms":1798230515951}],
    ['2026-12-25T20:28:35.974Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500499","output":[{"type":"input_text","text":"Script completed\nWall time 0.2 seconds\nOutput:\n"},{"type":"input_text","text":"/\n"}]}],
    ['2026-12-25T20:28:36.370Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_6_0","content":[{"type":"Text","text":"Vegyes volt."}]},"started_at_ms":1798230516341}],
    ['2026-12-25T20:28:36.381Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Vegyes volt."}]}],
  ],
  codeBare: [
    ['2026-12-25T20:28:42.089Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Számolj!"}]}],
    ['2026-12-25T20:28:42.091Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aee4-38e9-7452-991e-f98b2a1da4c2","content":[{"type":"text","text":"Számolj!"}]},"started_at_ms":1798230522090}],
    ['2026-12-25T20:28:42.452Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe30500500","name":"exec","input":"text(ALL_TOOLS.length > 0 ? \"van\" : \"nincs\");\n"}],
    ['2026-12-25T20:28:42.478Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500500","output":[{"type":"input_text","text":"Script completed\nWall time 0.0 seconds\nOutput:\n"},{"type":"input_text","text":"van"}]}],
    ['2026-12-25T20:28:42.827Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_8_0","content":[{"type":"Text","text":"Kiszámoltam."}]},"started_at_ms":1798230522806}],
    ['2026-12-25T20:28:42.832Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Kiszámoltam."}]}],
  ],
  codeFiles: [
    ['2026-12-25T20:28:48.739Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Több fájl legyen!"}]}],
    ['2026-12-25T20:28:48.742Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aee4-52e3-7a60-8535-3290fafa3c26","content":[{"type":"text","text":"Több fájl legyen!"}]},"started_at_ms":1798230528742}],
    ['2026-12-25T20:28:49.085Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe30500501","name":"exec","input":"const r = await tools.apply_patch(\"*** Begin Patch\\n*** Add File: a/egy.txt\\n+egy\\n*** Update File: ar.js\\n@@\\n-const nev = \\\"bögre\\\"\\n+const nev = \\\"csésze\\\"\\n*** Delete File: uj.txt\\n*** Update File: leiras.txt\\n*** Move to: leiras.md\\n@@\\n-Egy kis próbabolt.\\n+Egy kis bolt.\\n*** End Patch\\n\");\ntext(r);\n"}],
    ['2026-12-25T20:28:49.668Z', 'event_msg', {"type":"item_completed","item":{"type":"FileChange","id":"exec-55c4c1b4-90df-4bd0-9d43-dbbbf0319f7b","changes":{"/home/x/bolt/leiras.txt":{"type":"update","unified_diff":"@@ -1 +1 @@\n-Egy kis próbabolt.\n+Egy kis bolt.\n"},"/home/x/bolt/uj.txt":{"type":"delete","content":"első sor\nmásodik sor\nharmadik sor\n"},"/home/x/bolt/a/egy.txt":{"type":"add","content":"egy\n"},"/home/x/bolt/ar.js":{"type":"update","unified_diff":"@@ -1,2 +1,2 @@\n const ar = 120\n-const nev = \"bögre\"\n+const nev = \"csésze\"\n"}},"status":"completed"},"started_at_ms":1798230529101}],
    ['2026-12-25T20:28:49.684Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500501","output":[{"type":"input_text","text":"Script completed\nWall time 0.6 seconds\nOutput:\n"},{"type":"input_text","text":"{}"}]}],
    ['2026-12-25T20:28:50.051Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_10_0","content":[{"type":"Text","text":"Több fájl megvan."}]},"started_at_ms":1798230530006}],
    ['2026-12-25T20:28:50.055Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Több fájl megvan."}]}],
  ],
  codeSecret: [
    ['2026-12-25T20:28:55.328Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Ez titok!"}]}],
    ['2026-12-25T20:28:55.331Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aee4-6ca0-78a1-aa2b-e56253882a43","content":[{"type":"text","text":"Ez titok!"}]},"started_at_ms":1798230535331}],
    ['2026-12-25T20:28:55.660Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe30500502","name":"exec","input":"const r = await tools.exec_command({\"cmd\":\"echo \\\"API_KEY=abcd1234efgh5678\\\"; curl -s -u admin:Jelszo123 http://127.0.0.1:1/x\"});\ntext(r.output ?? r);\n"}],
    ['2026-12-25T20:28:55.765Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-104d7210-f2de-43fe-8b8f-17e08acd32d5","command":["/bin/bash","-lc","echo \"API_KEY=abcd1234efgh5678\"; curl -s -u admin:Jelszo123 http://127.0.0.1:1/x"],"source":"unified_exec_startup","status":"failed","aggregated_output":"API_KEY=abcd1234efgh5678\n","exit_code":7},"started_at_ms":1798230535765}],
    ['2026-12-25T20:28:55.787Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500502","output":[{"type":"input_text","text":"Script completed\nWall time 0.1 seconds\nOutput:\n"},{"type":"input_text","text":"API_KEY=abcd1234efgh5678\n"}]}],
    ['2026-12-25T20:28:56.116Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe30500503","name":"exec","input":"const r = await tools.apply_patch(\"*** Begin Patch\\n*** Add File: titok.env\\n+NEV=bolt\\n+API_KEY=abcd1234efgh5678\\n*** End Patch\\n\");\ntext(r);\n"}],
    ['2026-12-25T20:28:56.215Z', 'event_msg', {"type":"item_completed","item":{"type":"FileChange","id":"exec-ba1dad80-a15f-4523-8de8-bae059b63128","changes":{"/home/x/bolt/titok.env":{"type":"add","content":"NEV=bolt\nAPI_KEY=abcd1234efgh5678\n"}},"status":"completed"},"started_at_ms":1798230536139}],
    ['2026-12-25T20:28:56.229Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500503","output":[{"type":"input_text","text":"Script completed\nWall time 0.1 seconds\nOutput:\n"},{"type":"input_text","text":"{}"}]}],
    ['2026-12-25T20:28:56.573Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_13_0","content":[{"type":"Text","text":"Titok volt."}]},"started_at_ms":1798230536552}],
    ['2026-12-25T20:28:56.579Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Titok volt."}]}],
  ],
  codeEnded: [
    ['2026-12-25T20:29:01.956Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Hagyd abba!"}]}],
    ['2026-12-25T20:29:01.957Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aee4-8683-7b42-8f23-d122d98380d4","content":[{"type":"text","text":"Hagyd abba!"}]},"started_at_ms":1798230541957}],
    ['2026-12-25T20:29:02.283Z', 'response_item', {"type":"custom_tool_call","status":"completed","call_id":"call_probe30500504","name":"exec","input":"// @exec: {\"yield_time_ms\": 1000}\nconst r = await tools.exec_command({cmd: \"sleep 30; echo kész\", yield_time_ms: 29000});\ntext(r.output);\n"}],
    ['2026-12-25T20:29:03.304Z', 'response_item', {"type":"custom_tool_call_output","call_id":"call_probe30500504","output":"Script running with cell ID 8\nWall time 1.0 seconds\nOutput:\n"}],
    ['2026-12-25T20:29:03.630Z', 'response_item', {"type":"function_call","status":"completed","name":"wait","arguments":"{\"cell_id\":\"8\",\"terminate\":true}","call_id":"call_probe30500505"}],
    ['2026-12-25T20:29:03.641Z', 'response_item', {"type":"function_call_output","call_id":"call_probe30500505","output":"Script terminated\nWall time 0.0 seconds\nOutput:\n"}],
    ['2026-12-25T20:29:03.995Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_16_0","content":[{"type":"Text","text":"Abbahagytam."}]},"started_at_ms":1798230543979}],
    ['2026-12-25T20:29:03.999Z', 'response_item', {"type":"message","status":"completed","role":"assistant","content":[{"type":"output_text","text":"Abbahagytam."}]}],
    ['2026-12-25T20:29:32.409Z', 'event_msg', {"type":"item_completed","item":{"type":"CommandExecution","id":"exec-e7be8bf7-cac7-40c0-a62a-2dcb5a95a307","command":["/bin/bash","-lc","sleep 30; echo kész"],"source":"unified_exec_startup","status":"completed","aggregated_output":"kész\n","exit_code":0},"started_at_ms":1798230542472}],
  ],
  picture: [
    ['2026-12-25T20:39:51.817Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"<image name=[Image #1] path=\"/home/x/tmp/kep.png\">"},{"type":"input_image","image_url":"data:image/png;base64,iVBORw0KGgo=","detail":"original"},{"type":"input_text","text":"</image>"},{"type":"input_text","text":"Mi van a képen? Köszönj!"}]}],
    ['2026-12-25T20:39:51.821Z', 'event_msg', {"type":"item_completed","item":{"type":"UserMessage","id":"01a2aeee-7108-7c13-8664-8875d78c73d6","content":[{"type":"local_image","path":"/home/x/tmp/kep.png"},{"type":"text","text":"Mi van a képen? Köszönj!"}]},"started_at_ms":1798231191821}],
    ['2026-12-25T20:39:52.289Z', 'event_msg', {"type":"item_completed","item":{"type":"AgentMessage","id":"msg_29_0","content":[{"type":"Text","text":"Szia! **Kész** vagyok.\n\n- első pont\n- második pont"}]},"started_at_ms":1798231192185}],
  ],
  oldBackground: [
    ['2026-12-25T20:26:48.881Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Fusson a háttérben!"}]}],
    ['2026-12-25T20:26:48.881Z', 'event_msg', {"type":"user_message","message":"Fusson a háttérben!","images":[],"local_images":[]}],
    ['2026-12-25T20:26:49.248Z', 'response_item', {"type":"function_call","name":"exec_command","arguments":"{\"cmd\":\"echo indul; sleep 9; echo vége; exit 4\",\"yield_time_ms\":1000}","call_id":"call_probe29988519"}],
    ['2026-12-25T20:26:50.421Z', 'response_item', {"type":"function_call_output","call_id":"call_probe29988519","output":"Chunk ID: 9f3497\nWall time: 1.0015 seconds\nProcess running with session ID 57224\nOriginal token count: 2\nOutput:\nindul\n"}],
    ['2026-12-25T20:26:50.767Z', 'response_item', {"type":"function_call","name":"write_stdin","arguments":"{\"session_id\":57224,\"chars\":\"\",\"yield_time_ms\":12000}","call_id":"call_probe29988521"}],
    ['2026-12-25T20:26:58.285Z', 'response_item', {"type":"function_call_output","call_id":"call_probe29988521","output":"Chunk ID: 01d38f\nWall time: 7.5113 seconds\nProcess exited with code 4\nOriginal token count: 2\nOutput:\nvége\n"}],
    ['2026-12-25T20:26:58.740Z', 'event_msg', {"type":"agent_message","message":"A háttérben futó parancs is megvan.","memory_citation":null}],
    ['2026-12-25T20:26:58.740Z', 'response_item', {"type":"message","role":"assistant","content":[{"type":"output_text","text":"A háttérben futó parancs is megvan."}]}],
  ],
  oldStopped: [
    ['2026-12-25T20:34:02.263Z', 'response_item', {"type":"message","role":"user","content":[{"type":"input_text","text":"Várakozz egy kicsit!"}]}],
    ['2026-12-25T20:34:02.263Z', 'event_msg', {"type":"user_message","message":"Várakozz egy kicsit!","images":[],"local_images":[]}],
    ['2026-12-25T20:34:02.686Z', 'event_msg', {"type":"agent_message","message":"Elindítom a hosszú parancsot.","memory_citation":null}],
    ['2026-12-25T20:34:02.686Z', 'response_item', {"type":"message","role":"assistant","content":[{"type":"output_text","text":"Elindítom a hosszú parancsot."}]}],
    ['2026-12-25T20:34:02.686Z', 'response_item', {"type":"function_call","name":"exec_command","arguments":"{\"cmd\":\"echo kezdem; sleep 12; echo kész\",\"yield_time_ms\":20000}","call_id":"call_probe30500507"}],
    ['2026-12-25T20:34:08.848Z', 'response_item', {"type":"function_call_output","call_id":"call_probe30500507","output":"aborted by user after 6.2s"}],
    ['2026-12-25T20:34:08.878Z', 'event_msg', {"type":"turn_aborted","reason":"interrupted"}],
  ]
} satisfies Record<string, Line[]>
const read = (lines: Line[]): ChatItem[] => codexItems(lines.map(([timestamp, type, payload], ordinal) => JSON.stringify({ timestamp, ordinal, type, payload })))
const said = (items: readonly ChatItem[]): string[] => items.map((i) => `${i.kind}: ${i.kind === 'tool' ? `${i.title} ${i.state}` : i.text}`)
const steps = (items: readonly ChatItem[]) => items.flatMap((i) => i.kind === 'tool' ? [i] : [])
/** Once in a turn the owner has stopped; what Codex tells its model about that is not there. */
const STOPPED = 'owner: [Request interrupted by user]'
const HELLO = 'Szia! **Kész** vagyok.\n\n- első pont\n- második pont'

test('real Codex, direct: words, commands and patches stand there once, in order, with their ends', () => {
  assert.deepEqual(said(read(REAL.answer)), ['owner: Szia, köszönj röviden!', `agent: ${HELLO}`])
  const ls = read(REAL.command)
  assert.deepEqual(said(ls), ['owner: Listázd a mappát!', 'agent: Megnézem a mappát.', 'tool: ls -1 done', 'agent: Két fájl van: `ar.js` és `leiras.txt`.'])
  assert.equal(steps(ls)[0]!.output, 'ar.js\nleiras.txt\n')
  const [patch] = steps(read(REAL.patch))
  assert.deepEqual([patch!.title, patch!.state, patch!.added, patch!.removed], ['ar.js', 'done', 2, 1])
  const [exit3] = steps(read(REAL.exit3))
  assert.deepEqual([exit3!.title, exit3!.state, exit3!.output], ['echo nem jó >&2; exit 3', 'failed', 'nem jó\n'])
  assert.deepEqual(steps(read(REAL.badPatch)).map((t) => [t.title, t.state, t.added]), [['ar.js', 'failed', undefined]])
})

test('real Codex, direct: a command the owner refused or stopped has failed', () => {
  assert.deepEqual(said(read(REAL.declined)), ['owner: Kérj megint engedélyt!', 'tool: touch /home/x/kint.txt failed', STOPPED])
  assert.deepEqual(said(read(REAL.stopped)), ['owner: Várakozz megint!', 'agent: Elindítom a hosszú parancsot.', 'tool: echo kezdem; sleep 12; echo kész failed', STOPPED])
})

test('real Codex: a message of the owner that begins with a tag is theirs', () => {
  assert.deepEqual(said(read(REAL.tag)), ['owner: <div> elemet kérek, köszönj!'])
})

test('real Codex, code mode: a command is named by itself, not by the program around it, and has its own output', () => {
  const lines = REAL.codeExit3, called = lines.findIndex(([, , p]) => 'name' in p)
  // Still at work: only the program is known.
  assert.deepEqual(said(read(lines.slice(0, called + 1))), ['owner: Futtass egy hibás parancsot!', 'tool: echo nem jó >&2; exit 3 working'])
  const items = read(lines)
  assert.deepEqual(said(items), ['owner: Futtass egy hibás parancsot!', 'tool: echo nem jó >&2; exit 3 failed', 'agent: A parancs hibával állt meg.'])
  assert.equal(steps(items)[0]!.output, 'nem jó\n')
  assert.deepEqual(said(read(REAL.codeTwoCalls)), ['owner: Kettőt egyszerre!', 'tool: echo egy done', 'tool: echo ketto done', 'agent: Mindkettő lefutott.'])
})

test('real Codex, code mode: a patch has its file and its changed lines, and one that did not fit has failed', () => {
  const shown = (lines: Line[]): unknown[] => steps(read(lines)).map((t) => [t.title, t.state, t.added, t.removed])
  assert.deepEqual(shown(REAL.codePatch), [['ar.js', 'done', 2, 1]])
  assert.deepEqual(shown(REAL.codeNewFile), [['uj.txt', 'done', 3, 0]])
  assert.deepEqual(shown(REAL.codeBadPatch), [['ar.js', 'failed', undefined, undefined]])
})

test('real Codex, code mode: a command the owner refused has failed', () => {
  assert.deepEqual(said(read(REAL.codeDeclined)), ['owner: Kérj megint engedélyt!', 'tool: touch /home/x/kint.txt failed', STOPPED])
})

test('real Codex, code mode: two commands of one program are two steps', () => {
  assert.deepEqual(said(read(REAL.codeTwoSteps)), ['owner: Legyen két lépés!', 'tool: cat leiras.txt done', 'tool: echo "hiba" >&2; exit 2 failed'])
})

test('real Codex, code mode: waiting for a program is no step of its own', () => {
  const items = read(REAL.codeWait)
  assert.deepEqual(said(items).slice(0, 2), ['owner: Fusson megint egy hosszú szkript!', 'tool: sleep 5; echo kész done'])
  assert.equal(steps(items).length, 1)
  assert.equal(steps(items)[0]!.output, 'kész\n')
})

test('real Codex, code mode: a command that ends after the answer stays in its place, with its own end', () => {
  const items = read(REAL.codeBackground)
  assert.deepEqual(said(items), ['owner: Fusson a háttérben!', 'tool: echo indul; sleep 9; echo vége; exit 4 failed', 'tool: echo közben done', 'agent: A háttérben futó parancs is megvan.'])
  assert.equal(steps(items)[0]!.output, 'indul\nvége\n')
})

test('real Codex, code mode: a plan and a tool of a server are named as such', () => {
  const plan = steps(read(REAL.codePlan))
  assert.deepEqual(plan.map((t) => [t.tool, t.state]), [['update_plan', 'done'], ['update_plan', 'done']])
  assert.match(plan[0]!.input ?? '', /Megnézem az árat/)
  assert.deepEqual(steps(read(REAL.codeMcp)).map((t) => [t.tool, t.title, t.state, t.output]), [['mcp__bolt__keszlet', 'bögre', 'done', '{"db":12}'], ['mcp__bolt__keszlet', 'nincs', 'failed', 'Nincs ilyen termék.']])
})

test('real Codex, code mode: a word in between is not the end of a program, and one that only counts is a step too', () => {
  assert.deepEqual(said(read(REAL.codeWords)).slice(0, 2), ['owner: Szólj közben!', 'tool: sleep 2; echo megvan done'])
  assert.equal(steps(read(REAL.codeWords))[0]!.output, 'megvan\n')
  assert.deepEqual(steps(read(REAL.codeBare)).map((t) => [t.tool, t.state, t.output]), [['exec', 'done', 'van']])
})

test('real Codex, code mode: each round of a loop is a step, with the command that really ran, and nothing that ran is lost', () => {
  assert.deepEqual(steps(read(REAL.codeLoop)).map((t) => `${t.title} ${t.state}`), ['wc -l ar.js done', 'wc -l leiras.txt done', 'wc -l nincs.txt failed'])
  assert.deepEqual(steps(read(REAL.codeMixed)).map((t) => [t.tool, t.title, t.state]), [['exec_command', 'pwd', 'done'], ['update_plan', '', 'done']])
  // While the loop runs, nobody knows the command.
  assert.equal(steps(read(REAL.codeLoop.slice(0, 3)))[0]!.state, 'working')
})

test('real Codex, code mode: a patch of several files names each of them, in the order of the patch', () => {
  const [patch] = steps(read(REAL.codeFiles))
  assert.deepEqual([patch!.title, patch!.state, patch!.added, patch!.removed], ['egy.txt (+3)', 'done', 3, 5])
  assert.equal(patch!.input, 'egy.txt:\n+egy\nar.js:\n-const nev = "bögre"\n+const nev = "csésze"\nuj.txt:\nleiras.txt:\n-Egy kis próbabolt.\n+Egy kis bolt.')
})

test('real Codex, code mode: no key and no password goes out, neither while it works nor afterwards', () => {
  for (let n = 1; n <= REAL.codeSecret.length; n++) assert.doesNotMatch(JSON.stringify(fitChat('record', read(REAL.codeSecret.slice(0, n)))), /abcd1234|Jelszo123/)
})

test('real Codex, code mode: a program its model has ended is over, and what the command did still comes', () => {
  assert.deepEqual(steps(read(REAL.codeEnded.filter(([, , p]) => !('item' in p && (p.item as { type: string }).type === 'CommandExecution')))).map((t) => `${t.title} ${t.state}`), ['sleep 30; echo kész failed'])
  assert.deepEqual(steps(read(REAL.codeEnded)).map((t) => `${t.title} ${t.state} ${t.output}`), ['sleep 30; echo kész done kész\n'])
})

test('real Codex: a picture is named only when no words stand with it', () => {
  assert.deepEqual(said(read(REAL.picture)), ['owner: Mi van a képen? Köszönj!', `agent: ${HELLO}`])
  const bare = REAL.picture.slice(0, 2).map(([at, type, p]): Line => [at, type, JSON.parse(JSON.stringify(p).replaceAll('Mi van a képen? Köszönj!', '')) as object])
  assert.deepEqual(said(read(bare)), ['owner: [kép]'])
})

test('real Codex 0.140: the end of a command in the background is known from the look at it, and a stopped turn says so', () => {
  assert.deepEqual(said(read(REAL.oldBackground)), ['owner: Fusson a háttérben!', 'tool: echo indul; sleep 9; echo vége; exit 4 failed', 'agent: A háttérben futó parancs is megvan.'])
  assert.equal(steps(read(REAL.oldBackground))[0]!.output, 'indul\nvége\n')
  assert.deepEqual(said(read(REAL.oldStopped)), ['owner: Várakozz egy kicsit!', 'agent: Elindítom a hosszú parancsot.', 'tool: echo kezdem; sleep 12; echo kész failed', STOPPED])
})

test('real Codex: a turn that was stopped is said once, one that was not by its owner is not', () => {
  const stopped = REAL.stopped.findIndex(([, , p]) => (p as { type: string }).type === 'turn_aborted'), twice = [...REAL.stopped, REAL.stopped[stopped]!]
  assert.equal(said(read(twice)).filter((s) => s === STOPPED).length, 1)
  assert.equal(said(read([...REAL.stopped, ...REAL.stopped.map(([, type, p], i): Line => [`2026-12-25T21:00:${String(i).padStart(2, '0')}.000Z`, type, p])])).filter((s) => s === STOPPED).length, 2)
  assert.doesNotMatch(JSON.stringify(read(REAL.stopped.map(([at, type, p]): Line => [at, type, 'reason' in p ? { ...p, reason: 'replaced' } : p]))), /interrupted/)
})

test('real Codex: read line by line, from any line on, it is the same conversation or its end', () => {
  for (const [name, lines] of Object.entries(REAL)) {
    const text = (lines as Line[]).map(([timestamp, type, payload], ordinal) => JSON.stringify({ timestamp, ordinal, type, payload })), all = codexItems(text), t = codexTalk()
    let from = 0
    // The chat after each line too: what was cleaned for the last look must not stand there once it has changed.
    for (const l of text) { t.add([l], from); from += Buffer.byteLength(l) + 1; fitChat('record', t.items()) }
    assert.deepEqual(t.items(), all, name)
    assert.deepEqual(fitChat('record', t.items()), fitChat('record', codexItems(text)), name)
    for (let from = 1; from < text.length; from++) assert.ok(codexItems(text.slice(from)).length <= all.length + 1, name)
  }
})

test('real Codex: what it says and asks through a tool is its message, not a step', () => {
  assert.deepEqual(said(read(REAL.message)), ['owner: Üzenj nekem!', 'agent: **Figyelj:** elfogyott a bögre.', 'agent: Megírtam.'])
  assert.deepEqual(said(read(REAL.card)), ['owner: Kérek egy kérdőívet!', 'agent: Melyik szín legyen?\n- Piros\n- Kék', 'agent: Várom a válaszodat.'])
})

test('real Codex: the server all its panels share does not lend one panel the conversation of another', { skip: process.platform === 'win32' ? 'no tmux on Windows' : false }, async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'hreal-')), proc = path.join(root, 'proc')
  try {
    const rollout = path.join(root, 'rollout-2026-12-25T19-40-43-01a2aeb8-4a6e-7dc3-8a4c-20a16c36e8f4.jsonl')
    writeFileSync(rollout, [
      { type: 'session_meta', payload: { id: '01a2aeb8-4a6e-7dc3-8a4c-20a16c36e8f4', cwd: '/home/x/bolt', originator: 'codex-tui', cli_version: '0.180.0', source: 'vscode', thread_source: 'user' } },
      { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Titkos beszélgetés a másik ablakban, köszönj!' }] } }
    ].map((l) => JSON.stringify({ timestamp: '2026-12-25T19:40:43.000Z', ...l })).join('\n') + '\n')
    const run = (pid: number, args: string[], children: number[], files: string[]): void => {
      const dir = path.join(proc, String(pid))
      mkdirSync(path.join(dir, 'fd'), { recursive: true }); mkdirSync(path.join(dir, 'task', String(pid)), { recursive: true })
      writeFileSync(path.join(dir, 'environ'), 'A=1'); writeFileSync(path.join(dir, 'comm'), 'codex\n'); writeFileSync(path.join(dir, 'cmdline'), `${args.join('\0')}\0`)
      writeFileSync(path.join(dir, 'stat'), `${pid} (codex) S ${Array.from({ length: 18 }, () => 0).join(' ')} 77 0 0`)
      writeFileSync(path.join(dir, 'task', String(pid), 'children'), children.join(' '))
      files.forEach((f, i) => symlinkSync(f, path.join(dir, 'fd', String(i))))
    }
    // The panel that was started first has begun the server, and has said nothing yet; the other one talks.
    run(10, ['/usr/lib/codex/bin/codex'], [11], [])
    run(11, ['/home/x/.codex/packages/app-server-daemon/releases/0.180.0-x86_64-unknown-linux-musl/bin/codex', 'app-server', '--listen', 'unix://', '--analytics-default-enabled', '--managed-daemon'], [], [rollout])
    run(12, ['/usr/lib/codex/bin/codex'], [], [])
    const records = createRecords({ home: path.join(root, 'home'), proc, now: () => 0, read: async () => '  >_ OpenAI Codex (v0.180.0)\n     …/bolt\n\n› Ask Codex to do anything\n' })
    const silent: MachineAgent = { id: 'tmux:default:%0', kind: 'codex', title: '', where: '', state: 'idle', pid: 10 }
    const chat = await records.chat(silent)
    assert.equal(chat.source, 'screen')
    assert.doesNotMatch(JSON.stringify(chat), /Titkos/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

const RULE = `\x1b[38;5;244m${'─'.repeat(110)}`
const BOX = (line: string): string => `• Szia! Kész vagyok.\n\n${RULE}\n${line}\n${RULE}\n\x1b[39m  \x1b[38;5;223mGPT-5.5 default\x1b[39m · \x1b[38;5;151m/home/x/bolt\x1b[39m · \x1b[38;5;116mPróba\x1b[39m\n  \x1b[1m←\x1b[0m for agents · \x1b[1m?\x1b[0m for shortcuts\n`
test('real Codex: the rule under its input line is not the owner\'s text', () => {
  assert.equal(inputText('codex', BOX('\x1b[1m\x1b[39m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m')), '')
  assert.equal(inputText('codex', BOX('\x1b[1m\x1b[39m›\x1b[0m Fél mondat')), 'Fél mondat')
})

test('real Codex: its approval of a command can be read and answered, all of it', () => {
  const asked = parsePrompt(`  Worked for <1s • 19:37


› Kérj engedélyt!


    ▸ Running touch /home/x/kint.txt


  Would you like to run the following command?

  Environment: local

  Reason: Létrehozhatom a kint.txt fájlt a mappán kívül?

  $ touch /home/x/kint.txt


› 1. Yes, proceed (y)
  2. Yes, and don't ask again for commands that start with \`touch /home/x/nagyon/hosszu/mappa/
     kint.txt\` (p)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
`)
  assert.deepEqual(asked?.options.map((o) => o.key), ['1', '2', '3'])
  assert.deepEqual(asked.options[0], { key: '1', label: 'Yes, proceed (y)' })
  assert.match(asked.text, /^Would you like to run the following command\?\n[^]*\$ touch \/home\/x\/kint\.txt\n1\. Yes/)
  // The owner's earlier words are no part of the question.
  assert.doesNotMatch(asked.text, /Kérj engedélyt|Worked for/)
})

test('real Codex: its question about a tool of a server can be read and answered', () => {
  const asked = parsePrompt(`› Legyen ármódosítás!


    ▸ Calling bolt.ar_modositas




  Field 1/1
  Allow the bolt MCP server to run tool "ar_modositas"?

  ar: 990
  termek: bögre

  › 1. Allow                   Run the tool and continue
    2. Allow for this session  Run the tool and remember this choice for this session
    3. Always allow            Run the tool and remember this choice for future tool calls
    4. Cancel                  Cancel this tool call
  enter to submit | esc to cancel
`)
  assert.deepEqual(asked?.options.map((o) => o.key), ['1', '2', '3', '4'])
  assert.match(asked.text, /Allow the bolt MCP server to run tool "ar_modositas"\?\nar: 990\ntermek: bögre\n1\. Allow/)
  assert.doesNotMatch(asked.text, /Legyen|Calling/)
})
