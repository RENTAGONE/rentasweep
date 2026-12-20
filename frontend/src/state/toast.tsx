import { createContext, useCallback, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "../ui/Icon.tsx";

type Kind = "success" | "error" | "info";
interface Toast { id: number; kind: Kind; text: string }
interface Api { push: (kind: Kind, text: string) => void }
const Ctx = createContext<Api>({ push: () => {} });

/** Toasts report CONFIRMED outcomes only. Pending or queued states live in the workflow itself. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const next = useRef(1);
  const push = useCallback((kind: Kind, text: string) => {
    const id = next.current++;
    setItems((cur) => [...cur.filter((t) => t.text !== text).slice(-2), { id, kind, text }]);
    window.setTimeout(() => setItems((cur) => cur.filter((t) => t.id !== id)), kind === "error" ? 9000 : 5000);
  }, []);
  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div className="toasts" role="status" aria-live="polite" aria-atomic="false">
        {items.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <Icon name={t.kind === "error" ? "alert" : t.kind === "success" ? "check" : "info"} />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
export const useToast = () => useContext(Ctx);
