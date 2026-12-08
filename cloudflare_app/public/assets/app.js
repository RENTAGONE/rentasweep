/* RentaScout by RENTAGONE v7.1 - shared portal core and workspace. */
(function () {
  "use strict";

  const STORE_KEY = "rentascout.session.v71";

  const RS = {
    config() {
      try {
        return JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      } catch (err) {
        return {};
      }
    },
    save(patch) {
      const next = { ...RS.config(), ...(patch || {}) };
      localStorage.setItem(STORE_KEY, JSON.stringify(next));
      return next;
    },
    clear() {
      localStorage.removeItem(STORE_KEY);
    },
    async api(path, options) {
      const config = RS.config();
      // Admin and portal pages are served by the same Worker, so a fresh
      // browser without a saved backend correctly talks to its own origin.
      const base = String(
        (options && options.base) || config.backend || window.location.origin
      ).replace(/\/$/, "");
      if (!base) {
        throw new Error("Set the backend URL first");
      }
      const headers = { "content-type": "application/json" };
      if (options && options.adminSecret) {
        headers["x-admin-secret"] = options.adminSecret;
      }
      const response = await fetch(base + path, {
        method: (options && options.method) || "GET",
        headers,
        body: options && options.body ? JSON.stringify(options.body) : undefined,
      });
      let data = null;
      try {
        data = await response.json();
      } catch (err) {
        data = null;
      }
      if (!response.ok) {
        const message = (data && (data.error || data.message)) || "Request failed (" + response.status + ")";
        throw new Error(message);
      }
      return data || {};
    },
    async signSession(payload, secret) {
      // HMAC-SHA256 over the canonical JSON, matching worker canonical().
      const canonical = (value) => {
        if (value === null || typeof value !== "object") return JSON.stringify(value);
        if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
        return (
          "{" +
          Object.keys(value)
            .sort()
            .filter((key) => value[key] !== undefined)
            .map((key) => JSON.stringify(key) + ":" + canonical(value[key]))
            .join(",") +
          "}"
        );
      };
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );
      const signature = await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(canonical(payload))
      );
      return Array.from(new Uint8Array(signature))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    },
    toast(message, isError) {
      const host = document.getElementById("toast-host");
      if (!host) return;
      const node = document.createElement("div");
      node.className = "toast" + (isError ? " err" : "");
      node.textContent = String(message);
      host.appendChild(node);
      setTimeout(() => node.remove(), 4200);
    },
    modal(html) {
      const host = document.getElementById("modal-host") || document.body;
      const back = document.createElement("div");
      back.className = "modal-back";
      back.innerHTML = '<div class="modal wide">' + html + "</div>";
      back.addEventListener("click", (event) => {
        if (event.target === back) back.remove();
      });
      back.querySelectorAll("[data-close]").forEach((node) =>
        node.addEventListener("click", () => back.remove())
      );
      host.appendChild(back);
      return back;
    },
    escape(value) {
      return String(value === undefined || value === null ? "" : value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    },
    download(name, blob) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    },
    csv(rows) {
      const cell = (value) => {
        const text = String(value === undefined || value === null ? "" : value);
        return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
      };
      return rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
    },
    async xlsx(rows, sheetName) {
      // Minimal real XLSX: stored (uncompressed) ZIP, one worksheet.
      const encoder = new TextEncoder();
      const files = [];
      const colName = (index) => {
        let name = "";
        index += 1;
        while (index) {
          const rem = (index - 1) % 26;
          name = String.fromCharCode(65 + rem) + name;
          index = Math.floor((index - 1) / 26);
        }
        return name;
      };
      const sheetRows = rows
        .map((row, r) => {
          const cells = row
            .map((value, c) => {
              const ref = colName(c) + (r + 1);
              if (typeof value === "number" && Number.isFinite(value)) {
                return '<c r="' + ref + '"><v>' + value + "</v></c>";
              }
              return (
                '<c r="' + ref + '" t="inlineStr"><is><t>' +
                RS.escape(value).replace(/&quot;/g, '"') +
                "</t></is></c>"
              );
            })
            .join("");
          return '<row r="' + (r + 1) + '">' + cells + "</row>";
        })
        .join("");
      const sheet =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        sheetRows +
        "</sheetData></worksheet>";
      files.push(["xl/worksheets/sheet1.xml", sheet]);
      files.push([
        "xl/workbook.xml",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
          'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="' + (sheetName || "Leads") + '" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ]);
      files.push([
        "xl/_rels/workbook.xml.rels",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Target="worksheets/sheet1.xml" ' +
          'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/>' +
          "</Relationships>",
      ]);
      files.push([
        "[Content_Types].xml",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          "</Types>",
      ]);
      files.push([
        "_rels/.rels",
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Target="xl/workbook.xml" ' +
          'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"/>' +
          "</Relationships>",
      ]);

      const crcTable = (() => {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n += 1) {
          let c = n;
          for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
          table[n] = c >>> 0;
        }
        return table;
      })();
      const crc32 = (bytes) => {
        let crc = 0xffffffff;
        for (let index = 0; index < bytes.length; index += 1) {
          crc = crcTable[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
        }
        return (crc ^ 0xffffffff) >>> 0;
      };

      const localParts = [];
      const centralParts = [];
      let offset = 0;
      for (const [name, content] of files) {
        const nameBytes = encoder.encode(name);
        const data = encoder.encode(content);
        const crc = crc32(data);
        const local = new Uint8Array(30 + nameBytes.length + data.length);
        const view = new DataView(local.buffer);
        view.setUint32(0, 0x04034b50, true);
        view.setUint16(4, 20, true);
        view.setUint16(6, 0, true);
        view.setUint16(8, 0, true);
        view.setUint16(10, 0, true);
        view.setUint16(12, 0, true);
        view.setUint32(14, crc, true);
        view.setUint32(18, data.length, true);
        view.setUint32(22, data.length, true);
        view.setUint16(26, nameBytes.length, true);
        view.setUint16(28, 0, true);
        local.set(nameBytes, 30);
        local.set(data, 30 + nameBytes.length);
        localParts.push(local);

        const central = new Uint8Array(46 + nameBytes.length);
        const cview = new DataView(central.buffer);
        cview.setUint32(0, 0x02014b50, true);
        cview.setUint16(4, 20, true);
        cview.setUint16(6, 20, true);
        cview.setUint16(8, 0, true);
        cview.setUint16(10, 0, true);
        cview.setUint16(12, 0, true);
        cview.setUint16(14, 0, true);
        cview.setUint32(16, crc, true);
        cview.setUint32(20, data.length, true);
        cview.setUint32(24, data.length, true);
        cview.setUint16(28, nameBytes.length, true);
        cview.setUint16(30, 0, true);
        cview.setUint16(32, 0, true);
        cview.setUint16(34, 0, true);
        cview.setUint16(36, 0, true);
        cview.setUint32(38, 0, true);
        cview.setUint32(42, offset, true);
        central.set(nameBytes, 46);
        centralParts.push(central);
        offset += local.length;
      }
      const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
      const end = new Uint8Array(22);
      const eview = new DataView(end.buffer);
      eview.setUint32(0, 0x06054b50, true);
      eview.setUint16(8, files.length, true);
      eview.setUint16(10, files.length, true);
      eview.setUint32(12, centralSize, true);
      eview.setUint32(16, offset, true);
      const total = offset + centralSize + 22;
      const out = new Uint8Array(total);
      let cursor = 0;
      for (const part of localParts) {
        out.set(part, cursor);
        cursor += part.length;
      }
      for (const part of centralParts) {
        out.set(part, cursor);
        cursor += part.length;
      }
      out.set(end, cursor);
      return new Blob([out], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    },
  };

  window.RS = RS;

  // ------------------------------------------------------------ workspace

  const ScoreLabel = (score) => {
    const value = Number(score || 0);
    const tone = value >= 60 ? "hot" : value >= 30 ? "warn" : "";
    return (
      '<div class="row" style="gap:8px;min-width:120px">' +
      '<div class="score-bar" style="flex:1"><div class="score-fill ' +
      tone +
      '" style="width:' +
      Math.min(100, value) +
      '%"></div></div><b class="mono">' +
      value +
      "</b></div>"
    );
  };

  function initWorkspace() {
    let leads = [];
    let sessionPayload = null;

    const el = (id) => document.getElementById(id);

    function setStatus(html) {
      const node = el("ws-status");
      if (node) node.innerHTML = html;
    }

    function renderSession(payload) {
      sessionPayload = payload;
      const account = (payload && payload.account) || {};
      const quota = (payload && payload.quota) || {};
      const plan = String(account.plan || "FREE");
      el("acc-email").textContent = account.email || "";
      el("acc-plan").textContent = plan;
      el("acc-plan").className = "pill " + (plan === "FREE" ? "" : "pill-accent");
      el("quota-limit").textContent = quota.limit === -1 ? "Unlimited" : quota.limit;
      el("quota-used").textContent =
        quota.limit === -1 ? quota.daily_used || 0 : (quota.limit || 0) - (quota.remaining || 0);
      el("quota-left").textContent = quota.remaining === -1 ? "Unlimited" : quota.remaining;
      el("lic-key").textContent = account.license_key || "not issued";
      el("ref-code").textContent = account.referral_code || "not issued";
      el("ws-email-hint").textContent = account.email || "";
      el("latest-version").textContent = payload.latest_version || "7.1.2";
      const notice = el("update-notice");
      if (payload.update_notice) {
        notice.textContent = payload.update_notice;
        notice.classList.remove("hidden");
      } else {
        notice.classList.add("hidden");
      }
      el("onboard").classList.add("hidden");
      el("workspace").classList.remove("hidden");
    }

    async function startSession(emailInput, licenseInput, deviceName) {
      const config = RS.config();
      if (!config.backend) throw new Error("Set your backend URL first");
      if (!config.secret) throw new Error("Enter the session secret from your receipt email");
      const payload = {
        action: "session",
        email: String(emailInput || "").trim(),
        license_key: String(licenseInput || "").trim(),
        device_id: await deviceHash(),
        device_name: String(deviceName || navigator.platform || "browser").slice(0, 60),
        timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        nonce: randomHex(16),
        requested_country: config.country || "",
      };
      payload.signature = await RS.signSession(payload, config.secret);
      const response = await fetch(config.backend.replace(/\/$/, "") + "/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !data.ok) {
        throw new Error((data && data.error) || "Session rejected");
      }
      const expected = await RS.signSession(data.payload, config.secret);
      if (expected !== data.signature) {
        throw new Error("Server signature did not verify. Check the session secret.");
      }
      RS.save({ email: payload.email, license: payload.license_key });
      renderSession(data.payload);
      await loadLeads();
    }

    async function deviceHash() {
      const config = RS.config();
      if (config.device) return config.device;
      const seed = [
        navigator.userAgent,
        navigator.language,
        String(screen.width) + "x" + String(screen.height),
        String(new Date().getTimezoneOffset()),
      ].join("|");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed));
      const hash = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
      RS.save({ device: hash });
      return hash;
    }

    function randomHex(bytes) {
      const buffer = new Uint8Array(bytes);
      crypto.getRandomValues(buffer);
      return Array.from(buffer)
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    }

    async function loadLeads() {
      const config = RS.config();
      if (!config.backend || !config.email) return;
      const signedQuery = {
        email: config.email,
        limit: "200",
        timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        nonce: randomHex(16),
      };
      const track = el("filter-track").value;
      const status = el("filter-status").value;
      const search = el("filter-search").value.trim();
      if (track) signedQuery.track = track;
      if (status) signedQuery.status = status;
      if (search) signedQuery.q = search;
      try {
        signedQuery.signature = await RS.signSession(signedQuery, config.secret);
        const params = new URLSearchParams(signedQuery);
        const data = await RS.api("/api/leads?" + params.toString());
        leads = data.leads || [];
        renderLeads();
        el("lead-count").textContent = String(leads.length);
      } catch (err) {
        RS.toast(err.message, true);
      }
    }

    function renderLeads() {
      const body = el("lead-rows");
      if (!leads.length) {
        body.innerHTML = '<tr><td colspan="7" class="dim">No synced leads yet. Run a sweep in the thin client, then sync.</td></tr>';
        return;
      }
      body.innerHTML = leads
        .map(
          (lead, index) =>
            "<tr>" +
            '<td class="wrap-cell"><b>' + RS.escape(lead.business_name || lead.name || "Unnamed") + "</b>" +
            '<div class="tiny dim">' + RS.escape(lead.leak_summary || "").slice(0, 120) + "</div></td>" +
            "<td>" + RS.escape(lead.track || "") + "</td>" +
            "<td>" + RS.escape(lead.capability_tier || "") + "</td>" +
            "<td>" + RS.escape(lead.zone || "") + "</td>" +
            "<td>" + ScoreLabel(lead.friction_score) + "</td>" +
            "<td>" + RS.escape(lead.status || "") + "</td>" +
            '<td><button class="btn btn-sm" data-leak="' + index + '">Leak card</button> ' +
            '<button class="btn btn-sm btn-ghost" data-fact="' + index + '">JSON</button></td>' +
            "</tr>"
        )
        .join("");
      body.querySelectorAll("[data-leak]").forEach((node) =>
        node.addEventListener("click", () => showLeakCard(leads[Number(node.dataset.leak)]))
      );
      body.querySelectorAll("[data-fact]").forEach((node) =>
        node.addEventListener("click", () => {
          const lead = leads[Number(node.dataset.fact)];
          const name = String(lead.business_name || lead.name || "lead")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_|_$/g, "");
          RS.download(
            "fact_sheet_" + (name || "lead") + ".json",
            new Blob([JSON.stringify(lead, null, 2)], { type: "application/json" })
          );
        })
      );
    }

    function showLeakCard(lead) {
      if (!lead) return;
      const score = Number(lead.friction_score || 0);
      const tone = score >= 60 ? "hot" : score >= 30 ? "warn" : "";
      RS.modal(
        '<div class="spread" style="margin-bottom:14px"><div><span class="eyebrow">HTML leak card</span>' +
          "<h3 style='margin-top:4px'>" + RS.escape(lead.business_name || lead.name || "") + "</h3></div>" +
          '<button class="btn btn-sm" data-close>Close</button></div>' +
          '<div class="score-ring" style="margin-bottom:14px"><div class="score-num">' + score +
          '<span class="tiny dim">/100</span></div><div style="flex:1"><div class="score-bar">' +
          '<div class="score-fill ' + tone + '" style="width:' + Math.min(100, score) + '%"></div></div>' +
          '<p class="small" style="margin-top:8px">Conversion friction, measured from live facts.</p></div></div>' +
          '<div class="panel"><p class="small">' + RS.escape(lead.leak_summary || "No defects recorded.") + "</p></div>" +
          '<div class="grid grid-2" style="margin-top:14px">' +
          '<div class="panel"><div class="tiny dim">Zone</div><b>' + RS.escape(lead.zone || "") + "</b></div>" +
          '<div class="panel"><div class="tiny dim">Capability</div><b>' + RS.escape(lead.capability_tier || "") + "</b></div>" +
          '<div class="panel"><div class="tiny dim">Track</div><b>' + RS.escape(lead.track || "") + "</b></div>" +
          '<div class="panel"><div class="tiny dim">Status</div><b>' + RS.escape(lead.status || "") + "</b></div>" +
          "</div>" +
          '<p class="tiny dim" style="margin-top:14px">The fact sheet JSON holds the raw audit fields. Nothing is estimated.</p>'
      );
    }

    async function exportRows(kind) {
      if (!leads.length) {
        RS.toast("No leads to export", true);
        return;
      }
      const header = ["Business", "Track", "Capability", "Zone", "Friction", "Defects", "Status", "Synced"];
      const rows = [header].concat(
        leads.map((lead) => [
          lead.business_name || lead.name || "",
          lead.track || "",
          lead.capability_tier || "",
          lead.zone || "",
          Number(lead.friction_score || 0),
          lead.leak_summary || "",
          lead.status || "",
          lead.synced_at || "",
        ])
      );
      if (kind === "csv") {
        RS.download("rentascout_leads.csv", new Blob([RS.csv(rows)], { type: "text/csv" }));
        return;
      }
      const blob = await RS.xlsx(rows, "Leads");
      RS.download("rentascout_leads.xlsx", blob);
    }

    function bind() {
      el("login-form").addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
          RS.save({
            backend: el("in-backend").value.trim(),
            secret: el("in-secret").value.trim(),
          });
          await startSession(el("in-email").value, el("in-license").value, "browser");
          RS.toast("Session verified and signed");
        } catch (err) {
          setStatus('<span class="pill pill-danger">' + RS.escape(err.message) + "</span>");
        }
      });
      el("logout").addEventListener("click", () => {
        RS.clear();
        window.location.reload();
      });
      el("refresh").addEventListener("click", () => loadLeads());
      ["filter-track", "filter-status"].forEach((id) => el(id).addEventListener("change", loadLeads));
      el("filter-search").addEventListener("input", () => {
        clearTimeout(bind.searchTimer);
        bind.searchTimer = setTimeout(loadLeads, 280);
      });
      el("export-csv").addEventListener("click", () => exportRows("csv"));
      el("export-xlsx").addEventListener("click", () => exportRows("xlsx"));
      document.querySelectorAll("[data-nav]").forEach((node) =>
        node.addEventListener("click", (event) => {
          event.preventDefault();
          const name = node.dataset.nav;
          document.querySelectorAll("[data-nav]").forEach((item) => item.classList.remove("active"));
          node.classList.add("active");
          document.querySelectorAll("[data-view]").forEach((view) => {
            view.classList.toggle("hidden", view.dataset.view !== name);
          });
        })
      );
      el("copy-install").addEventListener("click", async () => {
        const command = el("install-command").textContent.trim();
        try {
          await navigator.clipboard.writeText(command);
          RS.toast("Command copied");
        } catch (err) {
          RS.toast("Copy failed, select the line manually", true);
        }
      });
    }

    async function boot() {
      const origin = window.location.origin;
      el("install-command").textContent = "curl -fsSL " + origin + "/install.sh | sh";
      el("backend-origin").textContent = origin;
      const config = RS.config();
      el("in-backend").value = config.backend || origin;
      if (config.secret) el("in-secret").value = config.secret;
      if (config.email) el("in-email").value = config.email;
      if (config.license) el("in-license").value = config.license;
      bind();
      if (config.backend && config.email && config.secret) {
        try {
          await startSession(config.email, config.license, "browser");
        } catch (err) {
          setStatus('<span class="pill pill-warn">' + RS.escape(err.message) + " - sign in again</span>");
        }
      }
    }

    boot();
  }

  if (document.getElementById("login-form") && document.getElementById("workspace")) {
    initWorkspace();
  }
})();
