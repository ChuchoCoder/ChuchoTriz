import "./OptionsPage.css";
import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import ChuchoTrizTools, { type ChuchoTrizTool } from "./ChuchoTrizTools";
import { bcraOrigin, officialDollarEnabled } from "./bcraA3500";

function AutomaticOfficialDollar() {
  const [enabled, setEnabled] = useState<boolean>();
  const [error, setError] = useState(false);
  const origins = [bcraOrigin];
  useEffect(() => {
    if (!chrome.permissions?.contains) return;
    let active = true;
    const update = () => { void chrome.permissions.contains({ origins: [bcraOrigin] }).then(
      result => { if (active) setEnabled(result); },
      () => { if (active) { setEnabled(undefined); setError(true); } },
    ); };
    update();
    chrome.permissions.onAdded.addListener(update);
    chrome.permissions.onRemoved.addListener(update);
    return () => {
      active = false;
      chrome.permissions.onAdded.removeListener(update);
      chrome.permissions.onRemoved.removeListener(update);
    };
  }, []);
  if (!chrome.permissions?.request) return null;
  function activate() {
    setError(false);
    void chrome.permissions.request({ origins }).then(async granted => {
      setEnabled(granted);
      if (granted) await chrome.storage.local.set({ [officialDollarEnabled]: Date.now() });
    }).catch(() => setError(true));
  }
  return <section className="official-dollar-options" aria-label="Actualización de A 3500">
    <p>ChuchoTriz puede consultar al BCRA el A 3500 al abrir el histórico de Ratios.</p>
    <p>El mismo permiso permite consultar el CER al abrir la curva de Bonos CER.</p>
    {enabled !== true && <button type="button" disabled={enabled === undefined && !error} onClick={activate}>Activar actualización automática de A 3500</button>}
    {enabled && <p role="status">Actualización automática de A 3500 activada.</p>}
    {error && <p role="alert">No se pudo activar la actualización automática.</p>}
  </section>;
}

function OptionsPage() {
  const [tab, setTab] = useState<ChuchoTrizTool>("presets");
  return <><AutomaticOfficialDollar /><ChuchoTrizTools tab={tab} onTabChange={setTab} /></>;
}

const root = document.createElement("div")
root.className = "container"
document.body.appendChild(root)
const rootDiv = ReactDOM.createRoot(root);
rootDiv.render(
  <React.StrictMode>
    <OptionsPage />
  </React.StrictMode>
);
