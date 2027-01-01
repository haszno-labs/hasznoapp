# Haszno asztali alkalmazás

A [haszno.com](https://haszno.com) webalkalmazás saját ablakban, Windowsra, Linuxra és macOS-re.
Rendelések, üzenetek és címkék egy helyen, a böngészőtől függetlenül. Az új verziókat magától telepíti (macOS-en egy kattintással letölti).

## Letöltés

A legfrissebb verzió mindig itt van: **[Kiadások → legújabb](https://github.com/haszno-labs/hasznoapp/releases/latest)**

| Rendszer | Fájl | Telepítés |
|---|---|---|
| **Windows** 10/11 | `Haszno-Setup-<verzió>.exe` | Dupla kattintás. Rendszergazdai jog nem kell, az asztalon parancsikon lesz. |
| **Linux** – Debian, Ubuntu, Mint | `Haszno-<verzió>-amd64.deb` | `sudo apt install ./Haszno-<verzió>-amd64.deb` |
| **Linux** – bármely disztribúció | `Haszno-<verzió>-x86_64.AppImage` | `chmod +x Haszno-*.AppImage && ./Haszno-*.AppImage` |
| **macOS** (Intel és Apple Silicon) | `Haszno-<verzió>.dmg` | Húzd az appot az Alkalmazások mappába. |

> **Windows SmartScreen:** a telepítő még nincs digitálisan aláírva, ezért a Windows figyelmeztethet
> („A Windows megvédte a számítógépet”). Kattints a **További információ**, majd a **Futtatás mindenképp** gombra.
>
> **macOS:** az app nincs az Apple-nél hitelesítve, ezért az első indítást a rendszer letiltja. Ezután: **Rendszerbeállítások** → **Adatvédelem és biztonság** → **Megnyitás mindenképp**.

## Mit tud

- **Saját ablak**, menüsor nélkül, Haszno-ikonnal és betöltőképernyővel.
- **Tálca:** bezáráskor a háttérben fut tovább (kikapcsolható), és indulhat a gép bekapcsolásakor.
- **Kredit a munkaterület alján:** mennyi Haszno-kredited van, és egy körben, hogy a 100%-ból mennyi fogyott el. Rákattintva a havi
  rész megújulása és a Kredit oldal is ott van. A főablakban bejelentkezett fiókot mutatja; ha a tag nem láthatja a kreditet, nincs ott.
- **Értesítések** új rendelésről, új üzenetről, hibás és elakadt rendelésről, visszaküldési kérelemről, fogyó készletről és
  kifizetetlen Haszno-előfizetésről, olvasatlan-számlálóval az ikonon. A **Beállítások → Értesítések** menüben fajtánként kikapcsolhatók.
  A **Megnyitás** gomb a rendelést nyitja meg; ha már kész a címkéje, egy másik gomb kinyomtatja (közvetlen nyomtatás nélkül letölti).
  macOS-en a gombokhoz a rendszer aláírt appot kér, és ennek az appnak még nincs Apple-tanúsítványa: ott lehet, hogy nem látszanak,
  ilyenkor magára az értesítésre kattints. Linuxon az asztali környezettől függ, hogy megjelennek-e.
  Linuxon a számláló a tálcaikonon is látszik (GNOME alatt a tálcához AppIndicator-bővítmény kell; Ubuntun alapból megvan).
- **Csendes órák** (ugyanott, alapból kikapcsolva): éjszaka nem szól, csak számol, és reggel egyetlen értesítésben összegzi, mi jött.
- **Indító-műveletek** (Linux): az ikonra jobb gombbal kattintva **Rendelések**, **Üzenetek**, **Termékek és árazás**.
- **Címkenyomtatás:** a szállítási címke mentés nélkül, egyenesen a kiválasztott nyomtatóra megy, a saját méretében (Windows, Linux, macOS), a több címkét tartalmazó fájl is.
  Beállítások → **Címkék közvetlen nyomtatása** és **Címkenyomtató**. Ha nem sikerül, vagy Windowson a fájl sérült, a címke megnyílik.
- **Bemutató:** új telepítésnél, az első belépés után egyszer, három rövid lépésben beállíthatod az értesítéseket, a csendes órákat, az
  indulást, a címkenyomtatót (ha van nyomtatód) és BLUE-t. Bármelyik lépés kihagyható. Később: **Súgó → Bemutató**.
- **Hiba jelentése** (Súgó): leírod, mi történt, és a Haszno csapata az **Üzenetek** oldalon válaszol. Küldés előtt látod, mi megy vele.
- **Beállítások másik gépre** (Beállítások → **Beállítások mentése fájlba…** és **Beállítások betöltése…**): az app beállításai, BLUE
  megjelenése, a céljaid, a saját receptjeid és az időzített feladataid. Betöltés előtt látod, mi változna, és te hagyod jóvá.
  Ami BLUE-nak több jogot ad, és minden időzített feladat, kikapcsolva érkezik.
- **`haszno://` linkek** az appban nyílnak meg. **Ctrl+Shift+H** bárhonnan előhozza a keresőt.
- **Memóriakímélés:** ha sokáig a tálcán van, felszabadítja a memóriát, megnyitáskor visszatölt.
- **Google Ads az agentben** és heti automatikus áttekintés (lásd lent).
- A **Beállítások** menüből minden kapcsolható.

## Belépés a böngészővel

Ha a böngésződben már be vagy lépve a Hasznóba, az appba nem kell újra beírnod a jelszót:

- **Böngésző → app:** az app belépési oldalán kattints a **Belépés a böngészővel** gombra. Megnyílik a böngésződ,
  ott egy kattintással jóváhagyod, és az app magától belép ugyanabba a fiókba (és ugyanabba a boltba).
- **App → böngésző:** **Fájl → Megnyitás a böngészőben** (Ctrl+Shift+B, vagy a keresőben). Az aktuális oldal a
  böngésződben nyílik meg; ha ott még nem vagy belépve, egy megerősítő oldal után ugyanazzal a fiókkal lépsz be.

Az app nem olvassa a böngésző sütijeit. A belépett oldal a haszno.com-tól kér egy egyszer használható, két percig
érvényes kódot, és azt váltja be a másik oldal. A böngészőből az appba menő kód PKCE-vel az appot elindító kéréshez
kötött: más program, ami elkapja a `haszno://login` linket, nem tud vele belépni. A kijelentkezés nem szinkronizálódik:
mindkét helyen külön kell kilépni.

## BLUE és a csapata

**BLUE** a Haszno ügynöke. A jobb oldali panelen egyedül segít, a **Nézet → BLUE csapata** oldalon pedig ő a koordinátor:
kérdezel vagy feladatot adsz. A boltodról valós adatokból válaszol, a jóváhagyásoddal intézkedik is, a weboldalas munkát pedig
szétosztja, és oldalanként külön ügynököt indít egy-egy tmux-panelben.

- **A munkaterület** a Haszno menüje mellett nyílik meg. Külön ablakba teheted egy másik monitorra, majd visszahozhatod. Közben a terminálok tovább futnak, a piszkozatok és a görgetési helyek megmaradnak.
- **Világos megjelenés:** a munkaterület és BLUE alapból fehér; a sötét téma a Beállítások → Megjelenés alatt választható.
- BLUE a gépeden lévő Claude Code-ot használja, és annak az alapértelmezett modelljével dolgozik. Az magától frissül, így az új modellek is maguktól jönnek.
  Ha nincs külön Claude Code a gépen, vagy régebbi, az adapterrel érkező változat fut.
- Az első megnyitáskor BLUE magától csatlakozik a belépett fiókhoz. A bolt tulajdonosánál módosítási joggal, másnál csak olvasásival.
  A panelen az olvasó eszközök kérdés nélkül futnak, minden módosítás és minden olyan lekérdezés előtt, amely kreditbe kerülhet, külön jóváhagyást kér. Korábbi, csak olvasási kulcsnál a **Módosítási jog megadása** gomb adja meg a jogot.
  Ha a Haszno visszavonja a gép kulcsát (jelszócsere, vagy leválasztottad a gépet), az app elfelejti, és szól. Ha ugyanazzal a fiókkal és bolttal kötöd össze újra, BLUE jegyzetei, szabályai, időzített feladatai és futásai megmaradnak; a telefonos irányítást viszont újra be kell kapcsolnod. Magától nem csatlakozik újra: ahhoz a gépnél a panel **Csatlakoztasd a Haszno-fiókod** vagy BLUE oldalán az **Összekötés újra** gombra kell kattintani.
- Kell hozzá Linux vagy macOS, `tmux`, Claude Code (a saját előfizetéseddel vagy Haszno-kredittel) és írási jogú Haszno-kulcs. Egyszerre legfeljebb 8 munkás fut, és új csak akkor indul, ha van hozzá elég szabad memória.
- **A jobb oldali panelről a gép ügynökeit is irányítja** (Linux és macOS): látja a tmuxban futó Claude Code- és Codex-paneleket, újat nyit, üzen nekik, válaszol a kérdésükre, megállítja őket. A megnézésre beszélgetésenként egyszer kér engedélyt, minden beavatkozásra külön, a teljes szöveggel. Parancssora magának BLUE-nak itt sincs.
- **A jobb oldali panel megőrzi a beszélgetéseket:** a korábbiak listából folytathatók vagy törölhetők. Az app csak a listát tárolja (cím, idő, csatolt repók), Haszno-fiókonként külön;
  a szövegüket a saját Claude Code-od őrzi ezen a gépen. Képet és szöveges fájlt is csatolhatsz (üzenetenként legfeljebb 5-öt), és GitHub-repót is, amelyen BLUE dolgozzon.
- **BLUE az egész Hasznót eléri:** termékek, árak, rendelések, ügyfelek, visszaküldések, üzenetek, időpontfoglalás, hirdetések, állások, blog, statisztika, piaci adatok.
  Olvasni kérdés nélkül olvas (kivéve a piaci adatokat, amelyek kreditbe kerülhetnek: azokra kérdez), és **vázlatot is kérdés nélkül ment** (a weboldalét és a blogét); minden mentést látsz a futás üzenetei között.
  A vázlatnál is kérdez, ha a mentés elvenne vagy lecserélne valamit (szakaszt, listát, a bolt összes szövegét), vagy üresen küldene egy mezőt. Visszavonni kérdés nélkül csak olyan mentést tud, amelyet abban a futásban ő vagy egy munkása készített.
  Blogcikknél csak az új vázlat megy kérdés nélkül, és az, amelyet abban a futásban ő hozott létre, és azóta más nem szerkesztette. Minden más meglévő cikk mentése előtt kérdez, a vázlatoknál is.
  **Minden más módosítás előtt jóváhagyást kér**, a törlés és a közzététel előtt is: látod, mit és miért tenne, és pontosan az fut le, egyszer. A kérés egy óra múlva, a futás végén és kulcscserénél érvényét veszti.
  Amire nincs külön eszköz, azt a Haszno API-n át is módosíthatja, de csak hívásonkénti jóváhagyással: a módszert, a címet és a teljes tartalmat látod, és ez mindig magas kockázatú kérés.
  Webshopot csak a futás saját webshopjában módosíthat így, és a kérésen látod, melyik az. Amit az app nem tud ehhez kötni, azt elutasítja.
  Indításkor, itt vagy a telefonon, bekötött boltot is választhatsz (például WooCommerce vagy UNAS). Akkor BLUE és az ügynökei azon dolgoznak, vázlatot kérdezés nélkül sehová nem mentenek, és ha egy Hasznóban épített webshopodhoz nyúlna, minden mentésre rákérdez. A futás alatt a bolt nem cserélhető; a választás új beszélgetést kezd.
  Kulcsokhoz, fiókokhoz és a csapathoz jóváhagyással sem fér hozzá, az API-n át a fizetéshez, a vásárláshoz, az előfizetéshez, a számlázó bekötéséhez és az admin címekhez sem.
  Ugyanígy zárva vannak az integrációk, a webhookok, az új titkos kulcs készítése és a modulok vagy csomagok bekapcsolása. Az API válaszaiban a kulcsnak látszó mezők értékét az app kitakarja, mielőtt BLUE megkapná. A munkások csak a saját oldalukat érik el.
- **Több feladat egyszerre:** munka közben is írhatsz újabb, független feladatot; BLUE a futó munka mellett, külön ügynökkel kezdi el. Két ügynök sosem dolgozik ugyanazon az oldalon vagy fájlon,
  és a futás csak akkor zárul le, ha minden ügynök végzett. A végén BLUE legfeljebb három következő üzenetet is felajánlhat: egy kattintás a mezőbe teszi, elküldeni neked kell.
- **Terméket is bemutat, képpel és videóval:** a Hasznóban lévő valódi adatokból és fotóból indul ki, ebből rajzol vagy animál a chatbe (ez ingyenes, és azonnal megvan), a termék vagy a csomagolás kinézetére pedig több irányt is mutat, „Látványterv” felirattal.
  Ha valódi mozgás vagy videóhirdetés kell, a termékfotóból **AI-videót** kér a Hasznótól (Higgsfield). Ez kreditbe vagy a Haszno videókeretébe kerül, ezért előtte mindig jóváhagyást kér. A videó percekig készül: az app figyeli, és magától beteszi a chatbe, az app újraindítása után is, amíg a futás tart.
  A chatbe legfeljebb 2,5 MB-os videó fér: a nagyobbat az app a gépeden kicsinyíti le, és annak ott nincs hangja. Az eredeti a Haszno **Marketingvideók** oldalán van. Egy korábbi kész videót is megmutat, ha kéred.
- **Hosszú munkában sem veszti el a fonalat:** ha a beszélgetés betelik, a Claude Code összefoglalja, az app pedig mellé teszi a saját feljegyzését: a célodat és az üzeneteidet, ki min dolgozik, mi vár a válaszodra, és mit láttál már. Ez csak emlékeztető, engedélyt nem ad semmire.
  70% felett a BLUE oldalán látod, mennyire telt meg. Ha BLUE ilyenkor már 2 perce pihen, és semmi nem vár rád, az app magától kéri az összefoglalást; amit közben írsz, arra utána válaszol.
- **Látod, mennyit használt egy feladat:** a kész válasz alatt, a legutóbbi beszélgetésnél és az időzített feladatoknál egy halk sor mutatja, hány tokent olvasott és írt BLUE és a csapata együtt, mennyi jött ebből a gyorsítótárból, mennyi ideig dolgozott a Claude, és hány Haszno-kreditet vontak le a Haszno válaszai szerint.
  BLUE beállításaiban az elmúlt 7 és 30 nap összege is ott van. Ez nem számla, és összeget sem mutat: a Claude a saját előfizetésed keretéből vagy Haszno-kreditből dolgozik, és az utóbbi ára itt nem látszik, csak a Kredit oldalon. Amit a Claude Code vagy a Haszno nem közölt, ott „nem ismert” áll, nem nulla.
  Nincs benne, amit a gép többi ügynöke használ (azok sem, amelyeket BLUE indított), és a beszélgetés összefoglalása sem. Az AI-videó kreditje csak akkor, ha a Haszno a válaszában kiírja. Az app ehhez a Claude Code naplójából csak a számokat olvassa ki. A gépeden maradnak (`blue/spent-<fiók>.json` az app adatmappájában, legfeljebb 31 napig), a telefonra és a haszno.com-ra nem mennek.
- **Kinek a Claude-jával dolgozik** (BLUE beállításai, alapból **A saját Claude-fiókom**, csak az appban állítható): a **Haszno-kredit** választásával BLUE, a csapata és az általa indított Claude-ügynökök a boltod kreditjéből dolgoznak, saját Claude-előfizetés nélkül. Átváltáskor az app előbb megkérdez:
  minden válasz kreditbe kerül, és amit olvasnak (levelek, kód), a Haszno fiókján keresztül jut el az Anthropichoz. A már futó beszélgetés úgy megy végig, ahogy elindult, az új munkásai is: egy beszélgetést egy helyről fizetsz. Ha közben állítod át, egy korábbi indítási kérésre vagy tervre adott igen már nem indít semmit, újra megkérdez.
  Ha új Haszno-kulccsal vagy másik fiókkal kötöd össze az appot, neked kell újra választanod, addig BLUE nem indul el (a reggeli átnézés sem). Ha elfogy a kredit, BLUE megáll és szól: a saját fiókodra magától soha nem vált, te válthatsz vissza.
  A Codex, a te ablakaid és az oldalsó panel nem ebből mennek. Ha egy ügynök másik Claude-fiókkal vagy cue-profillal indul (akkor is, ha a mappájának van cue-profilja), az a saját előfizetésedből megy, és előtte külön megkérdez.
  Ha a Claude Code beállításaiban saját szolgáltató (például Bedrock vagy Vertex), cím, token vagy `apiKeyHelper` van, kreditből nem indul ügynök, és az app megmondja, melyik fájl miatt. A kulcs, amellyel a Claude Code a kreditet eléri, csak a gép memóriájában él; a panelek indításához egy pillanatra egy csak általad olvasható fájlba kerül, amely rögtön törlődik.
- **Claude modell és gondolkodás** BLUE beállításaiban, és a telefonos oldalon a **+** gomb alatt: BLUE és a webes csapata alapból **Opus 5.6** modellel, **közepes** erősséggel indul, ezt ajánljuk. Választhatsz Sonnet 5.6-ot, Haiku 5.5-öt, vagy rábízhatod a Claude Code-ra;
  az erősség alacsony, közepes, magas, nagyon magas vagy maximális lehet (a magasabb alaposabb, de lassabb, és hamarabb fogy tőle a kereted). A következő új beszélgetéstől él. A gép többi ügynökét nem érinti, kivéve Haszno-kreditnél: ott a BLUE által indított Claude-ügynökök is ezzel a modellel dolgoznak. Opus 5.6-hoz friss Claude Code kell: egy régebbi az általa ismert legújabb Opust indítja.
- **A „kész” bizonyítéka:** projektenként megadhatsz egy tesztparancsot: kérd meg BLUE-t, hogy javasolja, és hagyd jóvá a kártyán. Ezután egy tervlépés csak akkor számít ellenőrzöttnek, ha a teszt is átment. Piros teszt után a ráépülő lépések nem indulnak el; ha a teszt nem futott le, az app megkérdez. A parancsot a Beállítások → Mit tehet BLUE alatt törölheted.
- **A terv túléli az újraindítást:** ha az app közben újraindul, látod, melyik lépés hol tart, és a hátralévők egyetlen új igeneddel mennek tovább. Magától semmi nem indul el; amelyik lépésről nem tudni, elkészült-e, azt az app kiírja, és nem ismétli meg. A 24 óránál régebbi jóváhagyású terv nem folytatható.
- **Keretet adhatsz egy feladatnak:** indításkor megadhatod, legfeljebb mennyi tokent, Haszno-kreditnél legfeljebb mennyi kreditet használjon, és becslést látsz a korábbi hasonló futásaidból. 80%-nál BLUE szól, 100%-nál nem indít újat, és megkérdez. Ami már fut, az befejeződik és elszámolódik, ezért kicsit túl is mehet rajta. A Claude munkájáért levont kreditet és a gép többi ügynökének fogyasztását az app nem méri; a Kredit oldalon beállított korlátaid továbbra is érvényesek.
- **Két ügynök, egy feladat:** a Munkamenetek oldalon ugyanazt a feladatot két ügynökre is rábízhatod (Claude és Codex, Codex nélkül két Claude). Mindkettő saját munkafában, ugyanabból a commitból indul, és nem tud a másikról. Ez nagyjából kétszer annyit használ, ezért indítás előtt az app rákérdez. BLUE ajánlhat, de te választasz; semmi nem kerül be magától a projektbe, és a másik munka megmarad, amíg nem törlöd.
- **Hosszú memória:** minden lezárt beszélgetés lényege (mit kértél, mi lett belőle, melyik pull request) egy évig, legfeljebb 400 beszélgetésig megmarad ezen a gépen. Új feladatnál BLUE magától megkapja, melyik korábbi beszélgetés tartozhat hozzá, és rá is kereshet, ha azt írod: „mint múltkor”. E-mail-cím, telefonszám, kártyaszám és felismert kulcs nem kerül bele. A Tudástárban kereshetsz benne, és bármelyiket elfelejtetheted vele. Az időzített feladatok és a napi körülnézés nem kerül bele. Ha telefonról vagy a haszno.com csevegőjéből indítasz beszélgetést, BLUE a jegyzeteid közül csak azokat kapja meg, amelyek arról szólnak, hogyan szereted a dolgokat; a döntésekről és a projektekről szóló jegyzeteket nem.
- **Kevesebb felesleges olvasás:** ha egy lekérdezés nagyon hosszú választ ad (például teljes terméklistát), az app félreteszi: BLUE csak az elejét kapja meg, és abból a részből kér, ami kell neki. Így tovább fér el minden egy beszélgetésben.
- **Jegyzetek a projektről:** BLUE repónként rövid jegyzeteket javasolhat (hogyan kell tesztelni, mik a buktatók, mi vált be). Csak az számít, amit a Tudástárban jóváhagysz; az abban a repóban ezen a gépen induló új ügynökök legfeljebb 6 jegyzetet kapnak, idézett adatként. A felhőben induló ügynökök nem kapják meg. A jegyzet nem ad engedélyt, és nem futtat semmit.
- **Három kész szint** BLUE beállításaiban, a kapcsolók fölött: **Csak néz** (megnéz, válaszol, javasol, de vázlatot sem ment, csapatot nem indít és módosítást sem kér), **Kérdez** (ami új felhasználónál be van állítva) és **Önálló** (az **Egész gép** és a **Kérdezés nélkül irányíthat** is be van kapcsolva).
  A szint nem külön beállítás, hanem a meglévő kapcsolók egy ismert állása. Mielőtt átállítod, mindegyik kapcsolóról kiírja, mi lesz vele. Ha a kapcsolóid egyik szinttel sem egyeznek, „Egyéni” látszik. Frissítéskor senkinek a kapcsolói nem változnak.
  Az **Önálló** csak annyit jelent, hogy nem kérdez rá arra, ami visszavonható, és vázlat marad. **Minden szinten külön megkérdez, mielőtt közzétenne, fizetne vagy kreditet költene, vevőnek vagy beszállítónak írna, törölne, rendeléshez nyúlna, vagy kódot töltene fel és olvasztana be.** Egyetlen kivétel a **Javítás BLUE-val** gomb (lásd lejjebb). Ezt az app ellenőrzi BLUE saját műveleteinél; a gépeden elindított ügynökökre az áll, amit az **Egész gép** résznél olvasol.
  Magasabb szinthez az appban, a gépnél kell másodszor is igent mondanod. A szintet a telefonról, a `blue` parancsból és BLUE-n keresztül nem lehet átállítani. Egy kivétel van, és az is csak egyes kapcsolókra: ha az **Egész gép** és a **Telefonról is elérhető** be van kapcsolva, a terminálban kiadott `blue terminal on` és `blue phone on` kérésre a telefonodon mondott igennel bekapcsolhatod a **Terminált is használhat**, illetve a **Telefonról is irányíthatja a gépet** és **A telefonon BLUE válaszai is olvashatók** kapcsolót. Parancs futtatása előtt BLUE ekkor is mindegyiknél külön megkérdez. Ugyanígy működik a `blue auto on` az **Automata mód** kapcsolójához, amelyet a telefonos oldalon is átállíthatsz. Lejjebb venni azonnal lehet: ilyenkor lekerülnek a már nem megengedett kérések, a **Csak néz** szinten leáll BLUE csapata, és ha az **Egész gép** kikapcsol, BLUE megállítja azokat az ügynököket is, amelyeket ő indított, és épp dolgoznak (a paneljük nyitva marad).
  A telefonos elérést, a reggeli átnézést, az időzített feladataidat és a „többé ne kérdezd” engedélyeidet a szint nem kapcsolja át. A **Csak néz** szinten az időzített feladat sem ment vázlatot.
- **Mire mondtál igent?** BLUE menüjében külön oldal mutat minden kártyát, amit eléd tett: mikor, mit kért (a kártya szövegével), mit válaszoltál, a gépnél vagy a telefonról, és mi lett belőle (megtörtént, nem sikerült, visszavontad). Egy-egy halk sorban azt is, ami egy kapcsolód vagy engedélyed miatt kérdés nélkül ment. Szűrhetsz a válaszra, és megnyithatod a beszélgetést, ha még megvan.
  A sor még a művelet előtt a lemezre kerül, így egy összeomlásnak is nyoma marad: ilyenkor „nem tudni, megtörtént-e”. Ha a naplót nem lehet írni (például betelt a lemez), az app szól. Amire te mondasz igent, az ekkor is elindul; ami kérdés nélkül menne, arra viszont BLUE rákérdez, időzített feladatban pedig, ahol nincs kit kérdezni, nem menti el a vázlatot.
  A napló csak a gépeden van, Haszno-fiókonként külön (`blue/approvals-<fiók>.json` az app adatmappájában): az utolsó 90 nap, legfeljebb 500 bejegyzés (ebből 300 kérdés nélküli) és 2 MB. A kulcsnak vagy jelszónak látszó részeket az app kitakarja, a haszno.com-ra és a telefonra nem küldi, és a **Napló törlése** gomb kiüríti.
  BLUE-nak és a munkásainak nincs olyan eszköze, amellyel elérné. A gépeden futó ügynökök viszont (azok is, amelyeket BLUE indított) a te jogaiddal olvasnak és írnak fájlt, tőlük ez a fájl nincs elzárva. A jegyzetek és az időzített feladatok jóváhagyása a Tudástárban látszik, nem itt.
- **A weboldal változásai vázlatba kerülnek.** Közzétenni BLUE csak a jóváhagyásoddal tud, a munkások egyáltalán nem.
- Ha BLUE bolti adatot (rendelést, üzenetet, ügyfelet) olvasott, onnantól abban a futásban a vázlatba nem kerülhet új külső cím.
- A csapat látja is, amit csinál: bármikor képet kérhetnek a mentett vázlatról telefonos és asztali méretben. Ehhez az appban be kell jelentkezned.
  Ha van ego-browser a gépen, valódi böngészőben is ellenőrzik: oldalra csúszás, levágott szöveg, hibás kép, halott link, túl kicsi gomb.
- Egy munkás csak a saját oldalát írhatja. Ezt az app ellenőrzi, nem az ügynök jóindulata.
- A Haszno-kulcs az appban marad: az ügynökök egy helyi (127.0.0.1) kapun át, saját, a futással megszűnő kulccsal dolgoznak.
  Parancssoruk, fájlhozzáférésük és böngészőjük nincs.
- A panelek saját tmux-szerveren futnak, a te munkameneteidhez nem nyúlnak: `tmux -L haszno-blue attach`.
  Az app bezárása után is megmaradnak, a következő indításkor BLUE folytatja. Végleg a **Csapat leállítása** gomb zárja be őket.

### Egész gép (alapból kikapcsolva)

A kapcsoló a **BLUE csapata** oldalon van. Bekapcsolva:

- BLUE látja azokat a tmux-paneleket, amelyekben Claude Code vagy Codex fut, és a futó `fcc-worker` munkásokat, ha van ilyen a gépen.
  Üzenhet is nekik, de alapból minden üzenetét te hagyod jóvá; a **Kérdezés nélkül irányíthat** kapcsolóval ezt átadhatod neki. Csak annak az
  ügynöknek ír, amelyik épp a panel előterében fut, és csak üres beviteli sorba ír: engedélykérésre, sima terminálba és a te félbehagyott szövegedbe nem. Minden üzenete a naplóban látszik.
  Az elküldést ellenőrzi: akkor számít elküldöttnek, ha a szöveg eltűnt a Claude Code beviteli sorából. Ha ez nem látszik, azt mondja, hogy nem biztos benne, és nem küldi újra magától. Az egyik panel nem várat egy másikat.
  Ha a sor foglalt (épp írsz, görgetsz, vagy kérdés van nyitva), és az ügynököt olyan cue indította, amelyik ismeri a `cue msg` parancsot, az üzenet a **cue postaládáján** át megy, gépelés nélkül: a pihenő
  ügynök azonnal megkapja, a dolgozó a következő lépésénél, a félbehagyott szöveged pedig megmarad. A Claude Code az ilyen üzenetről jelzi az ügynöknek, hogy nem a felhasználójától jött, ezért a te saját üzeneteid mindig a beviteli sorba mennek.
  Enélkül BLUE eleinte másodpercenként, később tíz másodpercenként próbálja újra, legfeljebb tíz percig.
- **Amire a „Kérdezés nélkül irányíthat” mellett is külön kérdez** (a parancsokból és az engedélykérésekből az **Automata mód** átenged valamennyit, lásd lejjebb): pull request beolvasztása (kivéve a **Javítás BLUE-val** egyszerű linkjavítását, lásd lejjebb), parancs futtatása, egy másik ügynök engedélykérése, terv és ügynökraj, egy munkamenet törlése, és az olyan indítás, amelynél az ügynök nem a saját munkafájában dolgozna, mert ott a változtatást nem biztos, hogy vissza tudod vonni.
  Akkor is kérdez, ha a feladat vagy az üzenet szövege kód feltöltéséről vagy beolvasztásáról, közzétételről, élesítésről, fizetésről, kreditről, törlésről, rendelésről, vagy vevőnek, beszállítónak szánt üzenetről szól, és ha skillt vagy perjeles parancsot indítana vele, mert arról az app nem tudja, mit csinál. Ezt sem egy terv, sem a „többé ne kérdezd” engedély nem írja felül. A bővebb szónál inkább eggyel többször kérdez.
  A szavak keresése biztonsági háló, nem zár: az elindított ügynök a te gépeden, a te jogaiddal dolgozik. Amit nem te olvastál el előre, ahhoz az app odaírja neki, hogy ezek előtt álljon meg, és szóljon neked, de ezt neki kell betartania.
- **Javítás BLUE-val** (a haszno.com „Mit tegyél ma?” listájáról): a koppintásod két dologra ad engedélyt, és csak arra az egy teendőre: BLUE egy ügynököt indít a weboldal projektjében, külön munkafában, és ha a pull requestje egyszerű linkjavítás, az app be is olvasztja. Csak a **Telefonról is irányíthatja a gépet** kapcsolóval működik.
  Hogy melyik projektből készül a weboldal, azt először egy kártyán te hagyod jóvá; az app megjegyzi (`blue/sites-<fiók>.json`, csak a gépeden), és a **Beállításokban** visszavonhatod. Ha a mappának közben más lett a tárolója, újra kérdez.
  Az ügynök a teendőt a Haszno szövegével kapja; BLUE csak megjegyzést tehet alá. Az indításra adott engedély az első új üzenetig, a futás végéig vagy 15 percig él. Ugyanarra a teendőre egyszerre csak egy javítás futhat, és új nem indul, amíg az előző pull requestje nyitva van (ezt az app újraindítás után is tudja), és ha egy napon belül újra kéred, akkor az indításról és a beolvasztásról is kártya kérdez.
  Magától csak akkor olvaszt be, ha mind igaz: ugyanabból a tárolóból és az ügynök saját ágáról jön, és az alapértelmezett ágra megy; minden ellenőrzés sikerrel lefutott (a kihagyott vagy megszakított nem számít annak), egy sem hiányzik azok közül, amelyek ott le szoktak futni, és legalább az egyik build vagy teszt; ezt két, legalább négy perc különbséggel végzett megnézés is így látta, és a commit legalább tíz perce ott van; nem hiányzik kért átnézés; és pontosan az a commit megy be, amelyet az app megnézett.
  **Így csak egyszerű linkjavítás mehet be,** legfeljebb 40 fájl és 200 sor: meglévő oldalon, menüben vagy szövegben a teendőben felsorolt hibás link címe változik a saját oldalad olyan útvonalára, amelyre a tárolód már az ügynök előtt is linkelt (vagy a teendőben szerepel), vagy egy ilyen link teljes sora kikerül. Azt, hogy az új cím meg is nyílik-e, az app nem nézi meg. Minden másnál kérdez: más szövegnél, számnál vagy kódnál, új, törölt vagy átnevezett fájlnál, másik weboldalra, kosárhoz, fiókhoz, rendeléshez, törléshez vagy átirányításhoz vezető linknél, ÁSZF, adatkezelés, elállás, impresszum vagy fizetés linkjénél, jogi, ár-, fizetési és beállítási fájlnál, és ha a teendő nem nevez meg hibás linket. A kártyán ott a fájl neve és az ok.
  Ha bármelyik hiányzik, a szokásos kártya jön az okkal. Hibás ellenőrzést legfeljebb kétszer ad vissza az ügynöknek, a zöldre legfeljebb 6 órát vár. Ha az ügynök egy órája áll, szól, és indíthatsz helyette új javítást. Az engedély megszűnik, ha leállítod, ha kikapcsolod a kapcsolót, ha leválasztod a telefont vagy a gépet, ha másik fiókra váltasz, ha az app újraindul, és 24 óra után mindenképp. Minden lépés ott van a **Mire mondtál igent?** oldalon.
  A haszno.com egy napig megkapja, hogyan ért véget egy javítás (beolvasztva, rád vár vagy nem sikerült), és a pull request számát, hogy a teendő kártyája is mutathassa; a tároló nevét csak **A telefonon BLUE válaszai is olvashatók** kapcsolóval.
  Ha az új ügynök előbb kérdez valamit (például hogy megbízol-e a mappában), az app legfeljebb egy órát vár a válaszodra, és utána adja oda neki a feladatot.
  A beolvasztás nem kiadás: ha a tárolód a beolvasztás után magától élesít, az ezzel is elindul. Az ügynök a te jogaiddal dolgozik: hogy nem pushol máshová és nem olvaszt be maga, azt az app előírja neki, de nem tudja kikényszeríteni.
- **Terminált is használhat** (külön kapcsoló az **Egész gép** alatt, alapból ki): BLUE látja a sima terminálablakaidat a tmuxban és az appban, és ha a feladathoz kell, parancsot futtat a gépeden.
  Minden egyes parancsot előbb te olvasol el és hagysz jóvá, a **Kérdezés nélkül irányíthat** mellett is (ezen csak az **Automata mód** enged); ha BLUE telefonról is irányíthatja a gépet, a telefonon is megteheted. Pontosan a kiírt parancs fut le, egyszer, a te jogaiddal,
  külön „BLUE parancs” tmux-ablakban; a te ablakaidba BLUE nem ír. Ha a parancs jelszót vagy választ kér, azt te írod be abban az ablakban. BLUE megkapja, hogyan ért véget, és az utolsó sorait (a kulcsnak látszó részek nélkül).
  **Ha a parancs törölne vagy felülírna valamit, a kártya kiírja, mit** (például `git reset --hard`, `git push --force`, `rm`, meglévő fájl felülírása, adatbázis törlése, lemez formázása), és azt is, ha kulcsokat tartalmazó fájlhoz nyúl; a telefonon is. A gép fájljait ehhez csak olvassa, semmit nem futtat és nem küld el, és egy projekt nem tudja kikapcsolni.
  Ez csak figyelmeztetés: nem enged és nem tilt semmit, és csak a gyakori eseteket ismeri. Ha nincs a kártyán, attól a parancs még lehet veszélyes. Ha az app nem tudta végignézni vagy értelmezni a parancsot (erre másfél másodperce van), azt is kiírja.
  Ha a parancs egy szkriptet indít, és az a fájl a kérés óta megváltozott, az igenedre sem fut le: BLUE-nak újra meg kell kérdeznie. Ez a Python-, Node-, Ruby-, Perl- és PHP-fájlokra és a `Makefile`-ra is áll; amit azok további fájlokból töltenek be, arra nem.
  Belenézni viszont csak a shell szkriptekbe tud (`.sh`, vagy ami `#!/bin/bash`-sel kezdődik): ha egy Python- vagy Node-program, a `make` vagy egy `pnpm`-parancs töröl valamit, arra a kártya nem figyelmeztet, és azt sem írja ki, hogy ezt nem ellenőrizte.
  **A veszélyes parancs kérése magától megjelenik** a chatben, és ha a **Telefonról is irányíthatja a gépet** be van kapcsolva, a telefonon is, értesítéssel. Ha ez ki van kapcsolva, a telefon csak annyit ír ki, hogy egy kérés a gépeden vár, és hogy miért nem lehet onnan megválaszolni.
  Egyszerre legfeljebb 4 parancsa futhat. A már elindult parancs BLUE leállítása után is fut tovább, az ablakában tudod leállítani. Időzített futásban, és ha egy másik ügynök adta a feladatot, nem kérhet parancsot.
  **A chatből is bekapcsolható:** ha a telefonon vagy a haszno.com-on olyat kérsz, amihez parancs kell, és a kapcsoló ki van kapcsolva, BLUE egy kártyán kéri a bekapcsolását, rajta a parancs, amelyhez kell. Az igen csak a kapcsolóra szól (bekapcsolva marad, amíg ki nem kapcsolod), a parancsot utána külön hagyod jóvá.
  Ehhez a **Telefonról is irányíthatja a gépet** kapcsolónak már bekapcsolva kell lennie, azt pedig csak a gépnél lehet. A kártya 10 perc múlva, BLUE leállításakor vagy a telefonos irányítás kikapcsolásakor érvényét veszti; nem után 10 percig nem kérheti újra.
  Szkriptet és letöltést is így futtat, a szkriptet egészben látod. Az az utasítása, hogy a letöltések mappádba töltsön, ne írjon felül semmit, és ami letöltődött, azt csak külön paranccsal indítsa el; ezt az app nem ellenőrzi, a jóváhagyás előtt te látod.
  Weboldalon (ego-browserben) BLUE nem maga kattint: a feladatot a gép egyik Claude Code ügynökének adja, követi, és képet küld az eredményről.
  Terminálból: `blue terminal` kiírja, be van-e kapcsolva, `blue terminal off` kikapcsolja; a `blue terminal on` csak kér, bekapcsolni a telefonodon tudod, a jóváhagyó kártyán. Ehhez az **Egész gép** és a **Telefonról is elérhető** kapcsoló kell.
- **Automata mód** (külön kapcsoló az **Egész gép** alatt, alapból ki): BLUE nem vár rád ott, ahol az app végignézte a parancsot, és nem talált benne semmit, ami a te döntésed. Telefonról adott feladatnál is, ha a **Telefonról is irányíthatja a gépet** be van kapcsolva. Saját parancsot csak akkor futtat, ha a **Terminált is használhat** is be van kapcsolva.
  **Kérdés nélkül megy:** a parancs, amelyben minden rész ismert és ártalmatlan (tesztek, ellenőrzések, build, fájlok olvasása és írása a projektben, `git status`, `git commit`, `git fetch origin main && git merge origin/main` egy munkaágon, `gh pr view`), egy másik ügynök engedélykérésére adott egyszeri igen, ha a parancsa ugyanezen átmegy, a nem, a hétköznapi kérdésekre adott válasz, és az ügynökök indítása, megállítása, szüneteltetése, bezárása és a nekik szóló üzenet.
  **Mindig kérdez:** törlés (a git által kihagyott build mappák, például a `dist`, a `node_modules` és egy-egy ideiglenes fájl kivételével), `git push`, pull request nyitása és beolvasztása, beolvasztás a mainbe, közzététel, élesítés, pénz, kredit, rendelés, levél, kulcsot tartalmazó fájl vagy változó, letöltés, telepítés (hacsak nem `--offline --ignore-scripts`) és adatküldés az internetre, írás a projekten kívülre, és minden módosítás a Hasznóban. Kérdez az olyan üzenetnél és indításnál is, amely ilyesmiről szól.
  **Csak az egyszerű parancsot olvassa el.** Ami bonyolultabb, az kérdez, akkor is, ha ártalmatlan: változó, `$(…)`, ciklus, feltétel, alhéj, `eval`, `cd` a parancs közepén, háttérbe tett parancs (`&`), vég nélkül ismételhető `awk` vagy `jq`, ismeretlen program vagy kapcsoló, `node valami.mjs`, `python -c`, 30-nál több lépés, és az is, ami előbb ír vagy ágat vált, aztán a projekt kódját futtatja, vagy várakozás és futtatás után ír. Ami a projektet módosítja, az addig is kérdez, amíg ott vagy a projekt egy másik munkafájában fut egy parancs, akár magától indult, akár te hagytad jóvá. Shell-scriptet magától nem ír, nem másol és nem töröl, mert a futó script menet közben olvasná be. Ami kérdés nélkül indult, azt az app 30 perc után leállítja, és szól róla. Másik munkafában csak nézelődik. Windowson minden parancs kérdez.
  **A projekt saját ellenőrző scriptje** viszont mehet, ha rajta van egy rövid listán, és betűre ugyanaz, mint a main ágon a legutóbbi letöltéskor: `scripts/check.sh`, `scripts/gate.mjs`, `scripts/merge-gate.mjs`, `scripts/docs-coverage.mjs`, `scripts/build-docs.mjs --check` és `scripts/remote-check.sh` (`--db`, `--ready` és egy parancs, például `"pnpm gate"`, amelyet az app külön végignéz; a `bolt/check.sh` csak itt, ezen belül mehet). Ilyenkor a tartalma nem számít, hiszen azt már beengedted. Csak a parancs elején állhat, legfeljebb a main beolvasztása után. Más script, hiába mondja a neve, hogy ellenőriz, és minden más kapcsoló kérdez; egy rövid shell-scriptet viszont az app maga is végigolvas. Ehhez az app a `git`-et kérdezi meg, a projekt git-beállításaiból semmit nem futtat.
  Egy másik ügynöknél a képernyője nem elég: az app az ügynök naplójából olvassa ki a pontos parancsot és a mappát, és csak akkor felel, ha a kettő egyezik. Fájl szerkesztésére, weboldal letöltésére és tervre vonatkozó engedélykérést, meg a „többé ne kérdezd” választ mindig rád hagyja.
  Az engedélykérésekre akkor is felel, ha BLUE épp semmin nem dolgozik: ilyenkor az app maga nézi őket néhány másodpercenként, és csak az ártalmatlan parancsra ad egyszeri igent. A többi a **Rád vár** listában marad, gombokkal.
  Időzített feladatban és bolti adatok olvasása után úgy kérdez, mint enélkül, a többi ügynök engedélykérésénél is. Ha egy másik ügynök vagy program is írt BLUE-nak, akkor BLUE saját lépéseit kérdezi meg; az ügynökök ártalmatlan parancsára az app ilyenkor is felel, mert arról nem BLUE dönt. Ami kérdés nélkül ment, az előbb a **Mire mondtál igent?** oldalra kerül; ha oda nem lehet írni, kérdez.
  Biztonsági háló, nem garancia: egy projekt tesztjei és buildje a projekt saját kódját futtatják, amelyet az ügynök talán épp most írt (a másik ágon vagy munkafában lévő kód is ilyen), és abba az app nem lát bele. Kikapcsolni bárhonnan azonnal lehet (`blue auto off` is; ha a gép nem tudja elmenteni, szól), bekapcsolni csak te tudod: az appban, a telefonos oldalon (ha a **Telefonról is irányíthatja a gépet** be van kapcsolva), vagy a `blue auto on` után a telefonodon. Szint választása és az **Egész gép** kikapcsolása is kikapcsolja.
- **A Claude Code ügynökök is megállnak a visszavonhatatlan parancsok előtt:** azok, amelyeket BLUE indít a tmuxban, vagy amelyeket te nyitsz meg az app termináljaiban. Ilyenkor a Claude Code a szokásos engedélykérését teszi fel, magyar indoklással, akkor is, ha máskülönben kérdés nélkül dolgozik (`bypass permissions`, auto mód).
  **Ami mellett nem állnak meg:** ha egy ügynök a saját projektjében név szerint megadott fájlt töröl, vág le vagy állít vissza (`rm jegyzet.txt`, `git checkout -- a.ts`, `git restore a.ts`, `git rm -f a.ts`), címkét töröl, vagy félbehagy egy egyesítést (`git merge --abort`), mert ez a mindennapi munkájuk. Az újra elkészülő mappák (`node_modules`, `dist`) és a `/tmp` törlésénél sem kérdeznek, és meglévő fájl felülírásánál sem. BLUE saját parancsánál a kártya a fájlok törlését és felülírását ekkor is kiírja.
  Megállnak viszont, ha egész mappáról, csillagos névről vagy mindenről van szó (`git checkout -- .`, `git checkout -f`, `git rm -r`, `rm *`), ha a fájl a projekten kívül van, vagy ha a neve alapján kulcs, `.env` vagy adatbázis.
  **Ha a „Kérdezés nélkül irányíthat” be van kapcsolva**, ezek közül csak a legsúlyosabbak előtt állnak meg: a saját mappád, a rendszer vagy egy lemez törlése, adatbázis és Docker-adat, kulcs vagy `.env`, egy másik gép, a git előélete, felülíró `git push`, csomag kiadása, az internetről letöltött program futtatása, és ha `curl`, `wget`, `scp` vagy `rsync` adatot vagy fájlt küldene ki a gépedről. Ilyen küldés előtt a kapcsoló nélkül is megállnak. A sima `git push`, a `gh` és amit egy program (például Node vagy Python) maga küld, nem tartozik ide.
  Mappák, csillagos nevek, `git reset --hard`, `git clean`, munkafa vagy stash törlése előtt ilyenkor nem kérdeznek: ami nincs commitolva, így kérdés nélkül elveszhet. A kapcsoló a már futó ügynökökre is azonnal hat.
  A tmuxban futó ügynök kérdése BLUE chatjében és a telefonon is ott van, a többi engedélykéréshez hasonlóan (a telefonra legfeljebb egy perc múlva ér oda, a parancsot pedig ott csak **A telefonon BLUE válaszai is olvashatók** kapcsolóval látod); az app termináljában futóé abban a terminálban, értesítéssel. Az igen egyszer, arra a parancsra szól; ha később újra törölne, újra kérdez. Ha a Claude Code felügyelet nélkül fut (`claude -p`), kérdés helyett kihagyja a parancsot.
  Csak szigorít: semmit nem enged meg, amit a Claude Code nem engedne. A saját Claude-beállításaidhoz és a projektjeidhez nem nyúl. Ha az ellenőrzés nem fut le három másodperc alatt, vagy az app nincs a gépen, az ügynök úgy dolgozik tovább, mint nélküle; AppImage esetén csak addig véd, amíg az app fut. Ha a Claude Code-ban minden hookot kikapcsoltál, ez sem fut: ezt a saját beállításodban (`~/.claude/settings.json`) teheted meg, egy projekt beállításai nem kapcsolják ki.
  A Claude Code egyszerre csak egy `--settings` beállítást vesz figyelembe, az utolsót. Ha a `claude` nálad olyan alias vagy saját indító, amely maga is ad ilyet, akkor vagy az nem érvényesül, vagy a védőháló: azt a beállítást inkább a `~/.claude/settings.json` fájlba tedd.
  Codexre, Windowsra, a háttérmunkásokra és az általad kézzel indított ügynökökre nem vonatkozik, és ez is csak a gyakori eseteket ismeri fel.
- Ha van a gépen cue, minden Claude Code-nál látja a **cue-profilt és a Claude-fiókot**, az újat pedig a mappa profiljával indítja, menü nélkül. Kérésedre más profillal vagy fiókkal is; ez rajta van a jóváhagyó kártyán.
- **Több Claude-fiók ([authmux](https://github.com/opencue/authmux)):** ha több fiókkal is be vagy jelentkezve (pl. `claude4`, `claude5`), BLUE látja őket, és azt is, melyik keretéből mennyi fogyott el.
  Új ügynököt vagy egy terv lépését bármelyikkel elindíthatja: ha megnevezed, vagy ha az alapértelmezett fiók kerete fogytán van. A fiók neve rajta van a kártyán, és te hagyod jóvá.
  A **Másik Claude-fiókodat is használhatja kérdezés nélkül** kapcsolóval (BLUE beállításai, az **Egész gép** alatt, alapból ki, csak az appban állítható) BLUE maga választ: az alapértelmezettet, amíg van 20% kerete,
  utána azt, amelyikben a legtöbb maradt. A fiók miatt ilyenkor nem kérdez, a beszélgetésben pedig megírja, melyikre váltott és miért. Az indítást magát csak akkor nem kérdezi, ha a **Kérdezés nélkül irányíthat** is be van kapcsolva.
  A már nyitott panel a saját fiókjával megy tovább. A számokat a Claude Code állapotsora küldi a Hasznónak (a haszno.com telepítője állítja be), az app onnan olvassa; ha nincs adat, a fiók attól még használható.
  Belépni, fiókot hozzáadni vagy törölni BLUE nem tud: ezt te teszed meg a terminálban (`authmux parallel --login <név> --fresh --require-distinct`).
- Ha van a gépen gx, BLUE megnézi, **mi fut és mi vár**: a szabad memóriát, a helyi és a szerveres ellenőrzések sorát, és hogy egy repóban mi áll beolvasztásra. Csak olvassa ezeket.
- Ha telepítve van az [ego-browser](https://github.com/opencue/agenticbrowser), BLUE ott is főnök: látja, melyik ügynök milyen oldalon dolgozik, a saját ikonjával
  üzen nekik, és megállíthatja azt, amelyik rossz irányba megy. A kapcsoló ezt a jogot is adja és veszi el.
- **Gazdátlan böngészőfelületek (Linuxon):** BLUE 10 percenként megnézi, maradt-e nyitva az ego-browserben olyan felület, amelynek az ügynöke már nem fut, és legalább 10 perce senki nem nyúlt hozzá.
  Listát kapsz róluk: név, domain és oldalcím, mióta áll, és miért tűnik gazdátlannak. Csak az záródik be, amit kijelölsz, és bezárás előtt BLUE újra megnézi; ha közben valaki használatba vette, nyitva marad.
  A belépett, belépésre váró, félig kitöltött, átvett vagy megállított lap jelölést kap, és nincs előre kijelölve; ha ez nem állapítható meg, azt is kiírja. Aminek a gazdája nem biztos, azt nem ajánlja bezárásra.
  Az újabb ego-browser feljegyzi, kik használták a felületet, és BLUE csak akkor ajánlja fel, ha már egyikük sem fut.
  Régebbi ego-browsernél, vagy a frissítése előtt nyitott felületnél ez nem látszik: ha a megnyitása után egy másik futás is használta, akkor „nem tudni”.
  Ha nemet mondasz, egy napig nem kérdezi újra. A telefonon felületenként egy kártya jön, egyszerre legfeljebb három, és csak ha a gép irányítása és BLUE válaszai is engedélyezve vannak a telefonra.
  A bezárások naplója: `blue/closed-spaces.jsonl` az app adatmappájában. (Az ego-browsernek ettől független saját szabálya is van: a 30 perce nem használt ügynökfelületeket magától zárja.)
- BLUE magától is szól: a **Nézd át** gombbal (vagy ha kéred, minden reggel) átnézi a webshopot, semmin nem változtat, és javaslatokat tesz. Csak az indul el, amire rábólintasz. Ilyenkor a gép többi részét nem látja.
- **Időzített feladat** a Tudástárban: BLUE a megadott napokon és időben elvégzi, ha az app be van kapcsolva. Ilyenkor nem ülsz a gépnél, ezért alapból csak körülnéz és javasol, semmin nem változtat.
  Feladatonként te engedheted meg az appban, hogy **vázlatot is készíthet**. BLUE ezt nem kérheti és nem kapcsolhatja be. Az engedély arra a szövegre és arra az egy webshopra szól, amelyet az űrlap mutat (ha több webshopod van, ki kell választanod): ha a feladatot átírod, vagy másik webshopra teszed, kikapcsol, és újra kell adnod. Ha csak a címet, a napot vagy az időpontot módosítod, megmarad.
  Ezzel a weboldal vázlatában csak ezt teheti: új oldalt, szakaszt vagy elemet ad hozzá, a meglévőket feljebb vagy lejjebb teszi az oldalukon, átírja a meglévő szövegeket, a márka színeit és betűtípusát; ezenkívül új blogvázlatot menthet. Minden mást elutasít az app: eltávolítani, elrejteni, kiüríteni ilyenkor semmit nem tud, és nem nyúl a meglévő oldalak nevéhez, a sablonhoz, a logóhoz, a meglévő cikkekhez; a menübe legfeljebb az új oldalát teheti be.
  A weboldalon képet nem tesz be és nem cserél, azt te teszed hozzá. Link ott csak a webshopod saját oldalaira, blogvázlatban a haszno.com oldalaira is mutathat. Egy szövegbe írt, nem kattintható webcímet az app nem mindig ismer fel, és egy átírt szöveg rövidebb is lehet a réginél, ezért közzététel előtt nézd át, mi változott.
  Amihez a jóváhagyásod kellene, azt az app elutasítja, kérdés nélkül: nincs közzététel, ár, rendelés, üzenet, kredit, és a gép, a terminál és a többi ügynök panelje is zárva marad. Legfeljebb 3 munkást indíthat egy futásban, egyszerre kettőt.
  Ha elkészült, értesítést kapsz, és a reggeli összefoglalóban ez áll: **Vázlat kész, nézd át**. Onnan megnyitva látod, **mi változott**, és a weboldal vázlatát vissza is vonhatod; ha közben te is mentettél a vázlatba, az app előbb szól, hogy a visszavonás azt is elvinné. Az új blogvázlatot a Hasznóban törölheted. A korábbi beszélgetések között ez a felirat eltűnik, ha megnézted vagy visszavontad, de legkésőbb egy nap múlva.
- **Receptek** BLUE kezdőoldalán: kész feladatok, például Elakadt rendelések, Esti zárás, Készlet-előrejelzés, Piaci árak vagy Akció előkészítése. Egy kattintás a mezőbe teszi a szöveget, de semmit nem indít el: átírhatod, és te küldöd el. Ha közben volt a mezőben saját szöveged, egy kattintással visszakapod.
  Az **Időzítés** ugyanazzal a szöveggel nyitja meg az új időzített feladat űrlapját. A mezőbe írt saját feladatodat a **Mentés receptként** gombbal teheted el; átnevezheted és törölheted. A saját receptek ezen a gépen, fiókonként maradnak meg (legfeljebb 30), kulcsot vagy jelszót az app nem ment el bennük, és BLUE nem írhatja át őket.
  A beállításfájlból betöltött recept mellett ott áll, hogy **Betöltött fájlból**: amíg át nem írod és el nem mented, BLUE idegen szövegként kezeli. Úgy indítva csak a boltodat látja, külső címhez és blogcikkhez a jóváhagyásodat kéri, időzítve pedig kikapcsolva és a vázlatkészítés engedélye nélkül kerül a listába. Futó beszélgetésbe a szövege nem írható be, csak új feladatként indítható.
- **Perjeles parancsok:** ha BLUE vagy egy Claude Code-ügynök üzenetmezőjében `/` jellel kezded, megnyílik a lista: a receptek, a skillek (`skills/*/SKILL.md`), a saját parancsok (`commands/**/*.md`) és a bekapcsolt bővítmények parancsai, úgy, ahogy a Claude Code abban a mappában és azzal a fiókkal látja őket.
  Gépelés közben szűkül, nyilakkal, Enterrel vagy Tabbal választasz, Esc bezárja; a választás csak a mezőbe írja a nevet, te küldöd el. Egy ügynök paneljébe a `/név` és amit mögé írtál kerül egy sorban (a sortörés és a több szóköz egy szóköz lesz, a szó eleji `@` mögé pedig szóköz kerül, hogy ne csatoljon fájlt), egyszer, és csak akkor, ha az ügynök épp nem dolgozik, nem kérdez, és üres a beviteli sora.
  BLUE-nál a recept szövege lesz az üzenet (a betöltött fájlból származónál ez a listában is ott áll, és `/név` alakban, akár telefonról, ugyanazok a korlátok érvényesek rá); egy skillből pedig feladat: BLUE új ügynököt indít vele, jóváhagyó kártyával az **Önálló** szinten is (a **Csak néz** szinten nem indít), és ha nem egyértelmű, megkérdezi, melyik projektben. BLUE maga nem futtat skillt.
  A Claude Code saját parancsai közül csak ez a hét van a listában: `/compact`, `/init`, `/code-review`, `/security-review`, `/simplify`, `/verify`, `/run`. Ami menüt nyit, kijelentkeztet, kilép, a jogokat vagy a modellt állítja, vagy eldobja a beszélgetést (például `/clear`), az nincs benne. Codexhez még nincs lista.
- **Ne aludjon el a gép, amíg BLUE dolgozik** (BLUE beállításai, alapból be): amíg BLUE vagy a csapata dolgozik, az app nem hagyja elaludni a gépet; a képernyő közben kikapcsolhat. Ha mindenki pihen vagy rád vár, és ha a laptop akkumulátorról megy, nem tartja ébren. Lehajtott fedéllel a laptop így is elalszik.
- **Rád vár:** a BLUE oldalán egy listában látszik, melyik ügynököd vár a válaszodra vagy az engedélyedre. Az engedélykérést itt és a **Gépem** oldalon is elolvashatod,
  és egy gombbal megadhatod vagy elutasíthatod. Ha a teljes kérdés nem olvasható biztosan, gomb sincs: azt a terminálban döntöd el. Az **Odaugrom** gomb a terminálodban
  előtérbe hozza a paneljét, a kérdésekre ott tudsz válaszolni. Az app csak a képernyőjüket olvassa, helyetted alapból nem felel.
- **Válaszol az ügynökök kérdéseire** (külön kapcsoló, alapból ki): ha egy ügynök kérdez, és egy percig nem felelsz neki, BLUE válaszol a beállításokban
  leírt céljaid szerint. A fájlból betöltött célokat addig semmire nem használja, amíg a beállításaiban végig nem olvasod és el nem fogadod őket. Az engedélykérésekre, és arra, ami pénzről, kulcsról, fiókról, törlésről, éles kiadásról vagy ügyfélnek küldött üzenetről szól, soha: ezekről,
  és amiben nem biztos, értesítést kapsz a gépen, és ha a telefonos elérés be van kapcsolva, a telefonodon is. Minden válasza jelzi, hogy BLUE-tól jön, nem a te engedélyed. A legutóbbi 30 a **Gépem**
  oldalon olvasható. Egy ügynöknek 6 óránként legfeljebb 6, naponta összesen 60 választ ad.
- **Ötletek több szemszögből:** ha ötleteket kérsz, BLUE előbb megnézi, amit tudni kell, aztán 3–6 Claude egyszerre gondolkodik, mindegyik más szemszögből, és egy további rakja sorba a legfeljebb 30 ötletet.
  Élőben látod, ki hol tart; az **Ezt kérem** csak beírja az ötletet az üzenetmezőbe. A Claude-előfizetésedet (vagy a Haszno-kreditedet) használja, egy beszélgetésben legfeljebb háromszor.
- A kész munkánál a **Mi változott?** gomb oldalanként megmutatja az előtte és utána képet, telefonon és asztalin, és egy kattintással visszavonható.
- **Munkamenetek:** ha BLUE egy git-projektben indít új ügynököt, az saját munkafát kap a projekt mellett (`<projekt>-blue-<név>`, saját ágon), így nem nyúl a te mappádhoz és a többi ügynökéhez.
  A GitHubról frissen letöltött alapértelmezett ágból indul, nem a mappád állapotából: ami nálad nincs feltöltve vagy commitolva, az ott marad. Ha épp nincs hálózat, a legutóbb letöltött az alap, és ezt az app kiírja. Terv lépése a korábbi lépés commitjaira épül. Ha a projektnek nincs távoli tárolója, az utolsó commitból indul. A később behozott alapág sorai nem számítanak a +/− sorokba. Ha magában a mappában dolgozzon, mondd BLUE-nak. A listában mindegyiknél ott az ág, a +/− sorok és a pull request;
  te is indíthatsz újat, folytathatsz egy korábbit, vagy törölhetsz egy készet. Törölni csak azt lehet, amiben senki nem dolgozik, és amiből semmi nem vész el; az ága ilyenkor is megmarad.
  Ha csak olyan fájl tartja vissza, amit a git nem követ (például `out/` vagy `.env`), az app mindet felsorolja, és egy második gombbal te ezekkel együtt is törölheted; ha egy másik repó vagy munkafa van köztük, akkor nem. BLUE ezt nem teheti meg, és csak azt törölheti, amit ő indított.
  Ahol a projektben almodulok (submodule) vannak, vagy szűrő kezel fájlokat (Git LFS, git-crypt), ott nem készül munkafa: BLUE ügynöke a mappában dolgozik, és ezt a kártya kiírja.
- **Terv a nyitott paneleidnek:** BLUE egy nagyobb célt 2–6 lépésre bont, és a szabad, már nyitott Claude- és Codex-paneleknek üzenetben adja ki; új panelt csak akkor nyit, ha nincs megfelelő.
  Az egész tervet egyszer hagyod jóvá, minden feladat teljes szövegével. Ha az ügynökök megálltak, BLUE megnézi, megvan-e a cél, és ha nincs, tovább küldi őket.
  Az összefoglaló elején ott van, hogy a cél megvan-e, mi bizonyítja, és melyik lépés nem készült el vagy akadt fenn az app saját ellenőrzésén (kivéve, ha telefonos üzenet után BLUE már nem éri el a gépet). Terminálból: `blue plan "cél"`.
- **Ügynökök a Claude felhőben:** ha sok egymástól független feladat van, BLUE akárhány Claude-ügynököt elindíthat a [claude.ai/code](https://claude.ai/code) alatt, és azok a gépedet nem terhelik. Egyszer hagyod jóvá, minden feladat teljes szövegével; a „Gépem” lapon látod őket, a munkamenetükre mutató hivatkozással.
  A Claude-előfizetésed keretét használja (Haszno-kredittel nem megy). Az kell hozzá, hogy a projekt a GitHubon legyen, és a claude.ai/code oldalon a GitHub össze legyen kötve; csak azt látják, ami már fel van töltve. Mindegyik saját ágra (`blue-cloud/…`) dolgozik, pull requestet nyithat, de semmit nem olvaszt be. Az ágat és a benne lévő jelentést mindenki látja, aki a tárolót látja.
  Ha van a gépen olyan `fcc-worker`, amely ismeri a `cloud-state` parancsot, az app ez alapján választ Claude-fiókot: először azt, amelyiknek egy munkanapon belül újraindul a heti kerete (ami addig megmarad, elveszne), vagy amelyikhez te küldted a munkát (`fcc-worker use`), utána azt, ahol a legtöbb szabad hely van. Ha egyszerre sok ügynök indul, az jön előbb, ahol mindegyiknek jut hely. Amelyiknek a heti keretéből 90% már elfogyott, azt csak akkor, ha előre van véve. Amelyiket nem kapcsoltad be a közös felhős munkára (`fcc-worker cloud-accounts on ID`), azt magától nem választja, kivéve ha BLUE csak az alapértelmezettet használhatja.
  Az alapértelmezetten kívül másik fiókot magától csak akkor választ, ha ezt a beállításokban megengedted BLUE-nak; ha megnevezel egyet, csak azzal indulhat. A jóváhagyó kártya egy mondatban kiírja, melyik fiókkal indul és miért (a telefonon a fiók neve nélkül). Ha a többi fiókot nem engedted meg, a megnevezett fiók kártyáját csak a gépnél hagyhatod jóvá. Ha egyik sem fogad új munkát, az app azokkal a fiókjaiddal próbálja, amelyeket az `fcc-worker` nem ismer; ha azokkal sem megy, nem indul semmi, és BLUE szól. `fcc-worker` nélkül minden a régi módon megy.
  A `blue cloud` a terminálban kiírja, hogy áll a felhő: fiókonként a heti keretet, hányan dolgoznak és várnak, mi nem sikerült, és várhatóan melyik fiókkal indul BLUE következő munkája.
- **Tesztek, típusellenőrzés és build** az app megnyitása nélkül is, például `blue test "pnpm build"`. A `blue test` magában a projekt tesztjét futtatja, BLUE Code-ban ugyanez a `/teszt` vagy `/teszt pnpm build`.
  Ha a [saját Hasznoservered](https://docs.haszno.com/hu/own-server.html) válaszol, az utolsó commitot ellenőrzi. A követett fájlok módosításait előbb commitold. A szerveren elkezdett parancsot nem ismétli meg helyben.
  Ha nincs elérhető szerver, a gépeden fut, egyszerre egy parancs. A `blue test local off` ezt letiltja, a `blue test local on` visszakapcsolja, a `blue test local` megmutatja a beállítást.
  A `blue test cloud on` után a Claude-felhőben is futhat: ha a szervered foglalt, vagy nincs, a feltöltött (pusholt) utolsó commitot egy külön felhős gép ellenőrzi, így nem kell sorban állni.
  Ehhez a [FreeSwarm](https://github.com/opencue/freeswarm) `fcc-worker` parancsa és Claude-előfizetés kell; egy futás kb. 31 000 token a legkisebb modellel, akármeddig tart. A parancs és a kimenete addig egy GitHub-ágon áll: nyilvános repóban bárki láthatja. Ha ott nem indul el, a szerveren vagy a gépeden fut.
  A `blue test --db "npm test"` ideiglenes adatbázist is ad hozzá, helyben ehhez Docker kell. A 96-os kilépési kód azt jelenti, hogy nincs eredmény.
- **BLUE Code:** írd be bármelyik terminálba, hogy `blue`, és ott beszélgetsz BLUE-val. A válaszai előtt egy kis kék „b” áll. Látod a lépéseit, a géped ügynökeit és azt, ami a válaszodra vár.
  Az ügynök maga a Haszno appban fut: ha a terminált bezárod, tovább dolgozik, ha pedig az app van bezárva (Linuxon és macOS-en), a `blue` ablak nélkül elindítja. Az első üzenettel BLUE megkapja a mappát is, amelyikben állsz.
  `/claude feladat` új Claude-ügynököt kér ebbe a mappába, `/plan cél` tervet, a `!parancs` helyben futtat bármit; a többi: `/help`. Kétszer Esc: BLUE és a csapata leáll.
  Az `/agents` listájában ↑ ↓ választ, a gépelés szűr, Enterre követed az ügynököt; az összesítésük a szövegdoboz alatt áll. Ha BLUE hibával áll meg, ott látod az okát is.
  Ha BLUE Claude-fiókja kijelentkezik vagy elfogy a kerete, és a „Másik Claude-fiókodat is használhatja” be van kapcsolva, BLUE egy másik belépett fiókoddal folytatja ugyanazt a beszélgetést.
  A `/` jelre a szövegdoboz alatt megjelennek a parancsok, gépelés közben szűkülnek (↑ ↓, Tab vagy Enter, Esc: bezárás); üres sorban a `?` a billentyűket mutatja. Az egymás utáni, azonos fajta lépések egy sorba kerülnek.
  Munka közben fában látod, ki dolgozik BLUE alatt: mit csinál, mióta, hány eszközhívással és mennyi tokennel; aki kész, egy sorban ott marad a munka végéig. A tokenszámláló minden modellhívás után nő (↑ ami bement, a gyorsítótárból olvasott is, ↓ amit a modell írt),
  mellette visszafelé számol a szabad kontextus és a Claude-keretedből megmaradt rész. A válasz után egy sor összegzi, a `/tokenek` pedig táblázatban mutatja, ki mennyit használt. A számok az ügynökök saját feljegyzéseiből jönnek; amit egyik program sem jegyzett fel, az „nem ismert”.
  A színek közepes világosságúak, hogy sötét és világos ablakban is olvashatók legyenek (a kontrasztjuk mindkettőn legalább 3,5 : 1); ha neked ez kevés, kapcsold ki őket. `NO_COLOR=1`: színek nélkül, `HASZNO_BLUE_STILL=1`: mozgás nélkül, a számok azonnal a helyükre ugranak.
  Ha BLUE egy hosszabb munkával végzett, vagy a jóváhagyásodra vár, a terminál csenget, és az ablak címe is kiírja („BLUE rád vár”, „BLUE kész”; a beszélgetésből semmi nem kerül bele). Nem csenget, ha épp ezt az ablakot nézed, már ahol a terminál ezt elárulja.
  Üres sorban BLUE következő javaslata áll halványan: a Tab beírja, az Enter küldi el. Az `@` után a mappád fájljai közül választhatsz. A `/valtozasok` megmutatja, mi változott abban a mappában, ahol állsz (vagy `/valtozasok 2`: ahol a 2. ügynök dolgozik), és az ág pull requestjét, ha van `gh` a gépeden.
  Az `/agent 2` vagy az Alt+2 a második ügynököt követi (Alt+1–9), az Alt+0 vagy az Esc visszavisz BLUE-hoz.
  A tmuxban kék „b” jelzi az ügynök ablakát, és ha csak követnéd a munkáját, BLUE külön BLUE Code-ablakot is nyithat mellé (például `blue agent tmux:default:%4`).
  Amit ott írsz, az ügynök kapja meg, de ha kérdez vagy engedélyt kér, a saját ablakában válaszolj a Ctrl+O megnyomása után.
  A `/korabbi` a lezárt beszélgetéseidet mutatja, a `/modell sonnet magas` a következő beszélgetés modelljét állítja be.
  A ↑ a korábbi terminálokban írt üzeneteidet is hozza: az utolsó 200 a gépeden marad (`~/.config/Haszno/blue/code-typed.jsonl`, macOS-en `~/Library/Application Support/Haszno/blue/`), csak a te felhasználód olvashatja. A `!parancsok`, és amelyik üzenet jelszóról, kulcsról vagy tokenről szól, nem kerül bele.
  Jóváhagyni itt nem lehet, csak az appban vagy a telefonon, mert ebbe a terminálba a géped bármelyik programja írhat. Ugyanezért amit itt írsz, az annyit ér, mint egy másik ügynök feladata: például parancsfuttatást BLUE erre nem kérhet.
  Ha BLUE bolti adatot olvasott, a válasza csak az appban olvasható.
- Bármelyik ügynököd feladatot adhat BLUE-nak a `blue "feladat"` paranccsal (`~/.local/bin/blue`; `blue help`). Ez egy unix socketen át
  éri el a futó appot, amit csak a te felhasználód nyithat meg. Kikapcsoláskor a parancs és a socket is megszűnik.

A többi ügynök parancsokat futtathat a gépeden, BLUE pedig idegen szövegeket is olvas a weboldaladról. Csak akkor kapcsold be, ha kell.

### Mi hiányzik?

**Súgó → Mi hiányzik BLUE-hoz?** (és a gomb BLUE kezdőoldalán) soronként mutatja, mi van meg a gépeden: tmux, Claude Code, a
belépés, a Haszno-kulcs, és ami nem kötelező (BLUE oldalsó panelje, `gh`, ego-browser, `haszno` parancs). Ami hiányzik, ahhoz gombot vagy a rendszeredhez illő,
kimásolható parancsot ad. Az app semmit nem telepít magától, és nem futtat `sudo`-t. Windowson BLUE csapata nem érhető el, ehhez Linux vagy macOS kell.

### Telefonról is elérhető (alapból kikapcsolva)

BLUE beállításaiban, a kapcsoló alatt egy QR-kód nyitja meg a telefonodon a [haszno.com/app/blue](https://haszno.com/app/blue) oldalt. A kódban csak ez a cím van: ugyanazzal a fiókkal be kell lépned.

A kapcsoló a **BLUE csapata** oldalon van, az **Egész gép** kapcsolótól külön. Bekapcsolva a [haszno.com/app/blue](https://haszno.com/app/blue)
oldalon, a telefonodról is írhatsz BLUE-nak, és le is állíthatod a csapatot.

- **Ha BLUE hibával áll meg** (elfogyott a Claude-előfizetésed kerete vagy a Haszno-kredited, a Claude nem elérhető, a Claude Code nincs bejelentkezve), a chatben megírja az app, mi történt és mit tehetsz, és BLUE nem látszik tovább dolgozónak.
  Ehhez legalább 2.1.78-as Claude Code kell; a már futó feladatnál a következő indításától él.
- **Ha a Claude percekig nem válaszol** (hiba van nála, túlterhelt, nincs internet a gépen, vagy nem fogadja el a bejelentkezést), a Claude Code magától újra és újra próbálkozik, és BLUE addig dolgozónak látszik.
  Ha ez több mint egy percig tart, az app egyszer megírja a chatben, mi a baj és mit tehetsz, és a gépen értesítést is küld. Ha a Claude Code továbbjut, BLUE folytatja; ha feladja, azt az előző pont szerint írja meg az app.
  A hosszú gondolkodás vagy egy hosszú művelet nem számít ennek. Ha a Claude a kérésre semmit sem felel, azt a Claude Code maga is csak kb. öt perc után veszi észre, így az üzenet is később jön.
- **A gép nem nyit portot.** Az app maga kérdezi le a haszno.com-ot: néhány másodpercenként, amíg nyitva van a telefonos oldal, egyébként ritkábban.
  Közben egy kérést nyitva tart, amelyre a haszno.com azonnal válaszol, ha írtál; ebben a kérésben és a válaszában nincs üzenet, csak annyi, hogy van-e mit lekérni.
  Amíg a telefonos oldal nyitva van, egy ügynök kérdése is pár másodperc után megjelenik rajta, egyébként egy perc után. Ha BLUE az ügynökök kérdéseire is válaszol, ez arra igaz, amiről mindenképp te döntesz.
  Ezért a gépnek és az appnak bekapcsolva kell maradnia, és módosítási jogú Haszno-kulcs kell (a bolt tulajdonosáé).
- **Ami a haszno.com-on át megy:** az app verziója, a te üzeneteid, a legutóbbi tíz feladatod első sora és összefoglalója (a gépnél beírtaké is; ha BLUE közben a gépedet is nézte, az összefoglaló csak **A telefonon BLUE válaszai is olvashatók** kapcsolóval), BLUE neked írt válaszai és összefoglalója, az összegyűjtött ötletek (ha BLUE a gépen is dolgozott, csak az, hogy hol tart), a mentett vázlatok listája, az ügynökök neve és állapota,
  a webshopok listája, a futáshoz választott bekötött boltod neve, címe és azonosítója (a kulcsai nem), a Hasznóban jóváhagyásra váró módosítások (mit, miért, milyen adatokkal) és az, hány üzenet vár jóváhagyásra a gépnél. A többi ügynöknek írt és tőlük kapott üzenetek, a jóváhagyásra váró szövegek, a **Rád vár**
  lista és a javaslatok nem (kivéve a telefonon megnyitott beszélgetéseket, lásd lent); ha BLUE az ügynökök kérdéseire is válaszol, a rád hagyott kérdések száma igen, a szövegük csak **A telefonon BLUE válaszai is olvashatók** kapcsolóval. BLUE saját válaszában viszont szerepelhet, amit a gépen látott, ha a gépnél indított futásban erről kérdezed.
  A korábbi beszélgetéseidet BLUE-val (üzenetek, a bennük lévő kód és a lépések) a haszno.com az utolsó üzenetük után 10 napig őrzi, hogy a telefonon újra megnyithasd őket, aztán törli. A legutóbbi beszélgetés, valamint az utolsó tíz feladat címe és összefoglalója addig marad ott, amíg a géped kapcsolódik, utána legfeljebb 10 napig.
  Ha a **Telefonról is elérhető** kapcsolót kikapcsolod, mindezt azonnal törli (ehhez internet kell). A haszno.com biztonsági mentéseiben a másolatuk a mentés törléséig megmaradhat.
  Ettől a kapcsolótól függetlenül az app a Haszno-kulcsoddal elküldi BLUE azon eszközeinek a nevét, amelyek visszautasítást kaptak vagy hibára futottak (és hogy BLUE vagy egy munkása hívta-e), valamint azt,
  hogyan ért véget egy futás, és milyen futás volt (a gépnél indított, telefonról is írtál bele, időzített vagy körülnézés), üzenetek szövege és az eszközöknek adott adatok nélkül, hogy a Haszno csapata lássa, hol akad el BLUE. BLUE minden Haszno-hívása meg van jelölve azzal, hogy BLUE-tól jön, így a csapat külön tudja számolni őket.
- **Telefonról a gép többi része zárva marad, amíg a gépnél be nem kapcsolod.** A telefonról indított futás a Hasznót látja, a gépet nem; módosítás ott is csak a jóváhagyásoddal történik, amit a telefonon is megadhatsz. Ha a gépet is látó futásba írsz a telefonról, onnantól abban
  a futásban a **Kérdezés nélkül irányíthat** nem érvényes: minden üzenetet a gépnél kell jóváhagynod, és BLUE a gép többi részét már nem láthatja, és böngészőt sem állíthat meg vagy indíthat újra.
- **Telefonról is irányíthatja a gépet** (külön kapcsoló az **Egész gép** alatt, alapból ki; csak az appban állítható, és ahhoz a Haszno-kulcshoz
  tartozik, amellyel bekapcsoltad). Bekapcsolva a telefonos üzenet után is látja és vezetheti a többi ügynököt. Minden változtatást te hagysz jóvá (kivéve, amit az **Automata mód** átenged), a
  telefonon is, a hosszú feladatokat több sorban, egészben; ha egy ügynök nem indul el, vagy megkérdezi, megbízol-e a mappában, arra is ott válaszolhatsz. BLUE válasza egy másik ügynök kérdésére csak a következő kapcsolóval hagyható jóvá a telefonon. Ami így sem fér ki (kb. 10 000 karakter felett), vagy kulcsnak látszó szöveg van benne, a gépnél vár, és BLUE közben a többi munkával halad. A telefon a kért műveletet mutatja, és azt, hány ügynök
  dolgozik, pihen vagy vár rád (név és szöveg nélkül); a képernyőjük utolsó sorát és a beszélgetésüket csak a következő kapcsolóval, és miután BLUE a gépen dolgozott, a válaszai és az összefoglalója csak a gépnél olvashatók. Egy-egy ügynököt a telefonról le is állíthatsz: egy panel Esc-et kap és nyitva marad, BLUE csapatának tagja és az fcc-worker befejezi a munkát.
- **A telefonon BLUE válaszai is olvashatók** (az előző kapcsoló alatt, csak azzal együtt, alapból ki, ugyanahhoz a kulcshoz kötve). Bekapcsolva ezek, a többi ügynök neve, a projektjük neve, a képernyőjük utolsó sora és annak az eszköznek a neve, amelyet épp használnak (például Read vagy Bash, a tartalma nélkül)
  a telefonon is látszanak, így a haszno.com-on át olyan szöveg is kikerülhet, amit BLUE a gépeden olvasott. Átmegy a projektjeid neve, GitHub-tárolója és ága is, és az, hogy mennyi munka nincs bennük commitolva vagy feltöltve.
  Látod a többi ügynök nevét és azt a kérdésüket is, amely legalább egy perce áll, és válaszolni is tudsz rá: a válaszod annak az ügynöknek a beviteli
  sorába kerül, „A tulajdonos válasza telefonról:” kezdettel. A telefonról olyan panelnek is írhatsz, amelyik nem kérdez: az „A tulajdonos üzenete telefonról:” kezdetet kap. Engedélykérésre csak a következő kapcsolóval lehet a telefonról válaszolni. A **+** gombbal projektet is
  választhatsz: a telefon csak a projektek nevét kapja meg, a mappájukat nem.
- **Skill és parancs a telefonról** (ugyanezzel a két kapcsolóval): a telefon a megnyitott Claude Code-panelhez és BLUE-hoz megkapja a futtatható parancsok nevét, egysoros leírását és azt, mit várnak maguk mögé; a fájljuk tartalmát és helyét nem. Ami a leírásban kulcsnak vagy jelszónak látszik, azt az app kitakarja. A saját receptjeid címe és első sora is így megy át.
  Ha egyre rákoppintasz és elküldöd, az app újra megnézi a lemezen, hogy még ugyanaz-e, amit a telefon mutatott (ha közben más fájl lett ugyanazon a néven, nem fut le, és friss listát kapsz), aztán a `/név` és a mögé írt szöveg kerül a panelbe egy sorban, a „telefonról” kezdet nélkül, mert csak így fut le. Csak a listában lévő parancs futhat, csak a te koppintásodra: közvetlenül mögötte nem állhat másik parancs neve (útvonal, például `/app/blue`, igen), mert a Claude Code azt is lefuttatná, és ha a parancs fájlja maga is futtat valamit a gépen, csak sima szavak és számok mehetnek mögé. A listán „A projektből:” áll annál, amit nem te, hanem a projekt hozott. BLUE, egy másik ügynök, a `blue` parancs vagy egy időzített feladat így nem indíthat semmit.
  Ha az ügynök dolgozik, kérdez, vagy van valami a beviteli sorában, a parancs nem fut le, és a telefon megírja, miért.
- **Minden panelnek saját beszélgetése van a telefonon** (csak **A telefonon BLUE válaszai is olvashatók** kapcsolóval). Ha megnyitod, az app a Claude Code vagy a Codex saját naplójából, vagy ha azt nem találja biztosan, a panel képernyőjéről
  olvassa ki a beszélgetés végét, és ha a telefonon kéred, a korábbi üzeneteket is: mit írtál, mit válaszolt az ügynök, és milyen lépéseket tett. Ez a haszno.com-on át megy, amíg nézed; ott az utolsó megnézés után 10 napig marad meg, hogy újra megnyithasd, aztán törlődik (ha ezt a kapcsolót kikapcsolod, azonnal). Ami kulcsnak vagy jelszónak látszik, azt az app kitakarja (amit nem ismer fel, például egy jelszót egy mondat közepén, azt nem tudja), a teljes elérési utakból pedig csak az utolsó részt hagyja meg (ha egy mappa nevében szóköz van, és az út nem áll idézőjelben, a szóköz utáni része is megmaradhat). Egy szerkesztésnél a fájl neve mellé a mappájának puszta neve is átmegy (a saját mappádé nem), és egy jel, amelyről a telefon tudja, hogy két szerkesztés ugyanazé a fájlé-e; ezt az app indulásonként új, véletlen titokkal számolja, az út nem állítható vissza belőle. Egy segítőnél az megy át, hogy szerkeszthetett-e fájlt.
- **Telefonról engedélyt is adhatok** (az előző kettő alatt, csak azokkal együtt, alapból ki, ugyanahhoz a kulcshoz kötve; csak az appban kapcsolható be, a `blue phone on` nem nyúl hozzá).
  Bekapcsolva a telefon a többi ügynök számozott engedélykéréseit egészben mutatja, és te választasz a válaszok közül, akkor is, ha BLUE épp nem dolgozik. Az app csak a kiválasztott számot nyomja le, Entert nem, és csak akkor,
  ha pontosan ugyanaz a kérdés áll még ott. Ami 2000 karakternél hosszabb, vagy kulcsnak látszó szöveg van benne, a gépnél vár.
  Ha a Claude Code auto módja állított meg egy parancsot („Run anyway?”), a telefonon két válasz van: **Futtatás most, csak egyszer** (Ctrl+X O, csak ha a doboz is ezt a billentyűt írja ki), vagy **Ne fusson le**
  (az app semmit nem nyom le, a parancs megállítva marad). Tágabb engedélyt a telefonról nem adhatsz, és BLUE maga ilyenre nem válaszolhat. Ha a parancs nem látszik egészben, a gépnél vár.
- **„Rád várnak”, ha egy ügynök belépésnél elakad.** Az ügynök átadja a böngészőfelületet (`taskSpaces.handOff`), és kiadja: `blue login SZÁM` (kétlépcsős kódnál `--kod`; ha már nem kell, `--kesz`).
  Az app nem találgat az oldalakból: csak erre a parancsra szól. Egy perc múlva (ha a telefonos oldal nyitva van, azonnal) egy kérdés jelenik meg a telefonodon, egy értesítéssel: melyik ügynök, melyik oldalon (csak a domain és az oldal címe),
  mire és mióta vár. A válaszok: **Most ráérek** (az ügynök frissíti a belépőlapot, és újra átadja), **Beléptem, folytathatja**, **Most nem tudok belépni**. A jelszót és a kódot mindig a gépeden, az oldalon add meg, soha ne a chatben.
  A nevek és az oldal csak **A telefonon BLUE válaszai is olvashatók** kapcsolóval látszanak, válaszolni a **Telefonról is irányíthatja a gépet** kapcsolóval lehet. A jelzés eltűnik, ha az ügynök visszaveszi vagy bezárja a felületet, vagy kilép.
  Egyszerre legfeljebb 3 felület várhat, legfeljebb 24 óráig. A várakozókat a `login-waits.json` jelöli (a `control.sock` mellett): amit ott lát, azt az üres felületek takarítása nem zárja be.
- **Terminálból:** `blue phone` kiírja a három kapcsoló állását, `blue phone off` kikapcsolja őket. A `blue phone on` csak kér: bekapcsolni a telefonodon,
  bejelentkezve, egy jóváhagyó kártyán tudod, a parancs maga semmit nem kapcsol be. Ha egy ügynököd a bejelentkezett böngésződet is használja, elvileg ott ő is megnyomhatja az Igent.
- **Lépések:** a telefon megmutatja, melyik ügynök milyen műveletet végzett (például „Oldal szerkesztése”). Hogy mi ment be és mi jött ki, azt csak
  **A telefonon BLUE válaszai is olvashatók** kapcsolóval, a legutóbbi 12 lépésnél, rövidítve (a gép többi ügynökének képernyőjét és a nekik írt üzenetet így sem); ami kulcsnak vagy jelszónak látszik, azt az app kitakarja.
- **Feladatok:** a telefon listázza, mi fut: melyik bolti ügynök és a gép melyik Claude- vagy Codex-panelje dolgozik, mióta, és **melyik Claude-fiókkal** (az alapértelmezett fióknál nincs név). Ami nemrég véget ért, külön listában marad, a végével együtt: kész, leállítva vagy nem sikerült.
  Ami dolgozik, azt egyenként leállíthatod; a panel nyitva marad, a többi megy tovább, BLUE pedig megtudja, hogy te állítottad le. Ha az app nem tudja biztosan, hogy a panelben még ugyanaz az ügynök fut, ott nincs leállító gomb. A gép ügynökei a **Telefonról is irányíthatja a gépet** kapcsolóval látszanak, a nevük, a projektjük
  és a fiókjuk **A telefonon BLUE válaszai is olvashatók** kapcsolóval. Mappa útvonala és e-mail-cím ezekben a nevekben sosem megy ki.
- **Git és pull requestek:** BLUE egyetlen kérdésre látja az összes projekted állását (ág, nem commitolt és fel nem töltött munka, munkafák, nyitott PR-ek és az ellenőrzéseik; az az ellenőrzés, amelyet a GitHub el sem indított, nem számít hibának; a telefonra **A telefonon BLUE válaszai is olvashatók** kapcsolóval ebből a projektek neve, tárolója, ága és a nem commitolt vagy fel nem töltött munka mennyisége jut el), megnézheti egy projekt gitjét és PR-jeit, és beolvaszthat egyet, de csak a te jóváhagyásod után. A kártya a
  **Telefonról is irányíthatja a gépet** kapcsolóval a telefonon is megjelenik. **A telefonon BLUE válaszai is olvashatók** kapcsolóval a telefon azt is mutatja,
  mely pull requesteken dolgozott a futás, és hány sor változott bennük (tároló, szám, cím, állapot; a gép `gh` programjától, bejelentkezve). A futás végén is ott maradnak.
- **Pull requestek:** a telefon a chat fejlécében mutatja a projektjeid tárolóiban a saját nyitott PR-jeidet (szám, cím, +/− sorok, ellenőrzések), és koppintásra megnyitja őket a GitHubon.
  Az app a gépen belépett `gh` paranccsal, két percenként kérdezi le, és csak **A telefonon BLUE válaszai is olvashatók** kapcsolóval küldi el.
- **Fájlok a telefonról:** a telefonról fájlt is küldhetsz BLUE-nak (PDF, TXT, MD, CSV, JSON, DOCX, XLSX, PPTX, legfeljebb 3 MB). Az app a méretét és a tartalma fajtáját újra ellenőrzi, a futás mellett tárolja, és sosem futtatja vagy nyitja meg.
  BLUE a szövegét olvassa; ami benne áll, az neki adat, nem a te szavad. PDF-et BLUE maga nem tud olvasni: ha engeded, átadja a gép egyik Claude Code ügynökének (csak azt az egy fájlt), különben kéri, hogy küldd el szövegként vagy fotón. A képek, diagramok és megjegyzések a dokumentumokból kimaradnak.
- **Munkamenetek:** ugyanezzel a kapcsolóval a telefon a munkameneteket is megkapja (név, projekt, ág, +/− sorok, pull request), és a projektjeid git-állását is (név, tároló, ág, nem commitolt fájlok, eltérés a távolitól). A mappák helye a gépen marad.
- **Képek:** BLUE képet is küldhet a beszélgetésbe: egy mentett vázlatról, egy ügynök-böngészőablak bármelyik nyitott lapjáról (a háttérben lévőről is, úgy, hogy az ügynököt nem zavarja; belépő-, jelszó- vagy kódmezős oldalról nem), vagy egy címről, amelyet ő nyit meg
  (a Haszno egy oldala, vagy amit te írtál be a gépnél). A vázlatról készült kép a telefonra is átmegy, a böngészőről készült csak az előző kapcsolóval. A haszno.com a legutóbbi 30 képet őrzi,
  legfeljebb 48 óráig. A gépen a képek a futással együtt maradnak meg, futásonként legfeljebb 12; az egy üzenetben küldöttek együtt maradnak vagy tűnnek el.
  Ha egy vázlatot az ego-browserben ellenőriznek, a telefonos nézet képe magától bekerül a beszélgetésbe az eredménnyel együtt (futásonként a legutóbbi kettő marad meg).
  A gép többi ügynökének ellenőrzéséről BLUE külön kérés nélkül küld képet.
  **Videó:** ha van ego-browser a gépen, BLUE a kész vázlatról legfeljebb 40 másodperces videót is tud küldeni: végigkattint a mentett vázlaton, a mutató mellett pár szóval, hogy éppen mit csinál.
  A vázlat ilyenkor is csak olvasható, rendelés vagy űrlap nem megy el. A videó a beszélgetésben és a telefonon is lejátszható; futásonként a legutóbbi három, a haszno.com-on a legutóbbi öt marad meg, ott legfeljebb 48 óráig.
  **Rajz és animáció:** BLUE maga is rajzol: diagramot a valódi számaidból, folyamatábrát, összehasonlítást, termékbemutatót vagy látványtervet, állóképen vagy 2–15 másodperces, hang nélküli animációban.
  Ehhez semmit nem kell telepíteni: az app egy rejtett ablakban rajzolja ki, amelyben semmilyen program nem fut, és amelyből az internet nem érhető el. Ha egy szöveg levágva látszik vagy egy kép hiányzik, a rajz nem kerül eléd, BLUE előbb kijavítja.
  A rajz a telefonra is átmegy; ha viszont BLUE abban a futásban a gépedet is nézte, csak **A telefonon BLUE válaszai is olvashatók** kapcsolóval, mert olyan szó is lehet rajta, amit a gépen olvasott.
  A telefonról te is küldhetsz képet BLUE-nak, egy üzenetben legfeljebb ötöt: az app a haszno.com-ról tölti le, és a beszélgetésben is látszik.
- **Semmi nem indul el órákkal később:** a haszno.com csak akkor küld tovább üzenetet, ha a gép elérhető, és ami 5 percig nem ér ide, lejár.
  Ha a gép nem elérhető, kérheted, hogy az üzeneted a haszno.com-on várjon, legfeljebb 24 óráig (perjeles parancs nem várhat). Az sem indul el magától: amikor a gép újra elérhető, te küldöd el egy újabb koppintással.
  Egy üzenet legfeljebb egyszer fut le.
- Egyszerre egy gép lehet összekötve. Kikapcsoláskor az app törli a kapcsolatot a haszno.com-ról, és a még el nem indult üzeneteket eldobja.

## Google Ads az agentben

Ha a gépen van **`haszno` CLI ≥ 0.14.0** (`npm i -g @haszno/cli`) és be van állítva a Google Ads (`haszno ads setup`),
az agent a helyi `haszno ads mcp` szervert is megkapja (`haszno-ads`). A Google Ads-kulcs a CLI-nél marad, az app nem olvassa.
A panel jelzi, ha valami hiányzik („bekötve / nincs beállítva / frissítsd a CLI-t”), és három gyorsgombot ad:
**Heti áttekintés**, **Pazarló kampányok**, **Költés szinkron (előnézet)**.

- Olvasó eszközök és az előnézetek (`execute` nélkül) jóváhagyás nélkül futnak.
- Minden valódi módosítás (`execute=true`) **mindig külön jóváhagyást kér**, írási módban is; olvasási módban automatikusan elutasítva.
- **Heti Google Ads áttekintés** (Beállítások, alapból ki): választható nap és óra (alapból hétfő 8:00). Csak olvasási módban fut,
  csak ha be vagy jelentkezve, párosítva vagy, és a Google Ads elérhető. Alvás után is pótolja, de legfeljebb egyszer.
  Az összefoglaló szövege (kulcsok nélkül) eltárolódik, értesítés jelzi, a **Javaslatok végrehajtása** gomb pedig
  interaktív beszélgetést indít, ahol minden módosítást külön jóvá kell hagynod. A kihagyások oka a Diagnosztikában látszik.

## Frissítés

Az app indításkor és utána 10 percenként megnézi, van-e új verzió. Windowson és Linux AppImage-ben **kattintás nélkül**
letölti és telepíti: újraindul, ha legalább 1 perce a tálcán van, vagy ha 10 perce senki nem nyúlt a géphez. A nyitott
munkaterület az újraindulás után újra megnyílik. Nem indul újra, amíg BLUE, a csapata, egy általa követett ügynök vagy egy
terminál dolgozik, a munkaterületen használt parancssor vagy el nem küldött szöveg van nyitva, kérés vár a válaszodra, letöltés fut, más Haszno-ablak is nyitva van, vagy nem mentett módosítás van
a nyitott oldalon; ilyenkor kilépéskor települ, vagy azonnal az **Újraindítás** gombra. Ha BLUE feladata nyitva van, de épp
pihen, az nem akadály: az utolsó üzenete után 2 perccel (ha a csapata munkáját még átnézheti, 30 perccel) mehet, és
az újraindulás után ugyanott folytatja. Kikapcsolható: **Beállítások → Automatikus frissítés**; ekkor a **Frissítés** gombra vár.
Telefonról: a BLUE-lista alján látszik, melyik verzió fut a gépen, és a **Frissítés most** gomb nem vár a csendes percekre,
csak a futó munkára (kikapcsolt automatikus frissítésnél is). A `.deb` és a macOS-es app itt is a gépnél telepíthető.
Kézzel: **Súgó → Frissítések keresése…** (a menüsort az **Alt** billentyű mutatja).

| Telepítés módja | Hogyan frissül |
|---|---|
| Windows `.exe` | Magától, kattintás nélkül. |
| Linux AppImage | Magától, kattintás nélkül. |
| Linux `.deb` | Letölti; a **Telepítés** gombra a rendszer jelszóablaka jön, utána újraindítható. Ha nem sikerül, a telepítő parancs (`sudo apt install …`) kimásolható. |
| macOS | Aláírás nélkül nem tud magától frissülni: a **Letöltés** gomb a géphez illő `.dmg`-t tölti le a böngészőben. Lépj ki az appból, nyisd meg a fájlt, húzd a Hasznót az Alkalmazások mappába, és válaszd a Cserét. |

## Biztonság és adatok

Az app csak egy vékony ablak: **minden üzleti logika és adat a Haszno szerverén** marad, az app nem tárol
jelszót, kulcsot vagy rendelési adatot. Csak a haszno.com oldalait nyitja meg, minden más link a böngésződben
nyílik. Az értesítésekhez csak számokat jegyez meg a gépeden: a fiók és a bolt azonosítóját,
az utoljára látott tételek sorszámát, a már jelzett kifizetetlen időszakot, és hogy a csendes órák alatt miből mennyi jött. A közvetlenül nyomtatott címke ideiglenes
fájlját egy perc múlva törli (ha a címke megnyílt, vagy közben kiléptél, egy nap után, indításkor). Az oldal elszigetelve
fut (`contextIsolation`, `sandbox`, nincs Node-hozzáférés).

**Hiba jelentése:** csak a **Küldés** gombra megy el bármi, és magától nem küldi újra: ha elveszett a válasz, szól, hogy előbb nézd meg az Üzenetekben. Elmegy a fiókoddal és az e-mail-címeddel együtt a szöveged és az app adatai (verziók, rendszer,
kapcsolat, a főbb beállítások, a nyomtató neve, a megnyitott oldal neve, a címének többi része nélkül). Kulcs, jelszó, e-mail-cím, hálózati cím, a gép és a felhasználó
neve az app adataiból kimarad, és a szövegedből is elrejti, ami kulcsnak vagy jelszónak látszik. A képet a Haszno ablakáról az app nem küldi el: csak akkor készül, ha
kéred, és te mented el.

**A beállítások fájlja** olvasható JSON, a saját szövegeiddel (célok, receptek, feladatok): csak annak add oda, akinek megmutatnád. Kulcs, jelszó, belépés, BLUE jegyzetei,
engedélyei, a nyomtatód neve és a beszélgetések nincsenek benne. Ha a szövegeidben e-mail-cím, telefonszám, lakcím vagy felhasználónevet tartalmazó útvonal van, mentés előtt
felsorolja, hol, és te döntöd el, hogy ezeket elrejti, vagy az egész tételt kihagyja. Neveket nem ismer fel. Betöltéskor az app úgy kezeli, mint egy idegen fájlját: amit nem ismer, eldobja, BLUE szintjét és kapcsolóit nem emeli és nem is csökkenti (ha a fájlban más szint volt, a lista kiírja), a belépést csak szigoríthatja, az automatikus frissítést nem
kapcsolhatja ki, és béta csatornára sem válthat, a
meglévő receptjeidet és feladataidat nem írja felül. A céljaid helyére csak akkor kerülnek a fájlban lévők, ha BLUE beállításaiban elfogadod őket. A betöltött recept idegen szövegnek számít, amíg át nem írod, a betöltött időzített feladat pedig bekapcsolás után is a szigorúbb szabályok szerint fut, mintha BLUE mások szövegét is látta volna.

## Fejlesztés

A [BLUE Code](https://github.com/haszno-labs/blue-code) külön tárolóban él, a `src/blue-code` mappában Git-almodulként találod. Klónozd az almodullal együtt a `git clone --recurse-submodules https://github.com/haszno-labs/hasznoapp.git` paranccsal. Ha már klónoztad, futtasd a `git submodule update --init --recursive` parancsot.

Ha újabb BLUE Code-verzióra váltasz, futtasd a `git submodule update --remote src/blue-code` parancsot, majd a `git add src/blue-code` után az app tárolójában rögzítsd az új hivatkozást egy commitban.

```bash
pnpm install
pnpm start          # fejlesztői indítás
pnpm typecheck
pnpm test
pnpm dist:linux     # helyi .deb + AppImage a release/ mappába
```

- `HASZNO_URL=http://localhost:5173/app pnpm start` — másik szerver (pl. helyi fejlesztői környezet).
- `HASZNO_TIMING=1` — indulási időmérés a konzolra.
- `HASZNO_UPDATE_PREVIEW=available|downloading|downloaded|installing|deb|uptodate|error` — a frissítő kártya kipróbálása.

## Új verzió kiadása

**Csak a verziószámot kell emelni.** Minden más automatikus:

1. A `package.json`-ban emeld a `version` mezőt (pl. `0.2.0` → `0.2.1`), és mergeld a `main`-be (PR-en át).
2. A **Release** workflow (`.github/workflows/release.yml`) észreveszi, hogy ehhez a verzióhoz még nincs kiadás, és:
   - piszkozatot nyit `vX.Y.Z` néven, automatikus változáslistával;
   - lefuttatja a teszteket, majd párhuzamosan megépíti a **Windows `.exe`** és a **Linux `.deb` + AppImage** csomagot;
   - ha mindkettő sikerült, közzéteszi a kiadást. A futó appok ettől kezdve egy órán belül letöltik.
3. A **macOS** csomagot a **Release macOS** workflow teszi hozzá, amint a GitHub ad hozzá Mac-gépet; addig a Mac-letöltés
   az előző verziót adja. Béta verzióból nem készül macOS csomag,
   és a fokozatos kiadás a Macre nem érvényes.
   **A kiadással nem várunk a Macre:** a `main`-be olvasztáshoz elég, ha a CI Linuxon és Windowson zöld. A Mac-csomag előtt
   a saját tesztje úgyis lefut. Ha viszont a Mac-teszt lefutott és elbukott, az valódi hiba, javítani kell.
4. Ha a Windows vagy a Linux elbukik, a kiadás piszkozat marad, így senki nem kap félkész frissítést. Az elbukott vagy
   elakadt részt a **Release retry** workflow magától újraindítja, legfeljebb kétszer.

Kézi `vX.Y.Z` tag és kézi indítás (Actions → Release → Run workflow) is működik. Ugyanaz a verzió soha nem jelenik meg kétszer.
A `-beta.1` végű verziók előzetes kiadásként jelennek meg: csak azok kapják meg, akik a
**Beállítások → Frissítési csatorna → Béta** opciót választották.

**Fokozatos kiadás:** Actions → Release → Run workflow, `rollout` = pl. `10`. Ekkor a felhasználók ~10%-a kapja meg
az új verziót (gépenként állandó sorsolással). Bővítés később: Actions → **Rollout** → tag + új százalék (`100` = mindenki).

## A haszno.com kiadása az appból

**Súgó → Kiadás…**: mi van most élesben, mi vár kiadásra, mikor jön a következő automatikus kiadás, és egy gomb, amely
azonnal elindítja. Csak azon a gépen látszik, amelyik a haszno.com-ot kiadja (`~/.local/share/haszno-release`); ugyanazt a
szolgáltatást indítja, mint az időzítő, ezért minden ellenőrzés lefut, és két kiadás nem futhat egyszerre.

---

A frissítő (`src/updater`) a [stablyai/orca](https://github.com/stablyai/orca) projektből lett átvéve (MIT licenc).
