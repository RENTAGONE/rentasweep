import { useEffect } from "react";
import { APP_BASE, Link, RouterProvider, useRouter } from "../../router.tsx";
import { SessionProvider } from "../../state/session.tsx";
import { ToastProvider } from "../../state/toast.tsx";
import { AppShell } from "./AppShell.tsx";
import { Overview } from "./Overview.tsx";
import { Discovery } from "./Discovery.tsx";
import { Connections } from "./Connections.tsx";
import { Leads } from "./Leads.tsx";
import { Tools } from "./Tools.tsx";
import { Agency } from "./Agency.tsx";
import { Account } from "./Account.tsx";

const TITLES: Record<string, string> = { "/overview": "Overview", "/discovery": "Discovery", "/leads": "Leads", "/tools": "Tools", "/connections": "Connections", "/agency": "Agency", "/account": "Account" };

function Routes() {
  const { loc, navigate } = useRouter();
  useEffect(() => {
    if (loc.path === "/") navigate("/overview", { replace: true });
  }, [loc.path, navigate]);
  useEffect(() => {
    document.title = `${TITLES[loc.path] || "Workspace"} | RentaSweep`;
  }, [loc.path]);
  switch (loc.path) {
    case "/overview": return <Overview />;
    case "/discovery": return <Discovery />;
    case "/leads": return <Leads />;
    case "/tools": return <Tools />;
    case "/connections": return <Connections />;
    case "/agency": return <Agency />;
    case "/account": return <Account />;
    case "/": return null;
    default:
      return (
        <div className="page">
          <h1>Page not found</h1>
          <p className="secondary">That workspace page does not exist.</p>
          <div><Link to="/overview" className="btn btn-primary">Back to overview</Link></div>
        </div>
      );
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
