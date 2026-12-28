// Everything the owner sets once: kept out of the way, in one dialog. The sections stand at the left, the chosen one beside them.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Bot, Check, ChartNoAxesColumn, ChevronRight, Contrast, KeyRound, MessageCircle, MessageCircleQuestion, Monitor, Moon, PictureInPicture2, Play, ShieldCheck, ShieldQuestion, Smartphone, Sunrise, Terminal, Type, Workflow, X, Zap } from 'lucide-react'
import type { BlueState } from '../../types'
import { api } from '../api'
import { ClaudeLogo } from '../shell/PayerLogos'
import { Modal, cx } from '../shell/ui'
import { EFFORT_WORD, EFFORTS, MODEL_WORD, MODELS, RECOMMENDED, type Model } from '../../brain'
import { rowOn, rowsOf } from '../../levels'
import { SIZES, THEMES, type TextSize, type Theme } from '../../look'
import { phoneUrl } from '../../qr'
import { look, onLook, setLook } from './look'
import { Qr } from './Qr'
import { followKept, toKeep } from './notes'
import { Levels, More } from './Levels'
import { Fold, Pill, Tile } from './marks'
import { keptOrNot, KEY_TROUBLE, missing, PHONE_LINK } from './model'
import { PayerChoice } from './Credits'
import { Btn, CopyLine, IconBtn, type OnError } from './parts'
import { FixSites } from './FixSites'
import { Group, Setting } from './SettingRow'
import { SECTION_WORD, sectionByKey, sectionShown, sectionsOf, type SectionId } from './settingsSections'
import { SpentSums } from './Spent'

const ICON: Record<SectionId, ReactNode> = {
  wait: <MessageCircle />, may: <ShieldCheck />, model: <Bot />, machine: <Monitor />, phone: <Smartphone />, daily: <Sunrise />, spent: <ChartNoAxesColumn />, look: <Contrast />
}

/** at: the section it opens on, for who asks for one. */
export function Settings({ state, shop, at, onClose, onError }: { state: BlueState; shop: string | null; at?: SectionId; onClose: () => void; onError: OnError }) {
  const list = sectionsOf(state)
  const [chosen, setChosen] = useState<SectionId | null>(at ?? null)
  const now = sectionShown(list, chosen)
  const tabs = useRef<Partial<Record<SectionId, HTMLButtonElement | null>>>({})
  const open = (id: SectionId): void => { setChosen(id); tabs.current[id]?.focus() }
  // At the opening, and when the section that held the keyboard is gone (its question is answered): never without a place.
  useEffect(() => { setChosen(now); tabs.current[now]?.focus() }, [now === chosen])
  const onKey = (e: KeyboardEvent): void => {
    const next = sectionByKey(list, now, e.key)
    if (next) { e.preventDefault(); open(next) }
  }
  const shown: Record<SectionId, () => ReactNode> = {
    wait: () => <>
      {state.goalsLoaded && <LoadedGoals key={state.goalsLoaded} text={state.goalsLoaded} now={state.goals} onError={onError} />}
      <Reconnect state={state} onError={onError} />
    </>,
    may: () => <>
      {state.supported && <Levels state={state} onError={onError} />}
      <FixSites list={state.sites ?? []} onError={onError} />
    </>,
    model: () => <><PayerChoice state={state} onError={onError} /><Thinking state={state} onError={onError} /></>,
    machine: () => <MachineSwitch state={state} onError={onError} />,
    phone: () => <PhoneSwitch state={state} onMachine={() => open('machine')} onError={onError} />,
    daily: () => <Group>
      <Setting icon={<Sunrise />} name="Reggeli átnézés" line={`BLUE minden reggel magától átnézi (holnaptól, a ${state.credits?.on ? 'Haszno-kreditedből' : 'Claude-keretedből'}, ha fut az app)`}
        on={state.daily} disabled={!state.supported} onChange={(on) => void api.blue.daily(on, shop).catch(onError)} />
      <Setting icon={<Moon />} name="Ne aludjon el a gép, amíg BLUE dolgozik" line="A képernyő közben kikapcsolhat. Akkumulátorról nem tartja ébren a gépet, és ha lehajtod a laptop fedelét, az így is elalszik."
        on={state.awake} disabled={!state.supported} onChange={(on) => void api.blue.awake(on).catch(onError)} />
      <Setting icon={<PictureInPicture2 />} name="Kis ablak a többi ablak fölött" line="Látod, dolgozik-e BLUE, és hány dolog vár rád. Jóváhagyni itt nem lehet."
        on={state.mini} disabled={!state.supported} onChange={(on) => void api.blue.mini(on).catch(onError)} />
    </Group>,
    spent: () => <SpentSums onError={onError} />,
    look: () => <Appearance />
  }
  // React hands the Escape of the second yes on to this dialog too: that one closes alone.
  const close = (): void => { if (document.querySelectorAll('dialog[open]').length < 2) onClose() }
  return <Modal label="Beállítások" onClose={close} className="mt-[7.5vh]! w-[min(860px,94vw)] overflow-hidden rounded-2xl!">
    <div className="flex h-[min(720px,85vh)] max-[760px]:flex-col">
      <div className="flex w-56 shrink-0 flex-col border-r border-border bg-sidebar max-[760px]:w-full max-[760px]:border-r-0 max-[760px]:border-b">
        <h2 className="px-5 pt-5 pb-3 text-lg font-semibold tracking-tight max-[760px]:pb-1">Beállítások</h2>
        <div role="tablist" aria-label="Beállítások részei" onKeyDown={onKey} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3 max-[760px]:flex-none max-[760px]:flex-row max-[760px]:flex-wrap">
          {list.map((id) => <button key={id} ref={(el) => { tabs.current[id] = el }} type="button" role="tab" id={`set-${id}`} aria-selected={id === now} aria-controls={`set-${id}-panel`} tabIndex={id === now ? 0 : -1} onClick={() => open(id)}
            className={cx('flex min-h-11 shrink-0 items-center gap-3 rounded-xl px-3 text-left text-sm [&_svg]:size-4.5 [&_svg]:shrink-0', id === now ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground')}>
            <span aria-hidden>{ICON[id]}</span><span className="min-w-0 flex-1">{SECTION_WORD[id]}</span>{id === 'wait' && <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-identity" />}</button>)}
        </div>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-3 py-2 pr-2 pl-6 max-[760px]:pl-5">
          <h3 className="min-w-0 flex-1 text-base font-semibold">{now === 'may' ? 'Mit tehet BLUE magától' : SECTION_WORD[now]}</h3>
          <IconBtn label="Bezárás" onClick={onClose}><X /></IconBtn>
        </header>
        {/* The others are only hidden: what was begun there stays. */}
        {list.map((id) => <div key={id} role="tabpanel" id={`set-${id}-panel`} aria-labelledby={`set-${id}`} className={cx('relative min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 pt-1 pb-6 motion-safe:animate-rise', id === now ? 'flex' : 'hidden')}>{shown[id]()}</div>)}
      </div>
    </div>
  </Modal>
}

const THEME_WORD: Record<Theme, string> = { system: 'Rendszer szerint', dark: 'Sötét', light: 'Világos' }
const SIZE_WORD: Record<TextSize, string> = { normal: 'Normál', large: 'Nagy', larger: 'Nagyobb' }

function Appearance() {
  const [now, setNow] = useState(look)
  useEffect(() => onLook(setNow), [])
  return <Group>
    <Pick icon={<Contrast />} label="Téma"><Choice label="Téma" name="theme" value={now.theme} options={THEMES} words={THEME_WORD} onChange={(theme) => setNow(setLook({ theme }))} /></Pick>
    <Pick icon={<Type />} label="Betűméret"><Choice label="Betűméret" name="size" value={now.size} options={SIZES} words={SIZE_WORD} onChange={(size) => setNow(setLook({ size }))} /></Pick>
  </Group>
}

/** A setting with a few ready choices under its name. */
function Pick({ icon, label, line, children }: { icon: ReactNode; label: string; line?: string; children: ReactNode }) {
  return <div className="px-4 py-3">
    <div aria-hidden={!line || undefined} className="flex min-h-9 items-center gap-3"><Tile className="self-start">{icon}</Tile>
      <div className="min-w-0 flex-1"><p className="text-read font-medium">{label}</p>{line && <p className="mt-0.5 text-muted-foreground">{line}</p>}</div></div>
    <div className="mt-3">{children}</div>
  </div>
}

const MODEL_ABOUT: Record<Model, string> = {
  opus: 'A legokosabb: a nagyobb, összetett feladatokhoz is.', sonnet: 'Gyorsabb, és lassabban fogy tőle a kereted.', haiku: 'A leggyorsabb, egyszerű feladatokhoz.',
  own: 'BLUE azzal a modellel és erősséggel indul, amelyet a Claude Code a fiókodhoz magától választ.'
}

/** Which Claude BLUE thinks with, and how hard. */
function Thinking({ state, onError }: { state: BlueState; onError: OnError }) {
  // The next click builds on this one, also before the app has answered.
  const [chosen, setChosen] = useState<BlueState['brain'] | null>(null)
  // Not at the answer to the click before it.
  useEffect(() => setChosen((c) => c && (c.model !== state.brain.model || c.effort !== state.brain.effort) ? c : null), [state.brain.model, state.brain.effort])
  const { model, effort } = chosen ?? state.brain
  const set = (brain: BlueState['brain']): void => { setChosen(brain); void api.blue.brain(brain).catch((err) => { setChosen(null); onError(err) }) }
  return <>
    <div className="px-1 text-muted-foreground">
      <p>Ezzel a modellel dolgozik BLUE és a webes csapata. A választásod a következő új beszélgetéstől él, a mostanit nem zavarja meg.</p>
      <Fold label="Részletek"><p>{state.credits?.on ? 'Haszno-kredittel a BLUE által a gépen indított Claude-ügynökök is ezzel a modellel dolgoznak, a többi a saját beállításával fut tovább.' : 'A gép többi ügynöke a saját beállításával fut tovább.'} Az itt írt verziókhoz friss Claude Code kell: egy régebbi az általa ismert legújabbat indítja.</p></Fold>
    </div>
    <Group title="Claude modell">{MODELS.map((m) => <label key={m} className="relative flex min-h-15 cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-secondary/50">
      <input type="radio" name="look-model" checked={m === model} onChange={() => set({ model: m, effort })} aria-label={m === RECOMMENDED.model ? `${MODEL_WORD[m]}, ajánlott` : MODEL_WORD[m]} aria-describedby={`model-${m}`} className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-2xl" />
      <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 text-read font-medium">{MODEL_WORD[m]}{m === RECOMMENDED.model && <Pill tone="wait">Ajánlott</Pill>}</span>
        <span id={`model-${m}`} className="mt-0.5 block text-muted-foreground">{m === 'own' && state.credits?.on ? 'Haszno-kredittel ilyenkor is az ajánlott modellel indul.' : m === 'sonnet' && state.credits?.on ? 'Gyorsabb, és lassabban fogy tőle a kredited.' : MODEL_ABOUT[m]}</span></span>
      {m === model && <Check aria-hidden className="size-5 shrink-0 text-identity-fg motion-safe:animate-pop" />}
    </label>)}</Group>
    {model !== 'own' && <Group title="Gondolkodás"><Pick icon={<Workflow />} label="Mennyit gondolkodjon" line={`Minél magasabb, annál alaposabb, de lassabb is, és hamarabb fogy tőle a ${state.credits?.on ? 'kredited' : 'Claude-kereted'}.`}>
      <Choice label="Mennyit gondolkodjon" name="effort" value={effort} options={EFFORTS} words={EFFORT_WORD} best={RECOMMENDED.effort} onChange={(e) => set({ model, effort: e })} /></Pick></Group>}
  </>
}

/** Native radios drawn as one row: the arrows move between them. best: the one we recommend. */
function Choice<T extends string>({ label, name, value, options, words, best, onChange }: { label: string; name: string; value: T; options: readonly T[]; words: Record<T, string>; best?: T; onChange: (v: T) => void }) {
  return <fieldset className="m-0 min-w-0 border-0 p-0">
    <legend className="sr-only">{label}</legend>
    <div className="flex gap-1 rounded-2xl bg-secondary p-1">{options.map((o) => <label key={o} className="relative min-w-0 flex-1 cursor-pointer">
      <input type="radio" name={`look-${name}`} checked={o === value} onChange={() => onChange(o)} className="peer absolute inset-0 m-0 cursor-pointer appearance-none rounded-xl" />
      <span className="pointer-events-none flex min-h-11 items-center justify-center rounded-xl px-2 text-center text-sm text-muted-foreground peer-checked:bg-background peer-checked:font-semibold peer-checked:text-foreground peer-checked:ring-1 peer-checked:ring-border peer-hover:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-ring">
        <span className="min-w-0">{words[o]}{o === best && <span className="block text-xs font-normal">ajánlott</span>}</span></span>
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
  return <>
    <Group>
      <Setting icon={<Monitor />} name="Egész gép" line="BLUE látja a többi Claude- és Codex-paneledet meg az fcc-worker rajokat."
        points={['Üzenhet nekik, új ügynököt indíthat, megállíthatja őket, és bezárhatja, amit ő nyitott.',
          { text: <>Ők pedig a <code className="font-mono text-xs">blue</code> paranccsal adhatnak neki feladatot.</> },
          'A bekapcsolás a következő indításkor lép életbe, a kikapcsolás azonnal.',
          state.looksOnly && { warn: true, text: 'A „Csak néz” szinten zárva van: előbb válassz másikat a „Mit tehet BLUE” részben.' }]}
        on={state.machine} disabled={state.looksOnly} onChange={(on) => set(on, false)} />
    </Group>
    {state.machine && <Group title="Mit tehet a gépeden">
      <Setting icon={<Play />} name="Kérdezés nélkül irányíthat" line="Kikapcsolva minden üzenetet, indítást és megállítást te hagysz jóvá."
        points={['Bekapcsolva BLUE magától indít külön munkafában, megállít és üzen.',
          'Egy másik ügynök engedélykérésére így is csak a te igeneddel válaszolhat (hacsak az Automata mód nincs bekapcsolva), és minden szinten megkérdez, ha közzétételről, fizetésről, törlésről, rendelésről, vevőnek szánt üzenetről, kód feltöltéséről vagy skill futtatásáról van szó.',
          { warn: true, text: 'Az ügynökök parancsokat is futtathatnak a gépeden, és törlés előtt is csak a legsúlyosabb esetekben állnak meg (adatbázis, kulcs, rendszer, másik gép, a git előélete). A Claude Code-ügynökök akkor is kérdeznek, mielőtt curl, wget, scp vagy rsync paranccsal adatot küldenének ki a gépedről; a sima git push és amit egy saját program küld, nem tartozik ide. BLUE pedig idegen szöveget is olvas a weboldaladról, ezért csak akkor engedd, ha megbízol benne.' }]}
        on={state.machineFree} onChange={(on) => on ? setSure(true) : set(true, false)} />
      <Setting icon={<ClaudeLogo />} name="Másik Claude-fiókodat is használhatja kérdezés nélkül" line="Ha az alapértelmezett Claude-fiókod kerete fogytán van, BLUE az új ügynököt egy másik fiókoddal indítja, amelyikkel ezen a gépen az authmuxban már be vagy jelentkezve."
        points={['A fiók miatt nem kérdez, a beszélgetésben megírja, melyikre váltott és miért.',
          state.machineFree
            ? 'A „Kérdezés nélkül irányíthat” is be van kapcsolva, így az ügynök indítását sem kell jóváhagynod. Tervnél, más cue-profilnál, telefonos üzenet és bolti adat után továbbra is kérdez.'
            : 'Az ügynök indítását így is te hagyod jóvá. Ha azt sem szeretnéd, kapcsold be fent a „Kérdezés nélkül irányíthat” kapcsolót is.',
          'Belépni, fiókot hozzáadni, törölni vagy az alapértelmezettet átállítani nem tud. A mostani Haszno-kulcshoz tartozik.',
          ...(state.credits?.on ? ['Most nincs hatása, mert BLUE Haszno-kredittel dolgozik.'] : [])]}
        on={state.machineAccounts} disabled={!state.account} onChange={(on) => void api.blue.machineAccounts(on).catch(onError)} />
      <Setting icon={<MessageCircleQuestion />} name="Válaszol az ügynökök kérdéseire" line="Ha egy ügynököd kérdez, és egy percig nem felelsz neki, BLUE válaszol helyetted a céljaid szerint."
        points={['Ami a te döntésed (pénz, kulcs, fiók, törlés, éles kiadás, ügyfélnek küldött üzenet, engedélykérés), vagy amiben nem biztos, arra nem felel: arról értesítést kapsz itt, és ha a telefonos elérés be van kapcsolva, a telefonodon is.',
          'Minden válaszát látod a „Gépem” oldalon.', `Csak akkor megy, ha fut az app, és a ${state.credits?.on ? 'Haszno-kreditedből' : 'Claude-keretedből'} fogyaszt.`]}
        on={state.machineAnswers} onChange={(on) => void api.blue.machineAnswers(on).catch(onError)}>
        {state.machineAnswers && <Goals saved={state.goals} onError={onError} />}
      </Setting>
      <Setting icon={<Terminal />} name="Terminált is használhat" line="BLUE látja a sima terminálablakaidat is, a tmuxban és ebben az appban, és parancsot futtathat a gépeden, ha a feladathoz kell."
        points={['Minden parancsot előbb te olvasol el és hagysz jóvá, akkor is, ha a „Kérdezés nélkül irányíthat” be van kapcsolva. Ezen csak az Automata mód enged.',
          'Ha a telefonról is irányíthatja a gépet, ott is jóváhagyhatod.',
          'A parancs külön panelben fut, a te ablakaidba BLUE nem ír. A következő beszélgetéstől él, a kikapcsolás azonnal.']}
        on={state.machineTerminal} onChange={(on) => void api.blue.machineTerminal(on).catch(onError)} />
      <Setting icon={<Zap />} name="Automata mód" line="BLUE nem vár rád ott, ahol az app maga is végignézte a parancsot, és nem talált benne semmit, ami a te döntésed."
        points={['Tesztet futtat, fájlt néz, commitol, a munkaágba behozza a main frissítéseit, és egyszeri igennel felel a többi ügynök ilyen engedélykérésére, akkor is, ha BLUE épp nem dolgozik.',
          'Magától indít, megállít és üzen is, telefonos feladatnál is.',
          !state.machineTerminal && 'Saját parancsot csak akkor futtat, ha fent a „Terminált is használhat” is be van kapcsolva.',
          { lead: 'Továbbra is megkérdez:', text: 'törlés, kód feltöltése és beolvasztása, közzététel, pénz és kredit, rendelés, levél, kulcsok, módosítás a Hasznóban, és minden, amit az app nem ismer vagy nem tudott végignézni. Időzített feladatban, bolti adatok olvasása és más ügynök üzenete után is kérdez.' },
          { warn: true, text: 'Ez biztonsági háló, nem garancia. Ami így megy, azt a „Mire mondtál igent?” oldalon látod.' }]}
        on={state.machineAuto} onChange={(on) => on ? setSureAuto(true) : auto(false)} />
    </Group>}
    {sure && <More title="Kérdezés nélkül irányíthat?" rows={rowsOf({ ...state, machineFree: false }, 'free').filter((r) => r.key === 'machineFree')} busy={false} onNo={() => setSure(false)} onYes={() => { setSure(false); set(true, true) }} />}
    {sureAuto && <More title="Bekapcsolod az Automata módot?" rows={rowOn('machineAuto')} busy={false} onNo={() => setSureAuto(false)} onYes={() => { setSureAuto(false); auto(true) }} />}
    {state.machine && <Group title="Ugyanez a telefonodról">
      <Setting icon={<Smartphone />} name="Telefonról is irányíthatja a gépet" line="Ha a telefonodról írsz BLUE-nak, akkor is látja és vezetheti a gép többi ügynökét."
        points={['Amit a gépen kezdtél el, annak a kéréseire is válaszolhatsz a telefonról.',
          'Minden üzenetet, indítást, megállítást és bezárást te hagysz jóvá, a telefonon is, hacsak az Automata mód nincs bekapcsolva.',
          { lead: 'Mit mutat a telefon?', text: 'A kért műveletet (a BLUE által írt szöveget és mappát), és azt, hány ügynök dolgozik, pihen vagy vár rád, melyik mióta fut és milyen programmal; amelyik épp dolgozik, azt onnan egyenként le is állíthatod. A nevüket és a kérdésüket csak az alábbi kapcsolóval.' },
          'Engedélykérésre csak a gépnél válaszolhatsz.',
          'Miután BLUE ilyen futásban a gépen dolgozott, a válaszait csak a gépnél olvashatod, hacsak alább nem engeded. A mostani Haszno-kulcshoz tartozik.']}
        on={state.machinePhone} disabled={!state.account} onChange={(on) => void api.blue.machinePhone(on).catch(onError)} />
      <Setting icon={<MessageCircle />} name="A telefonon BLUE válaszai is olvashatók" line="Csak az előző kapcsolóval együtt működik. Bekapcsolva a telefonon is látod, min dolgozott BLUE a gépen."
        points={[{ lead: 'Mit látsz a telefonon?', text: 'BLUE üzeneteit, összefoglalóját és az ügynökei nevét, miután a gépen dolgozott, és a böngészőről küldött képeit is, továbbá a gép többi ügynökének nevét, projektjét, a képernyőjük utolsó sorát (min dolgoznak) és a kérdéseiket, amelyekre onnan válaszolni is tudsz, és közvetlenül is írhatsz nekik. A legutóbbi lépéseknél azt is, mi ment be és mi jött ki, rövidítve.' },
          { lead: 'Mi megy át a haszno.com-on?', text: 'Ha a telefonon megnyitod egy ügynök beszélgetését, az átmegy a haszno.com-on: amit írtál neki, amit válaszolt, és a lépései a parancsokkal és a kimenetük elejével. A haszno.com ezt az utolsó megnézés után 10 napig őrzi, hogy a telefonon újra megnyithasd, aztán törli.' },
          { warn: true, text: 'A kulcsnak vagy jelszónak látszó részeket az app előtte kitakarja; amit nem ismer fel annak, az látszik. Így olyan szöveg is kikerülhet a haszno.com-on át a telefonodra, amit BLUE a gépeden olvasott, például egy másik ügynök képernyőjéről.' },
          { lead: 'A telefon ilyenkor ezeket is megkapja:', text: 'a pull requestek tárolóját, címét, állapotát és a módosított sorok számát; a befejezett feladatok nevét és projektjét; annak a Claude-fióknak a nevét, amelyikkel egy ügynök fut (e-mail-címnél csak a @ előtti részt); a projektjeid nevét, GitHub-tárolóját és ágát, és azt, hogy mennyi munka nincs bennük commitolva vagy feltöltve; a gépen lévő receptek, skillek és perjeles parancsok nevét és egysoros leírását, hogy onnan is elindíthasd őket; és a BLUE által ajánlott üzeneteket.' },
          { lead: 'Ha kikapcsolod,', text: 'mindez a gépnél marad, miután BLUE a gépen dolgozott; előtte az ajánlott üzenetek és a bolti ügynökök neve enélkül is átmegy. A haszno.com ilyenkor az addig mentett beszélgetéseket is törli, azokat is, amelyeket BLUE-val folytattál.' },
          'A mostani Haszno-kulcshoz tartozik.']}
        on={state.machinePhoneWords} disabled={!state.account || !state.machinePhone} onChange={(on) => void api.blue.machinePhoneWords(on).catch(onError)} />
      <Setting icon={<ShieldQuestion />} name="Telefonról engedélyt is adhatok" line="Csak az előző két kapcsolóval együtt működik. Ha a gép egyik ügynöke engedélyt kér (például egy parancs futtatására vagy törlésre), a telefonodon elolvasod a teljes kérdést, és ott választasz a válaszai közül."
        points={['Amit a Claude Code auto módja állított meg, azt onnan egyszer futtathatod, vagy megállítva hagyhatod.',
          'Ami nem fér ki egészben, vagy kulcsnak látszó szöveg van benne, arra csak a gépnél válaszolhatsz.',
          { warn: true, text: 'Figyelem: aki a telefonodon be van lépve a Haszno-fiókodba, az is adhat így engedélyt.' },
          'A mostani Haszno-kulcshoz tartozik.']}
        on={state.machinePhonePicks} disabled={!state.account || !state.machinePhoneWords} onChange={(on) => void api.blue.machinePhonePicks(on).catch(onError)} />
    </Group>}
  </>
}

/** Goals from a settings file. The whole text stands above the buttons, never in a box that scrolls by itself: BLUE answers by it. */
function LoadedGoals({ text, now, onError }: { text: string; now: string; onError: OnError }) {
  const [busy, setBusy] = useState(false)
  const answer = (yes: boolean): void => { setBusy(true); void api.blue.goalsAnswer(text, yes).catch(onError).finally(() => setBusy(false)) }
  const words = 'mt-2 rounded-xl bg-card px-4 py-3 text-read leading-6 whitespace-pre-wrap select-text [overflow-wrap:anywhere]'
  return <Group><section aria-labelledby="loaded-goals" className="px-4 py-4">
    <h4 id="loaded-goals" className="text-read font-medium">Betöltött célok várnak rád</h4>
    <p className="mt-1 text-muted-foreground">Ez a szöveg a beállításfájlból jött. Olvasd végig: ha elfogadod, BLUE ezek szerint válaszol az ügynökeid kérdéseire. Addig {now ? 'a mostani céljaid érvényesek' : 'nem használja'}.</p>
    <p dir="auto" className={words}>{text}</p>
    {now && <Fold label="Ennek a helyére kerülne: a mostani céljaid" className="mt-1"><p dir="auto" className={words}>{now}</p></Fold>}
    <div className="mt-3 flex flex-wrap justify-end gap-2"><Btn disabled={busy} onClick={() => answer(false)}>Nem kell</Btn><Btn primary disabled={busy} onClick={() => answer(true)}>Elolvastam, ezek a céljaim</Btn></div>
  </section></Group>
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
  return <label className="mt-4 mb-1 block">
    <span className="block text-sm font-medium">A céljaid</span>
    <span className="mt-0.5 block text-muted-foreground">Írd le pár mondatban, mit szeretnél elérni, és mi a fontosabb, ha választani kell. BLUE ezek szerint válaszol.</span>
    <textarea value={field.text} maxLength={2000} rows={4} onChange={(e) => setField({ ...field, text: e.target.value })} onBlur={save}
      placeholder="Például: A webshop januárban induljon. Előbb a hibák, aztán az új funkciók. Az egyszerűbb megoldást válaszd."
      className="mt-2 w-full resize-y rounded-xl bg-card px-3 py-2 text-sm leading-6 ring-1 ring-input placeholder:text-muted-foreground" />
  </label>
}

/** Also with the phone switched off: the other work needs the key too. */
function Reconnect({ state, onError }: { state: BlueState; onError: OnError }) {
  const [connecting, setConnecting] = useState(false)
  if (!state.keyTrouble) return null
  const connect = (): void => { setConnecting(true); void api.blue.connect().catch(onError).finally(() => setConnecting(false)) }
  return <Group><div className="flex flex-wrap items-center gap-3 px-4 py-4">
    <Tile tone="wait" className="self-start"><KeyRound /></Tile>
    <div className="min-w-60 flex-1"><h4 className="text-read font-medium">Haszno-kapcsolat</h4>
      <p role="status" className="mt-0.5 text-muted-foreground">{KEY_TROUBLE[state.keyTrouble] ? `${KEY_TROUBLE[state.keyTrouble]} ${keptOrNot(state)}` : missing({ ...state, supported: true, tmux: true, claude: true })?.text}</p></div>
    <Btn primary className="ml-auto" disabled={connecting} onClick={connect}>{connecting ? 'Kérés folyamatban…' : 'Összekötés újra'}</Btn>
  </div></Group>
}

/** onMachine: to the switches of what the phone may do on the computer; they stand under „Egész gép”. */
function PhoneSwitch({ state, onMachine, onError }: { state: BlueState; onMachine: () => void; onError: OnError }) {
  const { on, link, note, address } = state.phone
  const plain = address.replace(/^https:\/\//, '')
  return <>
    <Group>
      <Setting icon={<Smartphone />} name="Telefonról is elérhető" line="Az üzeneteid és BLUE válaszai a haszno.com-on át mennek, ezért a gépnek meg az appnak bekapcsolva kell maradnia."
        points={['A korábbi beszélgetéseidet a haszno.com az utolsó üzenetük után 10 napig őrzi, hogy a telefonon újra megnyithasd őket, aztán törli. Ha ezt a kapcsolót kikapcsolod, a haszno.com mindent azonnal töröl, amit a telefonnak őrzött; ehhez internet kell.',
          'A telefonról indított munka csak az „Egész gép” alatti külön kapcsolóval látja a gépedet, és a weboldal vázlatán kívül csak a jóváhagyásoddal módosít.',
          { warn: true, text: 'Ha a gépnél indított munkában BLUE az egész gépet látja, a válaszaiban onnan is lehet adat.' }]}
        on={on} onChange={(v) => void api.blue.phone(v).catch(onError)} />
      {(on || note) && <div className="flex min-h-13 items-center gap-3 px-4 py-2.5">
        <span aria-hidden className="grid w-9 shrink-0 place-items-center"><span className={cx('size-2.5 rounded-full', link === 'connected' ? 'bg-ok' : on ? 'bg-busy' : 'bg-accent')} /></span>
        <p role="status" className="min-w-0 flex-1 text-sm">{note ?? PHONE_LINK[link]}</p>
      </div>}
      <button type="button" onClick={onMachine} className="flex min-h-15 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-secondary/50">
        <Tile><Monitor /></Tile>
        <span className="min-w-0 flex-1"><span className="block text-read font-medium">Mit érhet el a telefonod a gépen</span>
          <span className="mt-0.5 block text-muted-foreground">Az „Egész gép” részben állítod be.</span></span>
        <ChevronRight aria-hidden className="size-4.5 shrink-0 text-muted-foreground" />
      </button>
    </Group>
    {on && <Group title="Megnyitás a telefonodon"><div className="flex flex-wrap items-center gap-5 px-4 py-4">
      <Qr text={phoneUrl(address)} label={`QR-kód: ${plain}`} />
      <div className="min-w-52 flex-1">
        <p className="text-read font-medium">Olvasd be a telefonoddal</p>
        <p className="mt-1 mb-3 text-muted-foreground">Lépj be ugyanazzal a fiókkal. A kódban csak ez a cím van.</p>
        <CopyLine text={plain} />
      </div>
    </div></Group>}
  </>
}
