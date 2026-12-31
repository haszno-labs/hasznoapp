# BLUE csapata Windowson: mi kell hozzá

Ez döntés-előkészítő terv, termékkód nem készült hozzá. A sorszámok a `45074b2` commitra vonatkoznak.
**(F)** = feltevés: nem ellenőriztem (a „kb.” méretek mind ilyenek). Ami nincs megjelölve, azt a kódban vagy a megadott dokumentációban láttam.
Rövidítés: `BL/` = `src/workspace/main/blue/`, `BC/` = `src/blue-code/` (almodul, **külön repó**, ott külön PR kell).

## Döntés röviden

- **Ajánlott: B**, saját „panel-gazda” folyamat a meglévő `node-pty`-vel, amely az app bezárása után is él. Telepíteni csak a Claude Code-ot kell.
- **Először csak BLUE webes csapata** induljon Windowson. Ezek az ügynökök shell és fájlhozzáférés nélkül futnak (`--tools ''`, `BL/logic.ts:525`), ezért ez a legkisebb kockázatú rész.
- **A shell-parancsok, a „gép ügynökei” és a telefon maradjanak kikapcsolva**, amíg a veszély-szabályok nem értik a PowerShellt.
- Első lépés egy félnapos próba egy igazi Windows-gépen (0. lépés). Ha elbukik, a C út jön.

## Mi van már meg?

- Az app Windowsra épül és a CI ott is tesztel (`.github/workflows/ci.yml`, `release.yml`, `electron-builder.yml:41`).
- A saját terminálok Windowson `node-pty` + PowerShell alatt futnak (`src/workspace/main/terminals.ts:31`, `:181`).
- A csapat eszközei helyi HTTP-n mennek (`127.0.0.1`, `BL/index.ts:580`), ez nem függ a platformtól.
- Windowson a programkeresés csak `.exe`-t fogad el a PATH abszolút mappáiból (`src/workspace/main/program.ts:8`). Az npm-mel telepített `claude.cmd`-t ez nem találná meg, ha BLUE ezt használja **(F)**.
- A csapat paneljai egy szűk felület mögött vannak (`Panels`, `BL/tmux.ts:12`: open, add, again, list, type, command, press, read, show, close, end). Ide lehet második megvalósítást tenni.

## Minden hely, ami Unixot feltételez

### Kikapcsoló kapuk

| Hely | Mit csinál |
|---|---|
| `BL/index.ts:534`, `:539` | Windowson nem keres tmuxot és claude-ot, `supported: false` |
| `BL/index.ts:5147`, `:6172`, `:6175`, `:6304` | telefon és a `blue` program bejegyzése kihagyva |
| `BL/machine.ts:480` | BLUE Code nézet panelben: nincs |
| `src/workspace/renderer/blue/model.ts:57` | „Windowson még nem megy” szöveg |
| `src/workspace/renderer/blue/Settings.tsx:48-60` | a kapcsolók `supported` nélkül rejtve vagy tiltva |

### tmux

| Hely | Mire kell |
|---|---|
| `BL/tmux.ts:37-165` | a csapat paneljai: indítás, beillesztés, képernyő olvasása, nagyítás; `:168` csatlakozás |
| `BL/logic.ts:25`, `:465`, `:509` körül | socket neve, `tmux.conf`, `pane_dead` értelmezése (`parsePanes`) |
| `BL/index.ts:100`, `:604`, `:696`, `:763`, `:838-917`, `:3637`, `:4245-4254`, `:4365`, `:4410-4412`, `:4583-4596` | a panelek használata |
| `BL/index.ts:614`, `:1642`, `:1682`, `:1949-1950`, `:5893`, `:6269`, `:6283-6286` | tmuxot említő hibák, kártyaszövegek, „csatlakozás terminálból” |
| `BL/index.ts:221`, `BC/shared/protocol.ts:71-75` | az ügynök-azonosító formája (`tmux:szerver:%4`) |
| `BL/machine.ts:298`, `:318-361`, `:382-415`, `:455-491`, `:532-541`, `:568-713` | a gép többi ügynöke: lista, olvasás, gépelés, nyitás, zárás |
| `BC/shared/panels.ts:244-248`, `:252-373` | ugyanez a közös rétegben; a szervereket a `/tmp/tmux-<uid>` mappából olvassa |
| `BC/panel.ts:14` | egy ügynök panelje a BLUE Code-ban |
| `BL/shells.ts:35`, `:50`, `:73-132` | a te tmux-shelljeid és a BLUE által nyitott parancspanelek |
| `BL/work.ts:405`, `BL/login.ts:38`, `:119` | „nem fut tmux” hiba, bejelentkezés tmuxon kívüli ügynöknek |
| `BL/browser.ts:13`, `:303-306`; `BL/index.ts:1126-1127` | böngésző-tér gazdája panel és socket alapján |

### Unix socket

| Hely | Mire kell |
|---|---|
| `BL/control.ts:70-148` | `control.sock`: a `blue` parancs ajtaja; 100 bájtos útvonalkorlát (`:72`), `chmod 0600` (`:146`) |
| `BL/control.ts:165` | `HASZNO_BLUE_SOCKET` az ügynök indításakor |
| `BC/main.ts:41`, `:57`, `:131` | a BLUE Code ezen a socketen kér |
| `assets/blue-cli.sh:33-38`, `:109` | `curl --unix-socket` |

Windowson a Node ugyanezt „named pipe”-on tudja (`\\.\pipe\...`). A pipe alapjogai más felhasználónak is adhatnak olvasást, a `chmod` itt nem véd: **véletlen kulcs kell a kérésekhez** **(F)**.

### POSIX shell

| Hely | Mire kell |
|---|---|
| `BL/logic.ts:493`, `:525-529` | idézőjelezés és `start.sh` az ügynök indításához |
| `BL/tmux.ts:10`, `:41`, `:89-99` | `bash` a fájlleírók lezárásához, `sh start.sh` |
| `BL/logic.ts:496-518` | körök horgai: `promptHook`, `answerHook` (`cat`, `mv`, `while`, `sleep`) |
| `BL/compact.ts:30-31` | tömörítés horgai (`cat`, `rm -f`) |
| `BL/credit-way.ts:32`, `:35-45`, `:284` | kredites kulcs átadása `export`, `cat`, `rm` sorokkal |
| `src/workspace/main/guard.ts:40-101` | az őr: `/bin/sh` szkript, `/usr/bin/env`, `ls -n`, `ulimit`; a horog csak a `Bash` eszközre szól (`:94`) |
| `src/workspace/main/terminals.ts:32-33` | ügynök indítása login shellben (Windows-ág `:31` van) |
| `BL/machine.ts:100`, `:554-566` | `$SHELL`, `/usr/bin/env -u`, `printf` |
| `BL/shells.ts:50`, `:118`, `:128-132` | `RUNNER`, `/bin/sh -c`, `$SHELL` |
| `BL/control.ts:160-185` | `/usr/bin/env`, `~/.local/bin/blue` telepítése |
| `assets/blue-cli.sh` (166 sor) | maga a `blue` parancs |
| `BL/danger*.ts`, `BL/shell-read.ts`, `BL/auto-rules.ts:66-225`, `BL/auto-allow.ts:171-343` | a parancsok veszélyességét Unix-shell és Unix-útvonalak szerint ítélik |
| `BL/agent-login.ts:30-39` | `ps` és `SIGKILL` (Windows-ág `:30` van) |

**Biztonsági rés, ha csak átírnánk a kaput:** a `Bash` matcher nem fedi le a `PowerShell` eszközt ([Claude Code hooks](https://code.claude.com/docs/en/hooks)). Windowson az őr így nem látná a PowerShell-parancsokat. Ugyanott: Git Bash nélkül a horgok alapból PowerShellben futnak, tehát a fenti `sh` sorok nem működnének.

### /proc (Linux)

| Hely | Mi lesz nélküle |
|---|---|
| `BL/index.ts:304`, `BL/limits.ts:38` | szabad memória; Windowson `os.freemem()` jó lehet **(F)** |
| `BL/index.ts:1148`, `:1897`; `BL/space-owner.ts:99-153` | böngésző-terek rendrakása csak Linuxon |
| `BL/record.ts:113`, `:138` | az ügynök naplójának megtalálása folyamat alapján |
| `BL/programs.ts:70`, `BL/commands.ts:348` | melyik Claude-fiók, milyen parancsok |
| `BL/session.ts:18` | dolgozik-e még az ügynök |
| `src/workspace/main/terminals.ts:310-319` | fut-e program a terminálban, melyik mappában (Windows-ág `:310`) |
| `BL/auto-rules.ts:127`, `BL/auto-allow.ts:171-174` | `/proc` olvasásának tiltása |

macOS-en ezek már most is hiányosan működnek, tehát Windows első változatához nem kellenek **(F)**.

### Fájljogok és tulajdonos

A `mode: 0o700/0o600` és a `chmod` Windowson nem korlátoz **(F, Node dokumentáció szerint)**: a védelmet a `%APPDATA%` mappa jogai adják.

| Hely | Mit véd |
|---|---|
| `BL/control.ts:73-74`, `:146`, `:179` | socket és parancs |
| `src/workspace/main/guard.ts:74-78`, `:109-127` | az őr szkriptje és tulajdonosa |
| `BL/compact.ts:166`, `BL/credit-way.ts:282`, `BL/login.ts:134`, `BL/tidy.ts:134`, `:200` | privát fájlok, köztük kulcs |
| `BL/project-edit.ts:57-62` | jogok megtartása, `linkSync` |
| `BL/voice.ts:112-121`, `BL/space-owner.ts:125` | `getuid` |
| `BL/control.ts:164-167` | `X_OK` ellenőrzés |

További fájljog-sorok (privát mód `0o600`/`0o700` vagy `chmod`, ugyanaz a teendő): `BL/index.ts:466-467`, `:490-491`, `:574`, `:578`, `:741`, `:4166`, `:4590`, `:5465`; `BL/credit-way.ts:218`, `:224`; `BL/memory.ts:33`, `:36`; `BL/other-account.ts:45`; `BL/phone-file.ts:147-148`; `BL/pictures.ts:70-71`; `BL/spent.ts:109`; `BL/tidy.ts:201`; `BL/tree.ts:83`; `BL/voice.ts:200`; `BL/workflow.ts:270`, `:287`, `:291`; `BL/auto-allow.ts:161`; `BL/control.ts:157`; `src/workspace/main/terminals.ts:168`, `:171`; `BC/past.ts:23`, `:31`; `BC/test-run.ts:73`, `:118`; `BC/shared/panels.ts:244`.

További shell- és jelküldő sorok: `BC/main.ts:430`, `BC/shared/panels.ts:253`, `BC/test-run.ts:96`, `:111`, `:162`, `:246`, `BL/record.ts:70`, `BL/auto-allow.ts:371`, `:563-565`, `BL/auto-rules.ts:283`, `BL/tidy.ts:259`; `/proc`: `BC/shared/front.ts:20`, `BL/danger-rules.ts:196`, `:677`.

A listák a `win32`, `tmux`, `.sock`, `/proc`, `chmod`, `sh` keresésből és a körülöttük olvasott kódból állnak. A többi `BL/` fájlt nem olvastam végig, a tesztek pedig nincsenek a listában **(F: maradhat ki apróbb hely)**.

## A lehetőségek

| | A) tmux WSL2-ben | B) saját panel-gazda (`node-pty`) | C) képernyő nélkül (stream-json / Agent SDK / ACP) | D) natív tmux-utánzat (psmux) |
|---|---|---|---|---|
| Mit telepítesz | WSL2, Linux, benne Claude Code, külön belépés **(F)** | Claude Code | Claude Code | psmux + Claude Code |
| A kód újrahasznosítása | nagy, de minden útvonalat át kell fordítani (`C:\` ↔ `/mnt/c`) | a `Panels` felület és a képernyő-értelmezők maradnak | kicsi: a panel-logika nagy része átírandó | nagy, ha tényleg egyezik **(F)** |
| App bezárása után fut | a tmux tartja **(F: a WSL nem áll le alatta)** | igen, ha jól indítjuk **(F)** | csak külön gazdafolyamattal | a szervere tartja **(F)** |
| Saját terminálból rá lehet nézni | igen | nem, csak az appból | nem | igen |
| Fő kockázat | két világ: fiók, repó, lassú fájlok, `127.0.0.1` elérése WSL-ből **(F)** | saját kód a gépelésre és a képernyőre; frissítés futó gazda mellett | TUI-funkciók (perjeles parancs, engedélykérés) másképp mennek | idegen, fiatal projekt, ellátási kockázat; a leírása saját magáról szól ([psmux](https://docs.rs/crate/psmux/3.3.5/source/docs/compatibility.md)) |
| Méret (F) | M–L | L | XL | M, de bizonytalan |

**Miért B:** nem kér Linuxot a bolttulajdonostól, a meglévő függőségre épít, és a `Panels` mögé fér. Az A csak fejlesztőnek kényelmes. A C tisztább lenne hosszú távon (nincs képernyő-olvasás), de ma túl nagy átírás. A D-t nem próbáltam, és idegen programra bízná az ügynökök billentyűit.

A B-ben a `node-pty` csak a nyers kimenetet adja. A `capture-pane` helyett virtuális képernyő kell, például `@xterm/headless` (új függőség **(F: nincs a `package.json`-ban)**). A `node-pty` Windows 10 1809-től fut ([README](https://github.com/microsoft/node-pty)).

## Lépések (mindegyik külön beolvasztható)

Méret: S ≤ 1 nap, M 2–4 nap, L 1–2 hét **(F)**. A 6. lépésig Windowson nem jelenik meg új funkció (az 1. lépés viszont a meglévő őrt szigorítja).

| # | Lépés | Méret | Kockázat | Kész, ha |
|---|---|---|---|---|
| 0 | Próba igazi Windowson: `claude.exe` `node-pty` alatt, beillesztés + Enter, virtuális képernyő, a gazda túléli-e az app bezárását, mit csinál a frissítő | S | — | leírt eredmény, döntés B vagy C |
| 1 | Az őr és a tiltások fedjék le a `PowerShell` eszközt is (`guard.ts:94`); amit nem tud megítélni, arra kérdezzen | M | közepes: szigorít, sosem enged | teszt: PowerShell-törlésre megáll |
| 2 | A panelek megvalósítása kívülről adható (`createPanels` a deps-ben), az indítás `sh` szkript helyett `{ file, args, env }` leírás | S–M | alacsony, de `index.ts` közös fájl | a meglévő tmux-tesztek változatlanul zöldek |
| 3 | `BL/pty-host.ts`: külön folyamat (`ELECTRON_RUN_AS_NODE`, leválasztva), named pipe / socket, kulcsos hozzáférés, virtuális képernyő; még senki nem használja | L | közepes | mindhárom CI-rendszeren: indít, gépel, olvas, az „app” kilépése után újra csatlakozik; kulcs nélkül elutasít |
| 4 | `Panels` a gazdára építve (type, command, press, read, again, close, end) | M | magas: a képernyő-értelmezés ConPTY alatt eltérhet **(F)** | felvett Windows-képernyőkön zöld tesztek |
| 5 | A körök és tömörítés horgai Node-szkriptben, `sh` nélkül (`logic.ts:496-518`, `compact.ts:30-31`) | M | közepes: Linuxon/macOS-en is ez fut majd, vagy csak Windowson ágazzon el | a horog-tesztek Windowson is futnak |
| 6 | Kísérleti kapcsoló: „BLUE csapata Windowson”, alapból **ki**, csak te kapcsolhatod be az appban. Csak webes csapat, előfizetéssel; a panel az appon belül nézhető | M | közepes | egy igazi gépen végigmegy egy feladat |
| 7 | Haszno-kredites indítás Windowson (`credit-way.ts`), a kulcs ne kerüljön parancssorba | M | magas (kulcs) | a kulcs nem látszik folyamatlistában, fájlban nem marad |
| 8 | `control` named pipe-on, `blue.cmd` | M | magas: ajtó az appba | másik Windows-felhasználó nem fér hozzá |
| 9 | „Gép ügynökei”: csak a Haszno saját termináljai és a gazda paneljei (idegen terminálba Windowson nem lehet belelátni **(F)**) | L | közepes; `BC` repóban is kell PR | lista, olvasás, üzenet működik |
| 10 | Parancsfuttatás és telefon | L | magas: PowerShell veszély-szabályok kellenek hozzá | külön biztonsági átnézés |

A 6. lépéshez a 2–5. kell; az 1. lépés a 9–10. előtt kötelező, és hasznos már most, mert a Windows-termináloknak adott őrt is érinti **(F)**.

## Mit bizonyít a CI, és mit nem

A CI ma is futtatja a `pnpm test`-et `windows-latest`-en, de tmux csak Linuxra települ, és több teszt Windowson kimarad.

**A `windows-latest` bizonyíthatja:** a `node-pty` fordul és elindít programot; a named pipe és a kulcs-ellenőrzés; a gazda túléli a szülőfolyamatot; a képernyő-értelmezők felvett kimeneten; a horog-szkriptek futnak; egy hamis „claude” programmal a teljes gépelés–olvasás kör.

**Csak igazi Windows-gép bizonyíthatja:** a valódi Claude Code belépve (előfizetés), és ahogy a képernyője ott kinéz; Windows 11 és Windows Terminal viselkedése (a CI szerverkiadás **(F)**); víruskereső és SmartScreen a leválasztott folyamatra; frissítés telepítése, miközben a gazda fut (a telepítő leállíthatja, vagy a futó `.exe` miatt elakadhat **(F)**); alvás, kijelentkezés, újraindítás; másik felhasználó hozzáférése a pipe-hoz; ékezetes és szóközös felhasználói mappanév.

## Nyitott döntések

1. Elég-e, hogy Windowson a panelek csak az appból nézhetők (saját terminálból nem)? Javaslat: igen.
2. Frissítéskor a futó csapat leállhat-e? Javaslat: igen, az app előtte szól.
3. Kötelező legyen-e a Git for Windows? Javaslat: a csapathoz ne (5. lépés), a 9–10. lépéshez dönts később.
