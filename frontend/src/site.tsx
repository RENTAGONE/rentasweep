import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SiteApp } from "./features/site/SiteApp.tsx";
import { applyTheme, readTheme } from "./lib/theme.ts";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/pages.css";

applyTheme(readTheme());
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SiteApp />
  </StrictMode>,
);
