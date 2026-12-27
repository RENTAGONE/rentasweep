import { useEffect } from "react";
import { APP_BASE, Link, RouterProvider, useRouter } from "../../router.tsx";
import { SessionProvider } from "../../state/session.tsx";
import { ToastProvider } from "../../state/toast.tsx";
import { AppShell } from "./AppShell.tsx";
import { Overview } from "./Overview.tsx";
import { Discovery } from "./Discovery.tsx";
import { Connections } from "./Connections.tsx";
import { Leads } from "./Leads.tsx";
import { Audits } from "./Audits.tsx";
import { ProofCards } from "./ProofCards.tsx";
import { Tools } from "./Tools.tsx";
import { Agency } from "./Agency.tsx";
import { Account } from "./Account.tsx";
import { Billing } from "./Billing.tsx";
import { Settings } from "./Settings.tsx";

const TITLES: Record<string, string> = {
  "/overview": "Overview", "/discovery": "Discovery", "/leads": "Leads", "/audits": "Audits",
  "/proof-cards": "Proof Cards", "/tools": "Tools", "/connections": "Connections",
  "/agency": "Agency", "/billing": "Billing", "/account": "Account", "/settings": "Settings",
};

function titleFor(path: string): string {
  if (/^\/leads\/\d+$/.test(path)) return "Lead";
  return TITLES[path] || "Workspace";
}

function Routes() {
  const { loc, navigate } = useRouter();
  useEffect(() => {
    if (loc.path === "/") navigate("/overview", { replace: true });
  }, [loc.path, navigate]);
  const unknown = !(loc.path in TITLES) && loc.path !== "/" && !/^\/leads(\/\d+)?$/.test(loc.path);
  // An unknown workspace address goes to the public front page instead of an
  // inline 404 or a redirect back into the workspace.
  useEffect(() => {
    if (unknown) window.location.replace("/");
  }, [unknown]);
  useEffect(() => {
    document.title = `${titleFor(loc.path)} | RentaSweep`;
  }, [loc.path]);
  if (loc.path === "/leads" || /^\/leads\/\d+$/.test(loc.path)) return <Leads />;
  switch (loc.path) {
    case "/overview": return <Overview />;
    case "/discovery": return <Discovery />;
    case "/audits": return <Audits />;
    case "/proof-cards": return <ProofCards />;
    case "/tools": return <Tools />;
    case "/connections": return <Connections />;
    case "/agency": return <Agency />;
    case "/billing": return <Billing />;
    case "/account": return <Account />;
    case "/settings": return <Settings />;
    case "/": return null;
    default:
      return null;
  }
}

export function WorkspaceApp() {
  return (
    <RouterProvider base={APP_BASE}>
      <SessionProvider>
        <ToastProvider>
          <AppShell>
            <Routes />
          </AppShell>
        </ToastProvider>
      </SessionProvider>
    </RouterProvider>
  );
}
