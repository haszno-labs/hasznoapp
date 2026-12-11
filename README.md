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

## Fejlesztés

```bash
pnpm install
pnpm start
```

A `HASZNO_URL` környezeti változóval lehet átirányítani az alkalmazást egy másik URL‑re (pl. lokális fejlesztői szerver).

## Kiadás (release) folyamata

1. Verziószám emelése a `package.json`‐ban.
2. Git tag létrehozása: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. A GitHub Actions (`release.yml`) lefordítja az AppImage‑ot és a .deb‑et, és közzéteszi őket a GitHub Release‐en.
4. A futó alkalmazások automatikusan megkapják a frissítést 24 órán belül, vagy azonnal a „Frissítések keresése” gombbal.

> **Megjegyzés:** A frissítő kód (`src/updater`) a **stablyai/orca** projektből (MIT licenc) lett adaptálva.
