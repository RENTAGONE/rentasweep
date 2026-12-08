/* RentaScout by RENTAGONE v7.1.2 - Workspace */
(function () {
  "use strict";
  var el = function (id) { return document.getElementById(id); };

  function show(id) { var e = el(id); if (e) e.classList.remove("hidden"); }
  function hide(id) { var e = el(id); if (e) e.classList.add("hidden"); }

  // Auth check
  fetch("/api/auth/me").then(function (r) { return r.json(); }).then(function (data) {
    if (data && data.ok) {
      hide("vault-locked");
      show("workspace-main");
      if (el("plan-badge")) el("plan-badge").textContent = data.account.plan;
      if (data.quota) {
        var used = data.quota.daily_used || data.quota.monthly_used || 0;
        var limit = data.quota.limit || 15;
        if (el("quota-bar-text")) el("quota-bar-text").textContent = used + " / " + (limit < 0 ? "unlimited" : limit);
        if (el("quota-fill")) el("quota-fill").style.width = (limit > 0 ? Math.min(100, (used / limit) * 100) : 0) + "%";
      }
    } else {
      show("vault-locked");
      hide("workspace-main");
    }
  }).catch(function () {
    show("vault-locked");
    hide("workspace-main");
  });

  // Verify button
  var verifyBtn = el("auth-verify");
  if (verifyBtn) {
    verifyBtn.addEventListener("click", function () {
      var email = el("auth-email").value.trim();
      var code = el("auth-code").value.trim();
      if (!email || !code) { RS.toast("Email and code required", "err"); return; }
      fetch("/api/auth/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email, code: code })
      }).then(function (r) { return r.json(); }).then(function (data) {
        if (data.ok) {
          RS.toast("Welcome back");
          location.reload();
        } else {
          RS.toast(data.message || "Verification failed", "err");
        }
      }).catch(function () { RS.toast("Network error", "err"); });
    });
  }

  // Sign out
  var signoutBtn = el("signout-btn");
  if (signoutBtn) {
    signoutBtn.addEventListener("click", function () {
      fetch("/api/auth/logout", { method: "POST" }).then(function () { location.reload(); });
    });
  }

  // Sweep builder
  var countrySel = el("sweep-country");
  var zoneSel = el("sweep-zone");
  if (countrySel) {
    // Populate with 20 countries placeholder
    var countries = ["Bangladesh (bd)", "Philippines (ph)", "India (in)", "Pakistan (pk)", "Nigeria (ng)"];
    countries.forEach(function (c) {
      var opt = document.createElement("option");
      opt.value = c.split("(")[1].replace(")", "");
      opt.textContent = c;
      countrySel.appendChild(opt);
    });
  }

  function updateSweepCmd() {
    var country = countrySel ? countrySel.value : "bd";
    var zone = zoneSel ? zoneSel.value : "banani";
    var niche = el("sweep-niche") ? el("sweep-niche").value : "dental";
    var cmd = 'rentagone sweep --country ' + country + ' --zone ' + zone + ' --niche "' + niche + '"';
    if (el("sweep-cmd")) el("sweep-cmd").textContent = cmd;
  }
  if (countrySel) countrySel.addEventListener("change", updateSweepCmd);
  if (zoneSel) zoneSel.addEventListener("change", updateSweepCmd);
  if (el("sweep-niche")) el("sweep-niche").addEventListener("input", updateSweepCmd);
})();
