/* RentaScout by RENTAGONE v7.1.2 - HQ Console */
(function () {
  "use strict";
  var el = function (id) { return document.getElementById(id); };
  var adminSecret = "";

  function api(path, method, body) {
    var opts = { method: method || "GET", headers: { "x-admin-secret": adminSecret, "content-type": "application/json" } };
    if (body) opts.body = JSON.stringify(body);
    return fetch(path, opts).then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); });
  }

  var connectBtn = el("admin-connect");
  if (connectBtn) {
    connectBtn.addEventListener("click", function () {
      adminSecret = el("admin-secret").value.trim();
      if (!adminSecret) { RS.toast("Enter admin secret", "err"); return; }
      api("/api/admin", "GET").then(function (res) {
        if (res.status === 200 && res.data.ok) {
          el("admin-status").textContent = "Connected";
          el("kpi-section").classList.remove("hidden");
          loadKPIs();
          loadUpgradeRequests();
        } else {
          RS.toast("Admin secret rejected", "err");
          el("admin-status").textContent = "Connection failed";
        }
      }).catch(function () { RS.toast("Network error", "err"); });
    });
  }

  function loadKPIs() {
    api("/api/admin", "GET").then(function (res) {
      if (res.data && res.data.ok) {
        var d = res.data;
        if (el("kpi-users")) el("kpi-users").textContent = d.users || 0;
        if (el("kpi-devices")) el("kpi-devices").textContent = d.devices || 0;
        if (el("kpi-leads")) el("kpi-leads").textContent = d.leads || 0;
        if (el("kpi-pending")) el("kpi-pending").textContent = d.pending_payments || 0;
        if (el("kpi-packs")) el("kpi-packs").textContent = d.packs || 0;
      }
    });
  }

  // Provision user
  var provBtn = el("prov-btn");
  if (provBtn) {
    provBtn.addEventListener("click", function () {
      var email = el("prov-email").value.trim();
      var plan = el("prov-plan").value;
      var devices = parseInt(el("prov-devices").value, 10) || 2;
      if (!email) { RS.toast("Email required", "err"); return; }
      api("/api/admin/users/provision", "POST", { email: email, plan: plan, max_devices: devices }).then(function (res) {
        if (res.data && res.data.ok) {
          el("prov-result").classList.remove("hidden");
          if (el("prov-otp")) el("prov-otp").textContent = res.data.otp_code;
          if (el("prov-magic")) el("prov-magic").textContent = res.data.magic_url;
          RS.toast("User provisioned");
        } else {
          RS.toast((res.data && res.data.error) || "Provision failed", "err");
        }
      });
    });
  }

  function loadUpgradeRequests() {
    api("/api/admin/upgrade-requests", "GET").then(function (res) {
      if (res.data && res.data.requests) {
        var tbody = el("upgrade-tbody");
        if (!tbody) return;
        if (res.data.requests.length === 0) {
          tbody.innerHTML = '<tr><td colspan="5" class="center small" style="padding:16px">No pending requests</td></tr>';
          return;
        }
        tbody.innerHTML = res.data.requests.map(function (r) {
          return '<tr><td>' + RS.escapeHtml(r.email || "") + '</td><td>' + RS.escapeHtml(r.plan) + '</td><td>' + RS.escapeHtml(r.contact_handle || "") + '</td><td>' + RS.escapeHtml(r.note || "") + '</td><td><button class="btn btn-sm btn-primary" onclick="approveUpgrade(' + r.id + ')">Approve</button> <button class="btn btn-sm btn-danger" onclick="rejectUpgrade(' + r.id + ')">Reject</button></td></tr>';
        }).join("");
      }
    });
  }

  window.approveUpgrade = function (id) {
    api("/api/admin/upgrade-requests/approve", "POST", { id: id }).then(function (res) {
      if (res.data && res.data.ok) {
        RS.toast("Approved: " + res.data.email + " -> " + res.data.plan);
        loadUpgradeRequests();
        loadKPIs();
      } else {
        RS.toast("Approve failed", "err");
      }
    });
  };

  window.rejectUpgrade = function (id) {
    api("/api/admin/upgrade-requests/reject", "POST", { id: id }).then(function (res) {
      if (res.data && res.data.ok) {
        RS.toast("Rejected");
        loadUpgradeRequests();
        loadKPIs();
      } else {
        RS.toast("Reject failed", "err");
      }
    });
  };

  // User inspector
  var inspectBtn = el("inspect-btn");
  if (inspectBtn) {
    inspectBtn.addEventListener("click", function () {
      var email = el("inspect-email").value.trim();
      if (!email) { RS.toast("Email required", "err"); return; }
      api("/api/admin?email=" + encodeURIComponent(email), "GET").then(function (res) {
        var container = el("inspect-result");
        container.classList.remove("hidden");
        container.innerHTML = '<div class="panel"><p class="small">Lookup requires additional admin endpoints. Use the provision card above to manage users.</p></div>';
      });
    });
  }
})();
