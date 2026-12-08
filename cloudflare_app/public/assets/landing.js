/* RentaScout by RENTAGONE v7.1 - landing page sandbox and checkout. */
(function () {
  "use strict";

  const el = (id) => document.getElementById(id);

  function defectLabel(code) {
    const names = {
      no_site: "No website at all",
      insecure_http: "Loads over HTTP without TLS",
      no_mobile_viewport: "No mobile viewport tag",
      slow_mobile: "Slow mobile response (over 3.5s)",
      no_conversion_path: "No booking, form, tel or WhatsApp path",
      no_local_schema: "No LocalBusiness JSON-LD schema",
      wasted_ad_pixel: "Ad pixel firing into a dead path",
      local_alpha_gap: "Local Alpha competitor has stronger proof",
    };
    return names[code] || code;
  }

  function renderAudit(data) {
    const host = el("sb-result");
    host.classList.remove("hidden");
    if (!data || !data.audit) {
      host.innerHTML = '<p class="small">No audit returned.</p>';
      return;
    }
    const audit = data.audit;
    const score = Number(audit.friction_score || 0);
    const tone = score >= 60 ? "hot" : score >= 30 ? "warn" : "";
    const facts = audit.facts || {};
    const defects = (audit.defect_codes || []).map(defectLabel);
    const rows = [
      ["TLS", facts.ssl_ok ? "HTTPS" : "HTTP only"],
      ["HTTP status", facts.http_status || "no response"],
      ["Mobile viewport", facts.mobile_ready ? "present" : "missing"],
      ["Response time", String(facts.load_seconds || 0) + "s"],
      ["Conversion path", facts.conversion_path || "none"],
      ["Ad pixels", (facts.ad_pixels || []).join(", ") || "none"],
      ["JSON-LD", (facts.schema_types || []).join(", ") || "none"],
    ];
    host.innerHTML =
      '<div class="spread"><div><span class="eyebrow">Factual result</span>' +
      '<h3 style="margin-top:4px">' + RS.escapeHtml(facts.site_url || "") + "</h3></div>" +
      '<span class="pill ' + (score >= 60 ? "pill-danger" : score >= 30 ? "pill-warn" : "pill-accent") + '">' +
      score + '/100 friction</span></div>' +
      '<div class="score-bar" style="margin-top:12px"><div class="score-fill ' + tone +
      '" style="width:' + Math.min(100, score) + '%"></div></div>' +
      '<div class="panel" style="margin-top:14px"><p class="small">' + RS.escapeHtml(audit.leak_summary || "") + "</p></div>" +
      '<ul class="defects" style="margin-top:12px">' +
      (defects.length
        ? defects.map((name) => '<li><span class="dot"></span><span><b>' + RS.escapeHtml(name) + "</b></span></li>").join("")
        : '<li><span class="dot" style="background:#22c55e"></span><span><b>No verifiable defects found</b></span></li>') +
      "</ul>" +
      '<div class="table-wrap" style="margin-top:14px"><table><tbody>' +
      rows
        .map(
          (row) =>
            "<tr><th style=\"width:44%\">" + RS.escapeHtml(row[0]) + "</th><td>" + RS.escapeHtml(row[1]) + "</td></tr>"
        )
        .join("") +
      "</tbody></table></div>" +
      '<p class="tiny dim" style="margin-top:12px">' +
      RS.escapeHtml(audit.capability_tier || "") + " | measured live, nothing estimated.</p>";
  }

  function renderTeasers(data) {
    const host = el("sb-result");
    host.classList.remove("hidden");
    const teasers = (data && data.teasers) || [];
    host.innerHTML =
      '<div class="spread"><span class="eyebrow">Blind preview</span><span class="pill pill-warn">Sample</span></div>' +
      '<p class="small" style="margin-top:8px">' +
      RS.escapeHtml((data && data.message) || "Add a real URL for a live audit.") +
      "</p>" +
      teasers
        .map(
          (item) =>
            '<div class="teaser locked" style="margin-top:10px">' + RS.escapeHtml(item.teaser) + "</div>"
        )
        .join("");
  }

  async function runSandbox() {
    const button = el("sb-run");
    const hint = el("sb-hint");
    button.disabled = true;
    hint.textContent = "Auditing the live page now...";
    try {
      const params = new URLSearchParams({
        niche: el("sb-niche").value,
        city: el("sb-city").value.trim() || "Dhaka",
      });
      const target = el("sb-url").value.trim();
      if (target) params.set("url", target);
      const response = await fetch(window.location.origin + "/api/sandbox?" + params.toString());
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !data.ok) {
        throw new Error((data && data.error) || "Sandbox request failed");
      }
      if (data.live) {
        renderAudit(data);
        hint.textContent = "Live audit complete. Paste another URL to compare.";
      } else {
        renderTeasers(data);
        hint.textContent = "These are blind teaser cards. Add a URL to audit a real page.";
      }
    } catch (err) {
      hint.textContent = "Could not run the audit right now.";
      RS.toast(err.message, "err");
    } finally {
      button.disabled = false;
    }
  }

  function checkout(plan) {
    const config = RS.config();
    const base = String(config.backend || window.location.origin).replace(/\/$/, "");
    const price = plan === "AGENCY" ? "$79/mo" : "$29/mo";
    RS.modal(
      '<div class="spread" style="margin-bottom:12px"><div><span class="eyebrow">Checkout</span>' +
        "<h3 style='margin-top:4px'>" + plan + " - " + price + "</h3></div>" +
        '<button class="btn btn-sm" data-close>Close</button></div>' +
        '<div class="stack" style="gap:12px">' +
        '<label class="field">Email<input id="co-email" type="email" placeholder="you@clinicgrowth.com" /></label>' +
        '<div class="panel"><p class="small"><b>Option 1: card checkout</b><br />' +
        "Complete the hosted checkout, then your key is minted automatically by webhook.</p>" +
        '<a class="btn btn-primary btn-block" style="margin-top:10px" id="co-card" href="#">Open hosted checkout</a></div>' +
        '<div class="panel"><p class="small"><b>Option 2: bKash or Nagad</b><br />' +
        "Send the amount, then submit the TRX ID. The owner approves manually.</p>" +
        '<div class="grid grid-2" style="gap:10px;margin-top:10px">' +
        '<label class="field">TRX ID<input id="co-trx" type="text" placeholder="8N7A2X9Q" /></label>' +
        '<label class="field">Amount<input id="co-amount" type="text" placeholder="BDT 3500" /></label>' +
        "</div>" +
        '<button class="btn btn-block" style="margin-top:10px" id="co-submit">Submit TRX for approval</button></div>' +
        "</div>"
    );
    const card = el("co-card");
    if (card) {
      card.addEventListener("click", async (event) => {
        event.preventDefault();
        try {
          const data = await fetch(base + "/?action=billing").then((res) => res.json());
          const url = data && data.billing_config && data.billing_config.checkout_url;
          if (url) {
            window.open(url, "_blank", "noopener");
          } else {
            RS.toast("Owner has not set a checkout URL yet", "err");
          }
        } catch (err) {
          RS.toast("Checkout unavailable", "err");
        }
      });
    }
    const submit = el("co-submit");
    if (submit) {
      submit.addEventListener("click", async () => {
        const email = el("co-email").value.trim();
        const trx = el("co-trx").value.trim();
        if (!email || !trx) {
          RS.toast("Email and TRX ID are required", "err");
          return;
        }
        try {
          const response = await fetch(base + "/api/payments/submit", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              email,
              trx_id: trx,
              plan,
              amount: el("co-amount").value.trim(),
            }),
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Submission failed");
          RS.toast("TRX submitted. Approval is manual.");
        } catch (err) {
          RS.toast(err.message, "err");
        }
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (el("sb-run")) el("sb-run").addEventListener("click", runSandbox);
    if (el("copy-install")) {
      el("copy-install").addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(el("install-code").textContent.trim());
          RS.toast("Command copied");
        } catch (err) {
          RS.toast("Copy failed", "err");
        }
      });
    }
    document.querySelectorAll("[data-checkout]").forEach((node) =>
      node.addEventListener("click", () => checkout(node.dataset.checkout))
    );
  });
})();
