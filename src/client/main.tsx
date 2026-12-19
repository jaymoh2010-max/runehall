import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/cinzel/latin-600.css";
import "@fontsource/cinzel/latin-700.css";
import "@fontsource/source-sans-3/latin-400.css";
import "@fontsource/source-sans-3/latin-500.css";
import "@fontsource/source-sans-3/latin-600.css";
import "@fontsource/source-sans-3/latin-700.css";
import { applyDisplayPreferences } from "./displayPreferences";
import { registerServiceWorker } from "./pwa";
import "./styles.layers.css";
import App from "./App";

applyDisplayPreferences();
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
registerServiceWorker();
