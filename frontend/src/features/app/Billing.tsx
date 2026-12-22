import { Link } from "../../router.tsx";
import { PageHead } from "../../ui/kit.tsx";
import { Plan, Upgrade } from "./Account.tsx";

export function Billing() {
  return (
    <div className="page">
      <PageHead title="Billing" actions={<Link to="/account" className="btn">Account settings</Link>}>
        Your current plan, authoritative allowance and upgrade requests. A paid plan starts only after the payment is confirmed.
      </PageHead>
      <Plan />
      <Upgrade />
      <p className="small muted">Allowance and plan values come from the server. RentaSweep does not show a payment as confirmed until the owner approves it in the operations console.</p>
    </div>
  );
}
