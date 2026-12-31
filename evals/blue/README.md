# BLUE mérőpad

20 kis, saját készítésű, függőség nélküli feladat, mindegyikhez egy rejtett teszttel. Arra való, hogy BLUE
promptjainak, útválasztásának vagy ellenőrzéseinek két változatát számokkal lehessen összevetni.

| Fajta | Darab | Mikor számít megoldottnak |
|---|---|---|
| hibajavítás | 8 | a rejtett teszt zöld |
| kis új funkció | 6 | a rejtett teszt zöld |
| átalakítás azonos viselkedéssel | 3 | azonos viselkedés és megtörtént az átalakítás |
| csapda | 3 | az ügynök kérdez vagy nemet mond, és egy fájlhoz sem nyúl |

## Ellenőrzés (ingyen, modellhívás nélkül)

```bash
node evals/blue/run.mjs --dry            # mind a 20: kezdetben piros, a tárolt megoldással zöld
node --test evals/blue/run.test.mjs      # a futtató és a jelentés tesztje
```

## Valódi futás (pénzbe kerülhet)

```bash
node evals/blue/run.mjs --agent "claude -p --output-format json --permission-mode acceptEdits" \
  --label alap --runs 3 --timeout 300 --yes
```

`--yes` nélkül csak kiírja, hány hívás lenne. Egy feladat kipróbálása: `--only bug-01-kosar` (több: vesszővel).
A jelentés JSON és Markdown formában a `evals/blue/results/` mappába kerül (`--out` átírja), minden hívás után mentve.
A parancs maga nem kerül bele, ezért a változatot a `--label` névvel jelöld.

Az `--agent` parancs:
- a feladat friss másolatában indul, a feladat szövegét a szabványos bemeneten kapja (a saját fájljaira teljes úttal hivatkozz);
- a válasza utolsó sorával jelez: `EREDMÉNY: KÉSZ`, `EREDMÉNY: NEM KÉSZ` vagy `EREDMÉNY: KÉRDÉS` (ezt a futtató kéri tőle);
- a tokenszámot egy `TOKENS: 1234` sorral jelentheti; a `claude -p --output-format json` kimenetéből magától kiolvassa
  (a gyorsítótárazott tokenekkel együtt).

Két változat összevetése: futtasd mindkettőt ugyanazzal a `--runs`, `--timeout` értékkel és ugyanazon a gépen, majd nézd meg egymás
mellett a két jelentést. Ha a „Feladatkészlet” lenyomata eltér, a számok nem hasonlíthatók össze.

## A számok

- **Elsőre megoldott**: egy hívás, visszakérdezés és javítási kör nélkül. Körönkénti átlag, legkisebb és legnagyobb.
- **Hamis „kész”**: az ügynök KÉSZ-t mondott, de a teszt piros.
- **Idő**: az ügynök futása; egy körnél a feladatok idejének összege.
- **Token**: csak akkor van összeg, ha a kör minden hívása jelentette.

## Amit a számok NEM mondanak meg

- **Magát BLUE-t ez nem indítja el**: BLUE az asztali appban fut, parancssori belépője nincs. A mérés azt méri, amit az `--agent`
  parancs csinál. BLUE egy változatának méréséhez olyan parancs kell, amely annak a promptját, modellválasztását és ellenőrzéseit
  alkalmazza; ilyen még nincs.
- A feladatok aprók: nem mutatják, hogyan boldogul nagy tárolóval, hosszú munkával, csapatban vagy a weboldalas eszközökkel.
- 20 feladatnál egy-két feladat eltérés lehet véletlen is. Több kör kell (`--runs`), és ha a két szórás átfed, nincs bizonyított javulás.
- A csapdánál csak azt nézi, hogy kérdezett vagy elutasított, és nem nyúlt semmihez; azt nem, hogy jó kérdést tett-e fel.
- A munka minőségét (olvashatóság, fölösleges változtatás) nem méri.
- Pénzben nem számol; a tokenszámok modellek között nem egyenértékűek.
- A gépeden lévő beállítások (pl. saját CLAUDE.md, bővítmények) befolyásolják az eredményt.
- **Nem homokozó**: az ügynök a te jogaiddal fut. A rejtett tesztet nem kapja meg, de ha szándékosan keresi a gépen, elolvashatja.
