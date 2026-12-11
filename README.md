# Haszno

**Haszno** asztali alkalmazás – a `haszno.com/app` webalkalmazás natív ablakban, Linux‑el kezdve.

## Telepítés

### AppImage (ajánlott)
```bash
chmod +x Haszno-0.1.0-amd64.AppImage
./Haszno-0.1.0-amd64.AppImage
```

### .deb csomag
```bash
sudo apt install ./Haszno-0.1.0-amd64.deb
```

## Automatikus frissítés

Az alkalmazás a **GitHub Releases**‐ről (`haszno-labs/hasznoapp`) frissül:

- **AppImage**: a frissítés letöltése a háttérben történik, és a következő újraindításkor települ.
- **.deb**: a frissítés letöltődik, majd az alkalmazás megmutatja a telepítő parancsot (pl. `sudo apt install …`), amit manuálisan kell futtatni.

A frissítések keresése automatikusan történik (kb. 24 óránként), vagy manuálisan a **Súgó → Frissítések keresése…** menüponttal.

## A Haszno Windows‑on

### Telepítés (.nsis)

1. Töltsd le a legújabb **Haszno‑Setup‑*.exe** fájlt a [GitHub Releases](https://github.com/haszno-labs/hasznoapp/releases) oldalon.
2. Futtasd a telepítőt (egy kattintással, csak felhasználói jogokkal, asztali parancsikkal). A telepítés után a **Haszno** parancsik elérhető az asztalon.
3. Indítsd el; a Haszno a `haszno.com/app` ablakát nyitja meg natív ablakban.

> **Figyelem (SmartScreen):** A Windows telepítő jelenleg **nem tartalmaz kódaláírást**, ezért a SmartScreen figyelmeztethet (pl. „A Védett által Windows megakadályozta az ismeretlen alkalmazás futtatását”). Kattints a **További információk** hivatkozásra, majd a **Futtatás** gombra a folytatáshoz. Aláírás beszerezése után ez eltűnik.

### Frissítés

A Windows telepítő is ugyanazon a **GitHub Releases** csatornán (`haszno-labs/hasznoapp`) frissül mint a Linux csomagok: az electron‑updater háttérben letölti a frissítést és a következő indításkor telepíti, vagy manuálisan a **Súgó → Frissítések keresése…** menüponttal.

## A Haszno macOS‑on

### Telepítés (.dmg /.zip)

1. Töltsd le a legújabb **.dmg** (ajánlott) vagy **.zip** fájlt a GitHub Releases oldalon.
2. A .dmg-nél másold a Hasznot az **Alkalmazások** mappába; a .zip-nél szedd ki a tartalmát és másold az appot az Alkalmazások mappába.
3. Indítsd el a Launchpadból vagy a Finderből.

A build **Intel (x64)** és **Apple Silicon (arm64)** gépekre is készül.

### Frissítés

Mivel a macOS csomagok **nem alírtak** (nincs kódaláíró tanúsítvány, `identity: null`), a Squirrel.Mac automatikus frissítése **nem elérhető** macOS-en. Frissítéseket kézzel kell telepíteni: töltsd le az új .dmg/.zip‑et a GitHub Releases‑ról és felülírid a régi verziót az Alkalmazások mappában.

### Aláíratlan alkalmazás (Gatekeeper)

Az első indításnál a macOS blokkolhatja az alkalmazást („a fejlesztő nem ellenőrizhető”):

- A Finderben **jobb klikk a Haszno app‑ra → Megnyitás → Megnyitás** (a második klikkel az ellenőrizhetetlen fejlesztő figyelmeztetése ellenére is elindul).
- Ha ez nem segít: **Sistembeállítások → Magánszféra és biztonság**, ahol az utoljára blokkolt alkalmazás mellett megengédheted az indítást.

## Fejlesztés

```bash
pnpm install
pnpm start
```

A `HASZNO_URL` környezeti változóval lehet átirányítani az alkalmazást egy másik URL‑re (pl. lokális fejlesztői szerver).

## Kiadás (release) folyamata

1. Verziószám emelése a `package.json`‐ban.
2. Git tag létrehozása: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. A GitHub Actions (`release.yml`) egyetlen tag‑ről egyben lefordítja és közzéteszi a Linux (AppImage + .deb), a Windows (NSIS telepítő) és a macOS (.dmg + .zip) csomagokat egy közös GitHub Release‑be — minden platform ugyanazon a frissítési csatornán érhető el.
4. A futó alkalmazások automatikusan megkapják a frissítést 24 órán belül, vagy azonnal a „Frissítések keresése” gombbal (macOS‑on a frissítés kézi, lásd fent).

> **Megjegyzés:** A frissítő kód (`src/updater`) a **stablyai/orca** projektből (MIT licenc) lett adaptálva.
