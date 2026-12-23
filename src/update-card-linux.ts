// The update card's view of a downloaded .deb; runs inside the card page next to render() (uses its `esc`).

export const DEB_CARD_JS = `
function debCard(s,close){
  const v='Haszno v'+esc(s.version);
  if(s.installing)return '<h3>Telepítés…</h3><p>'+v+' – írd be a jelszavad a rendszer ablakában.</p>';
  if(s.installed)return close+'<h3>Frissítés telepítve</h3><p>A '+v+' az újraindítás után indul el.</p><button class="btn" data-a="install">Újraindítás most</button>';
  if(s.canInstall&&!s.installError)return close+'<h3>Frissítés kész</h3><p>A '+v+' letöltve. A telepítéshez a rendszer jelszót kér.</p><button class="btn" data-a="install">Telepítés</button>';
  return close+'<h3>Frissítés kész</h3><p>'+(s.installError?esc(s.installError):'A '+v+' letöltve.')+(s.installCommand?' Futtasd terminálban:</p><code>'+esc(s.installCommand)+'</code><button class="btn" data-a="copy">Parancs másolása</button>':' Frissítsd a rendszered csomagkezelőjével.</p>')+(s.canInstall?'<button class="btn secondary" data-a="install">Újrapróbálás</button>':'');
}`
