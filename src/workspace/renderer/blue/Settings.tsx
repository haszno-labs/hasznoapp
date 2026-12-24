// Everything the owner sets once: kept out of the way, in one dialog.
import { X } from 'lucide-react'
import type { BlueState } from '../../types'
import { api } from '../api'
import { Modal } from '../shell/ui'
import { PHONE_LINK } from './model'
import { CopyLine, IconBtn, Switch, type OnError } from './parts'

export function Settings({ state, shop, onClose, onError }: { state: BlueState; shop: string | null; onClose: () => void; onError: OnError }) {
  return <Modal label="Beállítások" onClose={onClose} className="mt-[6vh]! w-[min(560px,94vw)]">
    <div className="flex max-h-[84vh] flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-border py-1.5 pr-1.5 pl-5">
        <h2 className="min-w-0 flex-1 text-base font-semibold">Beállítások</h2>
        <IconBtn label="Bezárás" onClick={onClose}><X /></IconBtn>
      </header>
      <div className="min-h-0 divide-y divide-border overflow-y-auto px-5">
        {state.supported && <MachineSwitch state={state} onError={onError} />}
        {state.supported && <PhoneSwitch state={state} onError={onError} />}
        <label className="flex cursor-pointer items-start gap-4 py-4">
          <span className="min-w-0 flex-1"><span className="font-medium">Reggeli átnézés</span>
            <span className="mt-1 block text-muted-foreground">BLUE minden reggel magától átnézi (holnaptól, a Claude-keretedből, ha fut az app)</span></span>
          <Switch checked={state.daily} disabled={!state.supported} onChange={(e) => void api.blue.daily(e.target.checked, shop).catch(onError)} />
        </label>
      </div>
    </div>
  </Modal>
}

function MachineSwitch({ state, onError }: { state: BlueState; onError: OnError }) {
  const set = (on: boolean, free: boolean): void => void api.blue.machine(on, free).catch(onError)
  return <div className="py-4">
    <label className="flex cursor-pointer items-start gap-4">
      <span className="min-w-0 flex-1"><span className="font-medium">Egész gép</span>
        <span className="mt-1 block text-muted-foreground">BLUE látja a többi Claude- és Codex-paneledet meg az fcc-worker rajokat. Üzenhet nekik, új ügynököt indíthat, megállíthatja őket, és bezárhatja, amit ő nyitott. Ők pedig a <code className="font-mono text-xs">blue</code> paranccsal adhatnak neki feladatot. A bekapcsolás a következő indításkor lép életbe, a kikapcsolás azonnal.</span></span>
      <Switch checked={state.machine} onChange={(e) => set(e.target.checked, false)} />
    </label>
    {state.machine && <label className="mt-4 flex cursor-pointer items-start gap-4 border-l-2 border-busy/60 pl-3">
      <span className="min-w-0 flex-1"><span className="font-medium">Kérdezés nélkül irányíthat</span>
        <span className="mt-1 block text-muted-foreground">Kikapcsolva minden üzenetet, indítást és megállítást te hagysz jóvá. Bekapcsolva BLUE magától indít, megállít és üzen. Egy másik ügynök engedélykérésére így is csak a te igeneddel válaszolhat. Az ügynökök parancsokat is futtathatnak a gépeden, BLUE pedig idegen szöveget is olvas a weboldaladról, ezért csak akkor engedd, ha megbízol benne.</span></span>
      <Switch checked={state.machineFree} onChange={(e) => set(true, e.target.checked)} />
    </label>}
  </div>
}

function PhoneSwitch({ state, onError }: { state: BlueState; onError: OnError }) {
  const { on, link, note, address } = state.phone
  return <div className="py-4">
    <label className="flex cursor-pointer items-start gap-4">
      <span className="min-w-0 flex-1"><span className="font-medium">Telefonról is elérhető</span>
        <span className="mt-1 block text-muted-foreground">Az üzeneteid és BLUE válaszai a haszno.com-on át mennek, ezért a gépnek meg az appnak bekapcsolva kell maradnia. A telefonról indított munka nem látja a gépedet, és a weboldal vázlatán kívül csak a jóváhagyásoddal módosít. Ha a gépnél indított munkában BLUE az egész gépet látja, a válaszaiban onnan is lehet adat.</span></span>
      <Switch checked={on} onChange={(e) => void api.blue.phone(e.target.checked).catch(onError)} />
    </label>
    {(on || note) && <p role="status" className="mt-3 text-muted-foreground">{note ?? PHONE_LINK[link]}</p>}
    {on && <div className="mt-2"><CopyLine text={address.replace(/^https:\/\//, '')} /></div>}
  </div>
}
