import "./OptionsPage.css";
import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import ChuchoTrizTools, { type ChuchoTrizTool } from "./ChuchoTrizTools";
import { cocosMatrizOrigin, inflationPermissionGranted } from "./matrizHost";

function OptionsPage() {
  const [tab, setTab] = useState<ChuchoTrizTool>("presets");
  return <ChuchoTrizTools tab={tab} onTabChange={setTab} />;
}

const inflationPermissions = { origins: ["https://www.bcra.gob.ar/*", "https://www.indec.gob.ar/*"] };

function InflationSourceAccess() {
  const [status, setStatus] = useState<"checking" | "ready" | "requesting" | "dismissed" | "failed" | "granted">("checking");
  useEffect(() => {
    let active = true;
    void chrome.permissions.contains(inflationPermissions).then(
      granted => { if (active) setStatus(granted ? "granted" : "ready"); },
      () => { if (active) setStatus("ready"); },
    );
    return () => { active = false; };
  }, []);

  const authorize = () => {
    setStatus("requesting");
    void chrome.permissions.request(inflationPermissions).then(
      granted => setStatus(granted ? "granted" : "dismissed"),
      () => setStatus("failed"),
    );
  };
  const returnToMatriz = async () => {
    try {
      const tab = await chrome.tabs.getCurrent();
      if (tab?.openerTabId !== undefined) {
        await chrome.tabs.update(tab.openerTabId, { active: true });
        void chrome.tabs.sendMessage(tab.openerTabId, { type: inflationPermissionGranted }, { frameId: 0 }).catch(() => undefined);
        return;
      }
    } catch { /* The original tab may have been closed. */ }
    location.assign(cocosMatrizOrigin + "/principal/favoritos?chuchotriz=curva");
  };
  const requesting = status === "requesting";
  const retry = status === "dismissed" || status === "failed";
  const granted = status === "granted";
  return <main className="ct-inflation-access">
    <header>
      <h1>{granted ? "Fuentes autorizadas" : "Autorizá las fuentes de Inflación implícita"}</h1>
      {!granted && <p>Una sola vez. Chrome te pide acceso a los sitios del <strong>BCRA</strong> y del <strong>INDEC</strong> para que ChuchoTriz pueda actualizar el CER, el IPC y el REM.</p>}
    </header>
    {granted ? <div className="ct-inflation-access-result">
      <p role="status"><strong aria-hidden="true">✓ </strong>Los datos se cargarán al volver a Matriz.</p>
      <button type="button" onClick={() => { void returnToMatriz(); }}>Volver a Matriz</button>
    </div> : <>
      <ol className="ct-inflation-access-steps">
        <li aria-current={requesting ? undefined : "step"}>
          <strong>Abrí el aviso de Chrome</strong>
          <button type="button" disabled={requesting || status === "checking"} onClick={authorize}>
            {requesting ? "Esperando tu respuesta" : retry ? "Volver a mostrar el aviso" : "Mostrar aviso de Chrome"}
          </button>
        </li>
        <li aria-current={requesting ? "step" : undefined}>
          <strong>Confirmá el permiso</strong>
          <p>En el aviso de Chrome, elegí <strong className="ct-inflation-access-key">Permitir</strong> (<span lang="en">Allow</span> si Chrome está en inglés).</p>
        </li>
      </ol>
      <p className="ct-inflation-access-feedback" role="status">
        {requesting && "Completá el paso 2 en el aviso del navegador para continuar."}
        {status === "dismissed" && "El permiso sigue pendiente. Volvé a mostrar el aviso cuando quieras habilitar el gráfico."}
        {status === "failed" && "Chrome no pudo abrir el aviso. Volvé a intentarlo desde esta pestaña."}
      </p>
    </>}
  </main>;
}

const root = document.createElement("div")
root.className = "container"
document.body.appendChild(root)
const rootDiv = ReactDOM.createRoot(root);
const authorizingInflation = new URLSearchParams(location.search).get("inflation-sources") === "1";
if (authorizingInflation) document.title = "Autorizar fuentes · ChuchoTriz";
rootDiv.render(
  <React.StrictMode>
    {authorizingInflation ? <InflationSourceAccess /> : <OptionsPage />}
  </React.StrictMode>
);
