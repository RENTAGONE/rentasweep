import { useEffect, useRef, useState } from "react";
import { Link, appHref, siteHref, useRouter } from "../../router.tsx";
import { approveDevice, ownerLogin, requestCode, signup, verifyCode } from "../../api/endpoints.ts";
import { Banner, Button, CopyButton, ErrorBanner, TextField } from "../../ui/kit.tsx";
import { useSession } from "../../state/session.tsx";
import { safeReturnPath } from "../../lib/safeUrl.ts";
import { ApiError, describeError } from "../../lib/errors.ts";

// In-memory only: the email carried from sign-in to code entry. Never stored; OTPs are never kept.
let pendingEmail = "";

const RETURN_PREFIXES = ["/workspace", "/device"] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function goToWorkspace(raw: string | null) {
  const dest = safeReturnPath(raw, RETURN_PREFIXES, appHref("/overview"));
  window.location.assign(dest === "/workspace" ? appHref("/overview") : dest);
}

function AuthCard({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div>
          <h1>{title}</h1>
          {intro ? <p className="secondary" style={{ marginTop: 6 }}>{intro}</p> : null}
        </div>
        {children}
      </div>
    </div>
  );
}

function SignedInNotice() {
  const { me } = useSession();
  return (
    <AuthCard title="You are signed in">
      <p className="secondary wrap-any">Signed in as {me?.email}.</p>
      <div className="row">
        <a className="btn btn-primary" href={appHref("/overview")}>Open workspace</a>
        <Link to="/logout" className="btn">Sign out</Link>
      </div>
    </AuthCard>
  );
}

export function Login() {
  const { status, config } = useSession();
  const { navigate, loc } = useRouter();
  const [email, setEmail] = useState(pendingEmail);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPass, setOwnerPass] = useState("");
  const [ownerCode, setOwnerCode] = useState("");
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [ownerErr, setOwnerErr] = useState<unknown>(null);
  if (status === "authed") return <SignedInNotice />;
  const disabled = config?.email_auth_enabled === false;
  const ret = loc.search.get("return") || loc.search.get("next");
  const ownerSubmit = async () => {
    if (ownerBusy) return;
    if (!EMAIL_RE.test(ownerEmail.trim().toLowerCase()) || (!ownerPass.trim() && !ownerCode.trim())) {
      setOwnerErr(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Enter the owner email and a password or 6-digit code." }));
      return;
    }
    setOwnerErr(null);
    setOwnerBusy(true);
    try {
      await ownerLogin({ email: ownerEmail.trim().toLowerCase(), password: ownerPass.trim() || undefined, code: ownerCode.trim() || undefined });
      window.location.assign("/hq");
    } catch (e) {
      setOwnerErr(e);
    } finally {
      setOwnerBusy(false);
    }
  };
  const submit = async () => {
    if (busy) return;
    const value = email.trim().toLowerCase();
    if (!EMAIL_RE.test(value)) {
      setErr("Enter a valid email address.");
      return;
    }
    setErr("");
    setError(null);
    setBusy(true);
    try {
      await requestCode(value);
      pendingEmail = value;
      navigate("/verify" + (ret ? `?return=${encodeURIComponent(ret)}` : ""));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="Log in" intro="We email you a one-time code. RentaSweep accounts do not use passwords.">
      {disabled ? <Banner tone="warning" title="Email sign-in is unavailable">Sign-in by email is turned off right now. Try again later.</Banner> : null}
      <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <TextField label="Email" type="email" required value={email} onChange={setEmail} autoComplete="email" inputMode="email" error={err} disabled={disabled} />
        {error ? <ErrorBanner error={error} /> : null}
        <Button variant="primary" size="lg" type="submit" loading={busy} disabled={disabled}>{busy ? "Requesting code" : "Email me a code"}</Button>
      </form>
      <p className="small secondary">No account yet? <Link to="/signup">Create one</Link>.</p>
      <details className="stack-sm">
        <summary className="small">Owner sign-in with password or authenticator</summary>
        <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void ownerSubmit(); }}>
          <TextField label="Owner email" type="email" value={ownerEmail} onChange={setOwnerEmail} autoComplete="username" inputMode="email" />
          <TextField label="Owner password" type="password" value={ownerPass} onChange={setOwnerPass} autoComplete="current-password" />
          <TextField label="Authenticator code (optional)" value={ownerCode} onChange={(v) => setOwnerCode(v.replace(/[^\d]/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} help="Use a password, a 6-digit code, or both." />
          {ownerErr ? <ErrorBanner error={ownerErr} /> : null}
          <Button type="submit" loading={ownerBusy}>{ownerBusy ? "Checking owner sign-in" : "Sign in to Owner HQ"}</Button>
          <p className="small muted">First time? Sign in above with the owner email, open <code>/hq</code>, then set a password and authenticator in the Security tab.</p>
        </form>
      </details>
    </AuthCard>
  );
}

export function Verify() {
  const { status, markSignedIn } = useSession();
  const { loc } = useRouter();
  const magic = loc.search.get("magic") || loc.search.get("token") || "";
  const magicEmail = loc.search.get("email") || "";
  const [email, setEmail] = useState(pendingEmail || magicEmail);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(Boolean(magic));
  const [resending, setResending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState<unknown>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const magicRan = useRef(false);
  useEffect(() => {
    if (pendingEmail || magicEmail) codeRef.current?.focus();
  }, [magicEmail]);
  // Email magic links land here as /verify?magic=...&email=.... Process the
  // token once, remove it from the address bar, then sign in and redirect.
  useEffect(() => {
    if (!magic || magicRan.current || status === "loading") return;
    magicRan.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    setBusy(true);
    setError(null);
    verifyCode({ magic, email: magicEmail || undefined })
      .then(async () => {
        pendingEmail = "";
        setCode("");
        await markSignedIn();
        goToWorkspace(loc.search.get("return"));
      })
      .catch((err) => setError(err))
      .finally(() => setBusy(false));
  }, [magic, magicEmail, status, markSignedIn]);
  if (status === "authed") return <SignedInNotice />;
  const submit = async () => {
    if (busy) return;
    const e = email.trim().toLowerCase();
    const c = code.replace(/\s+/g, "");
    if (!EMAIL_RE.test(e) || !/^\d{4,10}$/.test(c)) {
      setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Enter your email and the numeric code from the email." }));
      return;
    }
    setError(null);
    setNotice("");
    setBusy(true);
    try {
      await verifyCode({ email: e, code: c });
      pendingEmail = "";
      setCode("");
      await markSignedIn();
      goToWorkspace(loc.search.get("return"));
    } catch (err) {
      setError(err);
      setCode("");
    } finally {
      setBusy(false);
    }
  };
  const resend = async () => {
    if (resending) return;
    const e = email.trim().toLowerCase();
    if (!EMAIL_RE.test(e)) {
      setNotice("");
      setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Enter the email address for your account before requesting a new code." }));
      return;
    }
    setResending(true);
    setError(null);
    try {
      await requestCode(e);
      pendingEmail = e;
      // The API confirms it accepted the request, not that an email was delivered.
      setNotice("Request accepted. If that address can sign in, a new code is on its way.");
    } catch (err) {
      setError(err);
    } finally {
      setResending(false);
    }
  };
  const view = error ? describeError(error) : null;
  // Wrong code, expired code and unknown account look the same, so the screen does not reveal which accounts exist.
  const generic = error instanceof ApiError && ["unauthenticated", "forbidden", "not_found"].includes(error.kind);
  return (
    <AuthCard title="Enter your code" intro="Type the one-time code from the email we sent. Codes expire, so use the newest one.">
      <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <TextField label="Email" type="email" required value={email} onChange={setEmail} autoComplete="email" inputMode="email" />
        <TextField label="One-time code" required value={code} onChange={(v) => setCode(v.replace(/[^\d\s]/g, ""))} inputRef={codeRef} autoComplete="one-time-code" inputMode="numeric" inputClassName="otp" maxLength={12} />
        {error ? (
          <Banner tone="critical" title={generic ? "That code did not work" : view?.title}>
            {generic ? "The code or email is wrong, or the code has expired. Request a new one and try again." : view?.message}
          </Banner>
        ) : null}
        {notice ? <Banner tone="info">{notice}</Banner> : null}
        <Button variant="primary" size="lg" type="submit" loading={busy}>{busy ? "Checking code" : "Sign in"}</Button>
      </form>
      <div className="row">
        <Button variant="ghost" loading={resending} onClick={() => void resend()}>Send a new code</Button>
        <Link to="/login" className="btn btn-ghost">Use a different email</Link>
      </div>
    </AuthCard>
  );
}

export function Signup() {
  const { status, config } = useSession();
  const { navigate, loc } = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [ref, setRef] = useState((loc.search.get("ref") || "").slice(0, 40));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [existing, setExisting] = useState(false);
  if (status === "authed") return <SignedInNotice />;
  const emailOff = config?.email_auth_enabled === false;
  const closed = config?.feature_flags?.PUBLIC_SIGNUP_ENABLED === false || emailOff;
  const submit = async () => {
    if (busy) return;
    const value = email.trim().toLowerCase();
    if (!EMAIL_RE.test(value)) {
      setErr("Enter a valid email address.");
      return;
    }
    setErr("");
    setError(null);
    setExisting(false);
    setBusy(true);
    try {
      const res = await signup(value, name.trim(), ref.trim());
      if (res.existing) {
        setExisting(true);
        return;
      }
      if (res.verification_required) {
        pendingEmail = value;
        navigate("/verify");
        return;
      }
      window.location.assign(appHref("/overview"));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="Create your account" intro="Use your email. We sign you in with one-time codes, so there is no password to set.">
      {closed ? <Banner tone="warning" title="Signup is unavailable right now">{emailOff ? "Account creation needs email verification, and email delivery is not configured on this deployment." : "New accounts are not being accepted at the moment."}</Banner> : null}
      <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <TextField label="Email" type="email" required value={email} onChange={setEmail} autoComplete="email" inputMode="email" error={err} disabled={closed} />
        <TextField label="Name" value={name} onChange={setName} autoComplete="name" maxLength={80} disabled={closed} />
        <TextField label="Referral code" value={ref} onChange={setRef} maxLength={40} disabled={closed} />
        {existing ? (
          <Banner tone="info" title="That email already has an account">
            <div className="banner-actions"><Link to="/login" className="btn btn-primary">Log in instead</Link></div>
          </Banner>
        ) : null}
        {error ? <ErrorBanner error={error} /> : null}
        <Button variant="primary" size="lg" type="submit" loading={busy} disabled={closed}>{busy ? "Creating account" : "Create account"}</Button>
      </form>
      <p className="small secondary">Already have an account? <Link to="/login">Log in</Link>. See the <Link to="/terms">terms</Link> and <Link to="/privacy">privacy policy</Link>.</p>
    </AuthCard>
  );
}

export function Device() {
  const { status } = useSession();
  const { loc } = useRouter();
  const [code, setCode] = useState((loc.search.get("code") || "").toUpperCase().slice(0, 16));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (status === "loading") return <AuthCard title="Approve a device"><p className="secondary">Checking your session.</p></AuthCard>;
  if (status !== "authed") {
    const back = `/device${code ? `?code=${encodeURIComponent(code)}` : ""}`;
    return (
      <AuthCard title="Approve a device" intro="Sign in first, then approve the code shown in your terminal.">
        <Link to={`/login?return=${encodeURIComponent(back)}`} className="btn btn-primary btn-lg">Log in</Link>
        <p className="small muted">After signing in you will return to this page with your code.</p>
      </AuthCard>
    );
  }
  const submit = async () => {
    if (busy) return;
    const value = code.trim().toUpperCase();
    if (!/^RS-[A-Z0-9]{4,12}$/.test(value)) {
      setError(new ApiError({ status: 400, code: "INVALID_INPUT", message: "Enter the code from your terminal, for example RS-ABCD." }));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await approveDevice(value);
      // Trusted only when the server says approved.
      if (res.approved === true) setDone(true);
      else setError(new ApiError({ status: 200, code: "MALFORMED", message: "" }));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="Approve a device" intro="Run rentasweep login in your terminal, then enter the code it prints.">
      {done ? (
        <Banner tone="success" title="Device approved">The server confirmed the approval. Return to your terminal to finish signing in.</Banner>
      ) : (
        <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <TextField label="Device code" required value={code} onChange={(v) => setCode(v.toUpperCase())} placeholder="RS-ABCD" autoComplete="off" maxLength={16} help="Only approve a code you started yourself." />
          {error ? <ErrorBanner error={error} /> : null}
          <Button variant="primary" size="lg" type="submit" loading={busy}>{busy ? "Approving" : "Approve device"}</Button>
        </form>
      )}
      <div className="stack-sm">
        <span className="small muted">Pair from your terminal</span>
        <div className="row">
          <code className="wrap-any">rentasweep pair {code || "CODE"}</code>
          {code ? <CopyButton text={`rentasweep pair ${code}`} label="Copy command" /> : null}
        </div>
        <p className="small muted">Default server: <code>https://rentasweep.re-edge.workers.dev</code>. Older CLI versions may need <code>--api https://rentasweep.re-edge.workers.dev</code>.</p>
      </div>
      <a className="btn" href={appHref("/overview")}>Open workspace</a>
    </AuthCard>
  );
}

export function Logout() {
  const { signOut, status } = useSession();
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || status === "loading") return;
    ran.current = true;
    if (status === "anon") {
      setState("done");
      return;
    }
    void signOut().then((ok) => setState(ok ? "done" : "failed"));
  }, [status, signOut]);
  return (
    <AuthCard title="Sign out">
      {state === "working" ? <p className="secondary" role="status">Signing out.</p> : null}
      {state === "done" ? (
        <>
          <Banner tone="success" title="You are signed out">The server ended this session.</Banner>
          <Link to="/" className="btn">Back to home</Link>
        </>
      ) : null}
      {state === "failed" ? (
        <Banner tone="critical" title="We could not confirm sign-out" actions={<Button onClick={() => { ran.current = false; setState("working"); void signOut().then((ok) => setState(ok ? "done" : "failed")); }}>Try again</Button>}>
          The request did not reach the server, so your session may still be active.
        </Banner>
      ) : null}
    </AuthCard>
  );
}

export { siteHref };
