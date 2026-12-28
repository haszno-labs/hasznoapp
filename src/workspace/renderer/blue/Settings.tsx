// Everything the owner sets once: kept out of the way, in one dialog.
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, X } from 'lucide-react'
import type { BlueState } from '../../types'
import { api } from '../api'
import { Modal } from '../shell/ui'
import { EFFORT_WORD, EFFORTS, MODEL_WORD, MODELS, RECOMMENDED } from '../../brain'
import { rowOn, rowsOf } from '../../levels'
import { SIZES, THEMES, type TextSize, type Theme } from '../../look'
import { phoneUrl } from '../../qr'
import { look, onLook, setLook } from './look'
import { Qr } from './Qr'
import { followKept, toKeep } from './notes'
import { Levels, More } from './Levels'
import { keptOrNot, KEY_TROUBLE, missing, PHONE_LINK } from './model'
import { Btn, CopyLine, IconBtn, Switch, type OnError } from './parts'
import { FixSites } from './FixSites'
import { SpentSums } from './Spent'

export function Settings({ state, shop, onClose, onError }: { state: BlueState; shop: string | null; onClose: () => void; onError: OnError }) {
  return <Modal label="Beállítások" onClose={onClose} className="mt-[6vh]! w-[min(560px,94vw)]">
    <div className="flex max-h-[84vh] flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-border py-1.5 pr-1.5 pl-5">
        <h2 className="min-w-0 flex-1 text-base font-semibold">Beállítások</h2>
        <IconBtn label="Bezárás" onClick={onClose}><X /></IconBtn>
      </header>
      <div className="min-h-0 divide-y divide-border overflow-y-auto px-5">
        {state.goalsLoaded && <LoadedGoals key={state.goalsLoaded} text={state.goalsLoaded} now={state.goals} onError={onError} />}
        {state.supported && <Levels state={state} onError={onError} />}
        {state.supported && <Thinking state={state} onError={onError} />}
        {state.supported && <MachineSwitch state={state} onError={onError} />}
        <Reconnect state={state} onError={onError} />
        {state.supported && <PhoneSwitch state={state} onError={onError} />}
        <FixSites list={state.sites ?? []} onError={onError} />
        <label className="flex cursor-pointer items-start gap-4 py-4">
          <span className="min-w-0 flex-1"><span className="font-medium">Reggeli átnézés</span>
            <span className="mt-1 block text-muted-foreground">BLUE minden reggel magától átnézi (holnaptól, a Claude-keretedből, ha fut az app)</span></span>
          <Switch checked={state.daily} disabled={!state.supported} onChange={(e) => void api.blue.daily(e.target.checked, shop).catch(onError)} />
        </label>
        <label className="flex cursor-pointer items-start gap-4 py-4">
          <span className="min-w-0 flex-1"><span className="font-medium">Kis ablak a többi ablak fölött</span>
            <span className="mt-1 block text-muted-foreground">Látod, dolgozik-e BLUE, és hány dolog vár rád. Jóváhagyni itt nem lehet.</span></span>
          <Switch checked={state.mini} disabled={!state.supported} onChange={(e) => void api.blue.mini(e.target.checked).catch(onError)} />
        </label>
        <label className="flex cursor-pointer items-start gap-4 py-4">
          <span className="min-w-0 flex-1"><span className="font-medium">Ne aludjon el a gép, amíg BLUE dolgozik</span>
            <span className="mt-1 block text-muted-foreground">A képernyő közben kikapcsolhat. Akkumulátorról nem tartja ébren a gépet, és ha lehajtod a laptop fedelét, az így is elalszik.</span></span>
          <Switch checked={state.awake} disabled={!state.supported} onChange={(e) => void api.blue.awake(e.target.checked).catch(onError)} />
        </label>
        <SpentSums onError={onError} />
        <Appearance />
      </div>
    </div>
  </Modal>
}

const THEME_WORD: Record<Theme, string> = { system: 'Rendszer szerint', dark: 'Sötét', light: 'Világos' }
const SIZE_WORD: Record<TextSize, string> = { normal: 'Normál', large: 'Nagy', larger: 'Nagyobb' }

function Appearance() {
  const [now, setNow] = useState(look)
  useEffect(() => onLook(setNow), [])
  return <section aria-label="Megjelenés" className="flex flex-col gap-3 py-4">
    <h3 className="font-medium">Megjelenés</h3>
    <Choice label="Téma" name="theme" value={now.theme} options={THEMES} words={THEME_WORD} onChange={(theme) => setNow(setLook({ theme }))} />
    <Choice label="Betűméret" name="size" value={now.size} options={SIZES} words={SIZE_WORD} onChange={(size) => setNow(setLook({ size }))} />
  </section>
}

/** Which Claude BLUE thinks with, and how hard. */
function Thinking({ state, onError }: { state: BlueState; onError: OnError }) {
  // The next click builds on this one, also before the app has answered.
  const [chosen, setChosen] = useState<BlueState['brain'] | null>(null)
  // Not at the answer to the click before it.
  useEffect(() => setChosen((c) => c && (c.model !== state.brain.model || c.effort !== state.brain.effort) ? c : null), [state.brain.model, state.brain.effort])
  const { model, effort } = chosen ?? state.brain
  const set = (brain: BlueState['brain']): void => { setChosen(brain); void api.blue.brain(brain).catch((err) => { setChosen(null); onError(err) }) }
  return <section aria-labelledby="blue-thinking" className="flex flex-col gap-3 py-4">
    <div>
      <h3 id="blue-thinking" className="font-medium">Claude modell és gondolkodás</h3>
      <p className="mt-1 text-muted-foreground">Ezzel dolgozik BLUE és a webes csapata. A választásod a következő új beszélgetéstől él, a mostanit nem zavarja meg. A gép többi ügynöke a saját beállításával fut tovább. Az itt írt verziókhoz friss Claude Code kell: egy régebbi az általa ismert legújabbat indítja.</p>
    </div>
    <Choice label="Modell" name="model" value={model} options={MODELS} words={MODEL_WORD} best={RECOMMENDED.model} onChange={(m) => set({ model: m, effort })} />
    {model === 'own'
      ? <p className="text-muted-foreground">BLUE azzal a modellel és erősséggel indul, amelyet a Claude Code a fiókodhoz magától választ.</p>
      : <>
        <Choice label="Mennyit gondolkodjon" name="effort" value={effort} options={EFFORTS} words={EFFORT_WORD} best={RECOMMENDED.effort} onChange={(e) => set({ model, effort: e })} />
        <p className="text-muted-foreground">Minél magasabb, annál alaposabb, de lassabb is, és hamarabb fogy tőle a Claude-kereted.</p>
      </>}
  </section>
}

/** Native radios drawn as one row: the arrows move between them, and the chosen one has a check mark. best: the one we recommend. */
function Choice<T extends string>({ label, name, value, options, words, best, onChange }: { label: string; name: string; value: T; options: readonly T[]; words: Record<T, string>; best?: T; onChange: (v: T) => void }) {
  return <fieldset className="m-0 min-w-0 border-0 p-0">
    <legend className="mb-1.5 p-0 text-muted-foreground">{label}</legend>
    <div className="flex gap-1 rounded-lg bg-background p-1 ring-1 ring-border">{options.map((o) => <label key={o} className="relative min-w-0 flex-1 cursor-pointer">
      <input type="radio" name={`look-${name}`} checked={o === value} onChange={() => onChange(o)} className="peer absolute inset-0 m-0 cursor-pointer appearance-none rounded-md" />
      <span className="pointer-events-none flex min-h-11 items-center justify-center gap-1.5 rounded-md px-2 text-center text-muted-foreground peer-checked:bg-accent peer-checked:font-medium peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-ring">
        {o === value && <Check aria-hidden className="size-4 shrink-0" />}<span className="min-w-0">{words[o]}{o === best && <span className="block text-xs font-normal">ajánlott</span>}</span></span>
    </label>)}</div>
  </fieldset>
}

function MachineSwitch({ state, onError }: { state: BlueState; onError: OnError }) {
  const set = (on: boolean, free: boolean): void => void api.blue.machine(on, free).catch(onError)
  /** The one switch that makes „Önálló” of it asks twice, as the level does. */
  const [sure, setSure] = useState(false)
  /** …and so does the one that lets commands go. */
  const [sureAuto, setSureAuto] = useState(false)
  const auto = (on: boolean): void => void api.blue.machineAuto(on).catch(onError)
  return <div className="py-4">
    <label className="flex cursor-pointer items-start gap-4">
      <span className="min-w-0 flex-1"><span className="font-medium">Egész gép</span>
        <span className="mt-1 block text-muted-foreground">BLUE látja a többi Claude- és Codex-paneledet meg az fcc-worker rajokat. Üzenhet nekik, új ügynököt indíthat, megállíthatja őket, és bezárhatja, amit ő nyitott. Ők pedig a <code className="font-mono text-xs">blue</code> paranccsal adhatnak neki feladatot. A bekapcsolás a következő indításkor lép életbe, a kikapcsolás azonnal.{state.looksOnly && ' A „Csak néz” szinten zárva van: előbb válassz fent másikat.'}</span></span>
      <Switch checked={state.machine} disabled={state.looksOnly} onChange={(e) => set(e.target.checked, false)} />
    </label>
    {state.machine && <label className="mt-4 flex cursor-pointer items-start gap-4 border-l-2 border-busy/60 pl-3">
      <span className="min-w-0 flex-1"><span className="font-medium">Kérdezés nélkül irányíthat</span>
        <span className="mt-1 block text-muted-foreground">Kikapcsolva minden üzenetet, indítást és megállítást te hagysz jóvá. Bekapcsolva BLUE magától indít külön munkafában, megállít és üzen. Egy másik ügynök engedélykérésére így is csak a te igeneddel válaszolhat (hacsak az Automata mód nincs bekapcsolva), és minden szinten megkérdez, ha közzétételről, fizetésről, törlésről, rendelésről, vevőnek szánt üzenetről kód feltöltéséről vagy skill futtatásáról van szó. Az ügynökök parancsokat is futtathatnak a gépeden, és törlés előtt is csak a legsúlyosabb esetekben állnak meg (adatbázis, kulcs, rendszer, másik gép, a git előélete); BLUE pedig idegen szöveget is olvas a weboldaladról, ezért csak akkor engedd, ha megbízol benne.</span></span>
      <Switch checked={state.machineFree} onChange={(e) => e.target.checked ? setSure(true) : set(true, false)} />
    </label>}
    {sure && <More title="Kérdezés nélkül irányíthat?" rows={rowsOf({ ...state, machineFree: false }, 'free').filter((r) => r.key === 'machineFree')} busy={false} onNo={() => setSure(false)} onYes={() => { setSure(false); set(true, true) }} />}
    {state.machine && <label className="mt-4 flex cursor-pointer items-start gap-4 border-l-2 border-busy/60 pl-3">
      <span className="min-w-0 flex-1"><span className="font-medium">Másik Claude-fiókodat is használhatja kérdezés nélkül</span>
        <span className="mt-1 block text-muted-foreground">Ha az alapértelmezett Claude-fiókod kerete fogytán van, BLUE az új ügynököt egy másik fiókoddal indítja, amelyikkel ezen a gépen az authmuxban már be vagy jelentkezve. A fiók miatt nem kérdez, a beszélgetésben megírja, melyikre váltott és miért. Belépni, fiókot hozzáadni, törölni vagy az alapértelmezettet átállítani nem tud. A mostani Haszno-kulcshoz tartozik.</span>
        <span className="mt-1 block">{state.machineFree
          ? 'A „Kérdezés nélkül irányíthat” is be van kapcsolva, így az ügynök indítását sem kell jóváhagynod. Tervnél, más cue-profilnál, telefonos üzenet és bolti adat után továbbra is kérdez.'
          : 'Az ügynök indítását így is te hagyod jóvá. Ha azt sem szeretnéd, kapcsold be fent a „Kérdezés nélkül irányíthat” kapcsolót is.'}</span></span>
      <Switch checked={state.machineAccounts} disabled={!state.account} onChange={(e) => void api.blue.machineAccounts(e.target.checked).catch(onError)} />
    </label>}
    {state.machine && <label className="mt-4 flex cursor-pointer items-start gap-4 border-l-2 border-busy/60 pl-3">
      <span className="min-w-0 flex-1"><span className="font-medium">Válaszol az ügynökök kérdéseire</span>
        <span className="mt-1 block text-muted-foreground">Ha egy ügynököd kérdez, és egy percig nem felelsz neki, BLUE válaszol helyetted a céljaid szerint. Ami a te döntésed (pénz, kulcs, fiók, törlés, éles kiadás, ügyfélnek küldött üzenet, engedélykérés), vagy amiben nem biztos, arra nem felel: arról értesítést kapsz itt, és ha a telefonos elérés be van kapcsolva, a telefonodon is. Minden válaszát látod a „Gépem” oldalon. Csak akkor megy, ha fut az app, és a Claude-keretedből fogyaszt.</span></span>
      <Switch checked={state.machineAnswers} onChange={(e) => void api.blue.machineAnswers(e.target.checked).catch(onError)} />
    </label>}
    {state.machine && state.machineAnswers && <Goals saved={state.goals} onError={onError} />}
    {state.machine && <label className="mt-4 flex cursor-pointer items-start gap-4 border-l-2 border-busy/60 pl-3">
      <span className="min-w-0 flex-1"><span className="font-medium">Terminált is használhat</span>
        <span className="mt-1 block text-muted-foreground">BLUE látja a sima terminálablakaidat is, a tmuxban és ebben az appban, és parancsot futtathat a gépeden, ha a feladathoz kell. Minden parancsot előbb te olvasol el és hagysz jóvá, akkor is, ha a „Kérdezés nélkül irányíthat” be van kapcsolva. Ezen csak az Automata mód enged. A parancs külön panelben fut, a te ablakaidba BLUE nem ír. Ha a telefonról is irányíthatja a gépet, ott is jóváhagyhatod. A következő beszélgetéstől él, a kikapcsolás azonnal.</span></span>
      <Switch checked={state.machineTerminal} onChange={(e) => void api.blue.machineTerminal(e.target.checked).catch(onError)} />
    </label>}
    {state.machine && <label className="mt-4 flex cursor-pointer items-start gap-4 border-l-2 border-busy/60 pl-3">
      <span className="min-w-0 flex-1"><span className="font-medium">Automata mód</span>
        <span className="mt-1 block text-muted-foreground">BLUE nem vár rád ott, ahol az app maga is végignézte a parancsot, és nem talált benne semmit, ami a te döntésed: tesztet futtat, fájlt néz, commitol, a munkaágba behozza a main frissítéseit, és egyszeri igennel felel a többi ügynök ilyen engedélykérésére, akkor is, ha BLUE épp nem dolgozik. Magától indít, megállít és üzen is, telefonos feladatnál is.{!state.machineTerminal && ' Saját parancsot csak akkor futtat, ha fent a „Terminált is használhat” is be van kapcsolva.'}</span>
        <span className="mt-1 block text-muted-foreground">Továbbra is megkérdez: törlés, kód feltöltése és beolvasztása, közzététel, pénz és kredit, rendelés, levél, kulcsok, módosítás a Hasznóban, és minden, amit az app nem ismer vagy nem tudott végignézni. Időzített feladatban, bolti adatok olvasása és más ügynök üzenete után is kérdez. Ez biztonsági háló, nem garancia. Ami így megy, azt a „Mire mondtál igent?” oldalon látod.</span></span>
      <Switch checked={state.machineAuto} onChange={(e) => e.target.checked ? setSureAuto(true) : auto(false)} />
    </label>}
    {sureAuto && <More title="Bekapcsolod az Automata módot?" rows={rowOn('machineAuto')} busy={false} onNo={() => setSureAuto(false)} onYes={() => { setSureAuto(false); auto(true) }} />}
    {state.machine && <label className="mt-4 flex cursor-pointer items-start gap-4 border-l-2 border-busy/60 pl-3">
      <span className="min-w-0 flex-1"><span className="font-medium">Telefonról is irányíthatja a gépet</span>
        <span className="mt-1 block text-muted-foreground">Ha a telefonodról írsz BLUE-nak, akkor is látja és vezetheti a gép többi ügynökét. Amit a gépen kezdtél el, annak a kéréseire is válaszolhatsz a telefonról. Minden üzenetet, indítást, megállítást és bezárást te hagysz jóvá, a telefonon is, hacsak az Automata mód nincs bekapcsolva. A telefon a kért műveletet mutatja (a BLUE által írt szöveget és mappát), és azt, hány ügynök dolgozik, pihen vagy vár rád, melyik mióta fut és milyen programmal; amelyik épp dolgozik, azt onnan egyenként le is állíthatod. A nevüket és a kérdésüket csak az alábbi kapcsolóval. Engedélykérésre csak a gépnél válaszolhatsz. Miután BLUE ilyen futásban a gépen dolgozott, a válaszait csak a gépnél olvashatod, hacsak alább nem engeded. A mostani Haszno-kulcshoz tartozik.</span></span>
      <Switch checked={state.machinePhone} disabled={!state.account} onChange={(e) => void api.blue.machinePhone(e.target.checked).catch(onError)} />
    </label>}
    {state.machine && <label className="mt-4 ml-4 flex cursor-pointer items-start gap-4 border-l-2 border-busy/60 pl-3">
      <span className="min-w-0 flex-1"><span className="font-medium">A telefonon BLUE válaszai is olvashatók</span>
        <span className="mt-1 block text-muted-foreground">Csak az előző kapcsolóval együtt működik. Bekapcsolva a telefonon is látod BLUE üzeneteit, összefoglalóját és az ügynökei nevét, miután a gépen dolgozott, és a böngészőről küldött képeit is, továbbá a gép többi ügynökének nevét, projektjét, a képernyőjük utolsó sorát (min dolgoznak) és a kérdéseiket, amelyekre onnan válaszolni is tudsz, és közvetlenül is írhatsz nekik. A legutóbbi lépéseknél azt is, mi ment be és mi jött ki, rövidítve. Ha a telefonon megnyitod egy ügynök beszélgetését, az átmegy a haszno.com-on: amit írtál neki, amit válaszolt, és a lépései a parancsokkal és a kimenetük elejével. A haszno.com ezt az utolsó megnézés után 10 napig őrzi, hogy a telefonon újra megnyithasd, aztán törli. A kulcsnak vagy jelszónak látszó részeket az app előtte kitakarja; amit nem ismer fel annak, az látszik. Így olyan szöveg is kikerülhet a haszno.com-on át a telefonodra, amit BLUE a gépeden olvasott, például egy másik ügynök képernyőjéről. A telefon ilyenkor ezeket is megkapja: a pull requestek tárolóját, címét, állapotát és a módosított sorok számát; a befejezett feladatok nevét és projektjét; annak a Claude-fióknak a nevét, amelyikkel egy ügynök fut (e-mail-címnél csak a @ előtti részt); a projektjeid nevét, GitHub-tárolóját és ágát, és azt, hogy mennyi munka nincs bennük commitolva vagy feltöltve; a gépen lévő receptek, skillek és perjeles parancsok nevét és egysoros leírását, hogy onnan is elindíthasd őket; és a BLUE által ajánlott üzeneteket. Kikapcsolva mindez a gépnél marad, miután BLUE a gépen dolgozott; előtte az ajánlott üzenetek és a bolti ügynökök neve enélkül is átmegy. Amikor kikapcsolod, a haszno.com az addig mentett beszélgetéseket is törli, azokat is, amelyeket BLUE-val folytattál. A mostani Haszno-kulcshoz tartozik.</span></span>
      <Switch checked={state.machinePhoneWords} disabled={!state.account || !state.machinePhone} onChange={(e) => void api.blue.machinePhoneWords(e.target.checked).catch(onError)} />
    </label>}
    {state.machine && <label className="mt-4 ml-4 flex cursor-pointer items-start gap-4 border-l-2 border-busy/60 pl-3">
      <span className="min-w-0 flex-1"><span className="font-medium">Telefonról engedélyt is adhatok</span>
        <span className="mt-1 block text-muted-foreground">Csak az előző két kapcsolóval együtt működik. Ha a gép egyik ügynöke engedélyt kér (például egy parancs futtatására vagy törlésre), a telefonodon elolvasod a teljes kérdést, és ott választasz a válaszai közül. Amit a Claude Code auto módja állított meg, azt onnan egyszer futtathatod, vagy megállítva hagyhatod. Ami nem fér ki egészben, vagy kulcsnak látszó szöveg van benne, arra csak a gépnél válaszolhatsz. Figyelem: aki a telefonodon be van lépve a Haszno-fiókodba, az is adhat így engedélyt. A mostani Haszno-kulcshoz tartozik.</span></span>
      <Switch checked={state.machinePhonePicks} disabled={!state.account || !state.machinePhoneWords} onChange={(e) => void api.blue.machinePhonePicks(e.target.checked).catch(onError)} />
    </label>}
  </div>
}

/** Goals from a settings file. The whole text stands above the buttons, never in a box that scrolls by itself: BLUE answers by it. */
function LoadedGoals({ text, now, onError }: { text: string; now: string; onError: OnError }) {
  const [busy, setBusy] = useState(false)
  const answer = (yes: boolean): void => { setBusy(true); void api.blue.goalsAnswer(text, yes).catch(onError).finally(() => setBusy(false)) }
  const words = 'mt-2 rounded-lg bg-background px-3 py-2 whitespace-pre-wrap ring-1 ring-input select-text [overflow-wrap:anywhere]'
  return <section aria-labelledby="loaded-goals" className="py-4">
    <h3 id="loaded-goals" className="font-medium text-busy">Betöltött célok várnak rád</h3>
    <p className="mt-1 text-muted-foreground">Ez a szöveg a beállításfájlból jött. Olvasd végig: ha elfogadod, BLUE ezek szerint válaszol az ügynökeid kérdéseire. Addig {now ? 'a mostani céljaid érvényesek' : 'nem használja'}.</p>
    <p dir="auto" className={words}>{text}</p>
    {now && <details className="group mt-1"><summary className="-mx-2 flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md px-2 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden"><ChevronRight aria-hidden className="size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />Ennek a helyére kerülne: a mostani céljaid</summary><p dir="auto" className={words}>{now}</p></details>}
    <div className="mt-3 flex flex-wrap justify-end gap-2"><Btn disabled={busy} onClick={() => answer(false)}>Nem kell</Btn><Btn primary disabled={busy} onClick={() => answer(true)}>Elolvastam, ezek a céljaim</Btn></div>
  </section>
}

/** Saved when the owner leaves the field, or closes the dialog. */
function Goals({ saved, onError }: { saved: string; onError: OnError }) {
  const [field, setField] = useState({ text: saved, base: saved })
  useEffect(() => setField((f) => followKept(f, saved)), [saved])
  const latest = useRef(field)
  latest.current = field
  const save = (): void => {
    const { text, base } = latest.current
    if (toKeep(latest.current) === null) return
    setField({ text, base: text })
    void api.blue.goals(text).catch((err) => { setField((f) => ({ ...f, base })); onError(err) })
  }
  useEffect(() => () => save(), [])
  return <label className="mt-4 ml-4 block border-l-2 border-busy/60 pl-3">
    <span className="font-medium">A céljaid</span>
    <span className="mt-1 block text-muted-foreground">Írd le pár mondatban, mit szeretnél elérni, és mi a fontosabb, ha választani kell. BLUE ezek szerint válaszol.</span>
    <textarea value={field.text} maxLength={2000} rows={4} onChange={(e) => setField({ ...field, text: e.target.value })} onBlur={save}
      placeholder="Például: A webshop januárban induljon. Előbb a hibák, aztán az új funkciók. Az egyszerűbb megoldást válaszd."
      className="mt-2 w-full resize-y rounded-lg bg-background px-3 py-2 ring-1 ring-input placeholder:text-muted-foreground" />
  </label>
}

/** Also with the phone switched off: the other work needs the key too. */
function Reconnect({ state, onError }: { state: BlueState; onError: OnError }) {
  const [connecting, setConnecting] = useState(false)
  if (!state.keyTrouble) return null
  const connect = (): void => { setConnecting(true); void api.blue.connect().catch(onError).finally(() => setConnecting(false)) }
  return <div className="py-4">
    <span className="font-medium">Haszno-kapcsolat</span>
    <p role="status" className="mt-1 text-muted-foreground">{KEY_TROUBLE[state.keyTrouble] ? `${KEY_TROUBLE[state.keyTrouble]} ${keptOrNot(state)}` : missing({ ...state, supported: true, tmux: true, claude: true })?.text}</p>
    <Btn className="mt-3" disabled={connecting} onClick={connect}>{connecting ? 'Kérés folyamatban…' : 'Összekötés újra'}</Btn>
  </div>
}

function PhoneSwitch({ state, onError }: { state: BlueState; onError: OnError }) {
  const { on, link, note, address } = state.phone
  return <div className="py-4">
    <label className="flex cursor-pointer items-start gap-4">
      <span className="min-w-0 flex-1"><span className="font-medium">Telefonról is elérhető</span>
        <span className="mt-1 block text-muted-foreground">Az üzeneteid és BLUE válaszai a haszno.com-on át mennek, ezért a gépnek meg az appnak bekapcsolva kell maradnia. A korábbi beszélgetéseidet a haszno.com az utolsó üzenetük után 10 napig őrzi, hogy a telefonon újra megnyithasd őket, aztán törli. Ha ezt a kapcsolót kikapcsolod, a haszno.com mindent azonnal töröl, amit a telefonnak őrzött; ehhez internet kell. A telefonról indított munka csak az „Egész gép” alatti külön kapcsolóval látja a gépedet, és a weboldal vázlatán kívül csak a jóváhagyásoddal módosít. Ha a gépnél indított munkában BLUE az egész gépet látja, a válaszaiban onnan is lehet adat.</span></span>
      <Switch checked={on} onChange={(e) => void api.blue.phone(e.target.checked).catch(onError)} />
    </label>
    {(on || note) && <p role="status" className="mt-3 text-muted-foreground">{note ?? PHONE_LINK[link]}</p>}
    {on && <>
      <div className="mt-2"><CopyLine text={address.replace(/^https:\/\//, '')} /></div>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <Qr text={phoneUrl(address)} label={`QR-kód: ${address.replace(/^https:\/\//, '')}`} />
        <p className="min-w-40 flex-1 text-muted-foreground">Olvasd be a telefonoddal, és lépj be ugyanazzal a fiókkal. A kódban csak ez a cím van.</p>
      </div>
    </>}
  </div>
}
