/* RentaScout by RENTAGONE v7.1 - owner console. */
(function () {
  "use strict";

  const el = (id) => document.getElementById(id);
  const KEY = "rentascout.admin.v71";
  let secret = sessionStorage.getItem(KEY) || "";

  function status(message, isError) {
    const node = el("admin-status");
    if (!node) return;
    node.innerHTML = message
      ? '<div class="panel" style="margin-bottom:16px;border-color:' +
        (isError ? "rgba(239,68,68,.35)" : "rgba(34,197,94,.3)") +
        '"><span class="small">' + RS.escape(message) + "</span></div>"
      : "";
  }

  async function call(action, body, method) {
    return RS.api("/api/admin/" + action, {
      method: method || (body ? "POST" : "GET"),
      body,
      adminSecret: secret,
    });
  }

  async function loadOverview() {
    if (!secret) return;
    try {
      const data = await call("overview");
      el("m-users").textContent = String(data.users || 0);
      el("m-leads").textContent = String(data.leads || 0);
      el("m-pending").textContent = String(data.pending_payments || 0);
      el("m-devices").textContent = String(data.devices || 0);
      el("m-packs").textContent = String(data.packs || 0);
      const paid = (data.plans || [])
        .filter((row) => row.plan && row.plan !== "FREE")
        .reduce((sum, row) => sum + Number(row.total || 0), 0);
      el("m-paid").textContent = String(paid);
      el("queue-count").textContent = String((data.queue || []).length);
      const rows = el("queue-rows");
      if (!(data.queue || []).length) {
        rows.innerHTML = '<tr><td colspan="5" class="dim">No pending manual payments.</td></tr>';
      } else {
        rows.innerHTML = data.queue
          .map(
            (row) =>
              "<tr><td>" + RS.escape(row.email || "") + "</td><td>" + RS.escape(row.plan_requested || "") +
              "</td><td class='mono'>" + RS.escape(row.trx_id || "") + "</td><td>" + RS.escape(row.amount || "") +
              '</td><td><button class="btn btn-sm btn-primary" data-approve="' + row.id + '">Approve</button> ' +
              '<button class="btn btn-sm btn-danger" data-reject="' + row.id + '">Reject</button></td></tr>'
          )
          .join("");
        rows.querySelectorAll("[data-approve]").forEach((node) =>
          node.addEventListener("click", () => decide("payments/approve", Number(node.dataset.approve)))
        );
        rows.querySelectorAll("[data-reject]").forEach((node) =>
          node.addEventListener("click", () => decide("payments/reject", Number(node.dataset.reject)))
        );
      }
      status("Connected to D1. Telemetry is live.");
    } catch (err) {
      status(err.message, true);
    }
  }

  async function decide(action, id) {
    try {
      const data = await call(action, { id });
      if (data.license_key) {
        RS.modal(
          "<h3>Payment approved</h3><p class='small' style='margin-top:8px'>Send this key to the buyer. " +
            "It is shown once here.</p><div class='codebox' style='margin-top:12px'>" +
            RS.escape(data.license_key) + "</div><div class='row' style='margin-top:12px'>" +
            "<button class='btn btn-sm' data-close>Close</button></div>"
        );
      }
      RS.toast(action.endsWith("approve") ? "Approved and key minted" : "Payment rejected");
      loadOverview();
    } catch (err) {
      RS.toast(err.message, true);
    }
  }

  async function runKeyAction() {
    const email = el("key-email").value.trim();
    const plan = el("key-plan").value;
    const action = el("key-action").value;
    if (!email) {
      RS.toast("Email is required", true);
      return;
    }
    const map = { mint: "keys/mint", revoke: "keys/revoke", reset: "devices/reset" };
    try {
      const data = await call(map[action], { email, plan });
      const box = el("key-result");
      box.classList.remove("hidden");
      box.innerHTML = data.license_key
        ? "<div class='tiny dim'>New license key</div><div class='mono'>" + RS.escape(data.license_key) + "</div>"
        : "<div class='small'>Done. " + RS.escape(JSON.stringify(data)) + "</div>";
      RS.toast("Action complete");
    } catch (err) {
      RS.toast(err.message, true);
    }
  }

  async function uploadPacks(file) {
    const box = el("pack-result");
    box.classList.remove("hidden");
    box.textContent = "Reading " + file.name + "...";
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const packs = Array.isArray(parsed) ? parsed : parsed.packs;
      if (!Array.isArray(packs) || !packs.length) {
        throw new Error("File has no packs array");
      }
      const data = await call("packs", { packs });
      box.innerHTML =
        "<div class='small'><b>" + RS.escape(String(data.packs)) + " packs</b> and " +
        RS.escape(String(data.zones)) + " zones uploaded. Edge cache purged.</div>";
      RS.toast("Country packs uploaded");
    } catch (err) {
      box.innerHTML = "<div class='small' style='color:#fca5a5'>" + RS.escape(err.message) + "</div>";
      RS.toast(err.message, true);
    }
  }

  async function broadcast() {
    const message = el("broadcast-text").value.trim();
    if (!message) {
      RS.toast("Write a message first", true);
      return;
    }
    try {
      const data = await call("broadcast", { message });
      RS.toast(data.notified ? "Broadcast sent" : "Webhook not configured or rejected", !data.notified);
    } catch (err) {
      RS.toast(err.message, true);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (!el("admin-secret")) return;
    if (secret) el("admin-secret").value = secret;
    el("admin-connect").addEventListener("click", () => {
      secret = el("admin-secret").value.trim();
      sessionStorage.setItem(KEY, secret);
      loadOverview();
    });
    el("admin-refresh").addEventListener("click", loadOverview);
    el("key-run").addEventListener("click", runKeyAction);
    el("broadcast-send").addEventListener("click", broadcast);
    const drop = el("pack-drop");
    const input = el("pack-file");
    drop.addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
      if (input.files && input.files[0]) uploadPacks(input.files[0]);
    });
    ["dragenter", "dragover"].forEach((name) =>
      drop.addEventListener(name, (event) => {
        event.preventDefault();
        drop.classList.add("over");
      })
    );
    ["dragleave", "drop"].forEach((name) =>
      drop.addEventListener(name, (event) => {
        event.preventDefault();
        drop.classList.remove("over");
      })
    );
    drop.addEventListener("drop", (event) => {
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) uploadPacks(file);
    });
    if (secret) loadOverview();
  });
})();
