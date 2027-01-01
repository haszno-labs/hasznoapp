import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Look } from './look'
import type { FrameState, WorkspaceApi } from './types'

const call = (channel: string) => async (...args: unknown[]): Promise<never> => {
  // Errors cross IPC as data: Electron would prefix a rejected handler with its own English text.
  const res = await ipcRenderer.invoke(`workspace:${channel}`, ...args) as { ok: true; value: never } | { ok: false; message: string }
  if (!res.ok) throw new Error(res.message)
  return res.value
}
const listen = (channel: string) => (listener: (...args: never[]) => void): (() => void) => {
  const fn = (_e: IpcRendererEvent, ...args: unknown[]): void => listener(...(args as never[]))
  ipcRenderer.on(`workspace:${channel}`, fn)
  return () => void ipcRenderer.removeListener(`workspace:${channel}`, fn)
}

const api: WorkspaceApi = {
  projects: { list: call('projects.list'), add: call('projects.add'), remove: call('projects.remove'), haszno: call('projects.haszno'), addHaszno: call('projects.addHaszno'), linkHaszno: call('projects.linkHaszno') },
  worktrees: {
    list: call('worktrees.list'), changes: call('worktrees.changes'),
    create: call('worktrees.create'), remove: call('worktrees.remove')
  },
  files: { list: call('files.list'), read: call('files.read'), find: call('files.find'), searchContents: call('files.searchContents') },
  terminals: {
    list: call('terminals.list'), create: call('terminals.create'), history: call('terminals.history'), close: call('terminals.close'),
    write: (id, data) => ipcRenderer.send('workspace:terminals.write', id, data),
    resize: (id, cols, rows) => ipcRenderer.send('workspace:terminals.resize', id, cols, rows),
    seen: (id) => ipcRenderer.send('workspace:terminals.seen', id), onActivity: listen('terminals.activity'),
    onData: listen('terminals.data'), onExit: listen('terminals.exit')
  },
  changes: { get: call('changes.get'), diff: call('changes.diff'), commit: call('changes.commit'), discard: call('changes.discard'), openPr: call('changes.openPr') },
  races: { list: call('races.list'), start: call('races.start'), choose: call('races.choose'), forget: call('races.forget') },
  preview: {
    open: call('preview.open'),
    place: (bounds) => ipcRenderer.send('workspace:preview.place', bounds), reload: () => ipcRenderer.send('workspace:preview.reload'),
    pick: (on) => ipcRenderer.send('workspace:preview.pick', on), close: () => ipcRenderer.send('workspace:preview.close'),
    onState: listen('preview.state'), onPicked: listen('preview.picked')
  },
  artifacts: { list: call('artifacts.list'), read: call('artifacts.read'), openExternally: call('artifacts.openExternally') },
  usage: { get: call('usage.get') },
  credits: { get: call('credits.get'), open: call('credits.open'), onChange: listen('credits.changed') },
  blue: {
    signinState: call('blue.signinState'), signin: call('blue.signin'), signinCode: call('blue.signinCode'), signinCancel: call('blue.signinCancel'),
    state: call('blue.state'), onState: listen('blue.state'), shops: call('blue.shops'), stores: call('blue.stores'), start: call('blue.start'), budgetOffer: call('blue.budgetOffer'), budgetRaise: call('blue.budgetRaise'), say: call('blue.say'), stop: call('blue.stop'), stopWorkflow: call('blue.stopWorkflow'),
    show: call('blue.show'), terminal: call('blue.terminal'), connect: call('blue.connect'), openEditor: call('blue.openEditor'), machine: call('blue.machine'), credits: call('blue.credits'), machineAccounts: call('blue.machineAccounts'), machineAnswers: call('blue.machineAnswers'), machineTerminal: call('blue.machineTerminal'), machineAuto: call('blue.machineAuto'), goals: call('blue.goals'), goalsAnswer: call('blue.goalsAnswer'), machinePhone: call('blue.machinePhone'), machinePhoneWords: call('blue.machinePhoneWords'), machinePhonePicks: call('blue.machinePhonePicks'), phone: call('blue.phone'), answer: call('blue.answer'), startAnswer: call('blue.startAnswer'), waiting: call('blue.waiting'), showWaiting: call('blue.showWaiting'),
    level: call('blue.level'), levelYes: call('blue.levelYes'), approvals: call('blue.approvals'), approvalsClear: call('blue.approvalsClear'), spent: call('blue.spent'),
    tidyClose: call('blue.tidyClose'), tidyDismiss: call('blue.tidyDismiss'), tidySeen: call('blue.tidySeen'),
    machineView: call('blue.machineView'), machineRead: call('blue.machineRead'), machineChat: call('blue.machineChat'), machineSay: call('blue.machineSay'), commands: call('blue.commands'), machineInterrupt: call('blue.machineInterrupt'), machineChoice: call('blue.machineChoice'), machineChoose: call('blue.machineChoose'), machineShow: call('blue.machineShow'),
    workView: call('blue.workView'), workCount: call('blue.workCount'), workStart: call('blue.workStart'), workContinue: call('blue.workContinue'), workRemove: call('blue.workRemove'),
    raceView: call('blue.raceView'), racePlan: call('blue.racePlan'), raceStart: call('blue.raceStart'), raceChoose: call('blue.raceChoose'), raceRemove: call('blue.raceRemove'), raceForget: call('blue.raceForget'),
    survey: call('blue.survey'), daily: call('blue.daily'), suggestion: call('blue.suggestion'), pictures: call('blue.pictures'), picture: call('blue.picture'), undo: call('blue.undo'),
    memoryAccept: call('blue.memoryAccept'), memoryEdit: call('blue.memoryEdit'), memoryRemove: call('blue.memoryRemove'), ruleAnswer: call('blue.ruleAnswer'), ruleRemove: call('blue.ruleRemove'), siteRemove: call('blue.siteRemove'), proofRemove: call('blue.proofRemove'), scheduleAdd: call('blue.scheduleAdd'), scheduleEdit: call('blue.scheduleEdit'), scheduleTurn: call('blue.scheduleTurn'), scheduleRemove: call('blue.scheduleRemove'), recipeAdd: call('blue.recipeAdd'), recipeRename: call('blue.recipeRename'), recipeEdit: call('blue.recipeEdit'), recipeRemove: call('blue.recipeRemove'), digestSeen: call('blue.digestSeen'), history: call('blue.history'), talks: call('blue.talks'), talkRemove: call('blue.talkRemove'), mini: call('blue.mini'), awake: call('blue.awake'), brain: call('blue.brain'), voiceStatus: call('blue.voiceStatus'), transcribe: call('blue.transcribe'), speakable: call('blue.speakable')
  },
  look: { get: () => ipcRenderer.sendSync('workspace:look.get') as Look | null, set: call('look.set'), onChange: listen('look') },
  needs: call('help.needs'),
  art: () => ipcRenderer.invoke('blue-art'),
  consents: call('claude.consents'),
  onPage: listen('page'),
  frame: { get: () => ipcRenderer.sendSync('workspace:frame.get') as FrameState | null ?? { where: 'window' }, onChange: listen('frame'), detach: call('frame.detach'), attach: call('frame.attach') }
}
contextBridge.exposeInMainWorld('workspace', api)
