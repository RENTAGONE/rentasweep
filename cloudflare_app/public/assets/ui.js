/* RentaScout by RENTAGONE v7.1.2 - Shared UI helpers */
(function (global) {
  "use strict";

  // Zero-flash: ensure dark background before paint
  (function () {
    var html = document.documentElement;
    html.style.background = "#0A0A0B";
    html.style.color = "#FAFAFA";
  })();

  // XSS sanitization
  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    var raw = String(url || "").trim();
    if (!raw) return "";
    try {
      var u = new URL(raw, window.location.origin);
      if (u.protocol === "http:" || u.protocol === "https:" || u.protocol === "tel:" || u.protocol === "mailto:") {
        return u.href;
      }
    } catch (e) {}
    return "";
  }

  // Toast stack
  function toast(message, type, duration) {
    type = type || "info";
    duration = duration || 3500;
    var host = document.getElementById("toast-host");
    if (!host) {
      host = document.createElement("div");
      host.id = "toast-host";
      host.className = "toast-host";
      document.body.appendChild(host);
    }
    var el = document.createElement("div");
    el.className = "toast" + (type === "err" ? " err" : "");
    el.innerHTML = escapeHtml(message) + '<div class="progress"></div>';
    host.appendChild(el);
    var bar = el.querySelector(".progress");
    requestAnimationFrame(function () {
      bar.style.width = "0%";
    });
    setTimeout(function () {
      el.style.opacity = "0";
      el.style.transform = "translateX(20px)";
      el.style.transition = "all 200ms cubic-bezier(0.22, 1, 0.36, 1)";
      setTimeout(function () { el.remove(); }, 220);
    }, duration);
  }

  // Diagnostic error cards
  var ERROR_MESSAGES = {
    SESSION_MISSING: "You are not signed in. Please log in to continue.",
    SESSION_EXPIRED: "Your session has expired. Please log in again.",
    TOKEN_ROTATED: "Your sessions were rotated. Please log in again.",
    QUOTA_EXCEEDED: "You have reached your daily or monthly lead quota.",
    TIER_LOCKED: "This feature requires a higher plan tier.",
    RATE_LIMITED: "Too many requests. Please wait before trying again.",
    SSRF_BLOCKED: "The URL you entered is blocked for security reasons.",
    INVALID_CODE: "The code you entered is invalid or expired.",
  };

  function showErrorCard(code, message, container) {
    var target = container || document.body;
    var card = document.createElement("div");
    card.className = "card";
    card.style.borderColor = "var(--defect)";
    card.style.marginBottom = "12px";
    var title = ERROR_MESSAGES[code] || message || "An error occurred.";
    card.innerHTML =
      '<div class="spread">' +
      '<span class="pill pill-defect">' + escapeHtml(code) + '</span>' +
      '<button class="btn btn-sm btn-ghost" onclick="this.parentElement.parentElement.remove()">Dismiss</button>' +
      '</div>' +
      '<p class="small" style="margin-top:8px">' + escapeHtml(title) + '</p>';
    target.prepend(card);
    return card;
  }

  // Copy to clipboard with checkmark animation
  function copyText(text, button) {
    navigator.clipboard.writeText(text).then(function () {
      if (button) {
        button.classList.add("copied");
        var original = button.innerHTML;
        setTimeout(function () {
          button.classList.remove("copied");
        }, 1200);
      }
      toast("Copied to clipboard", "info", 2000);
    }).catch(function () {
      toast("Copy failed", "err", 2000);
    });
  }

  // Tabular number formatting
  function tabularNum(value) {
    return '<span class="tabular">' + escapeHtml(String(value)) + '</span>';
  }

  // Format milliseconds
  function formatMs(ms) {
    return String(ms).padStart(3, "0") + "ms";
  }

  function config() {
    return { backend: window.location.origin };
  }

  function modal(html) {
    var back = document.createElement("div");
    back.className = "modal-back";
    back.innerHTML = '<div class="modal">' + html + '</div>';
    document.body.appendChild(back);
    back.addEventListener("click", function (e) {
      if (e.target === back) back.remove();
    });
    back.querySelectorAll("[data-close]").forEach(function (btn) {
      btn.addEventListener("click", function () { back.remove(); });
    });
    return back;
  }

  var RS = {
    escapeHtml: escapeHtml,
    config: config,
    modal: modal,
    safeUrl: safeUrl,
    toast: toast,
    showErrorCard: showErrorCard,
    copyText: copyText,
    tabularNum: tabularNum,
    formatMs: formatMs,
    ERROR_MESSAGES: ERROR_MESSAGES,
  };
  // Scroll reveal observer
  if (typeof IntersectionObserver !== "undefined") {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add("visible");
          revealObserver.unobserve(e.target);
        }
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -40px 0px" });
    document.querySelectorAll(".reveal").forEach(function (el) { revealObserver.observe(el); });
  } else {
    document.querySelectorAll(".reveal").forEach(function (el) { el.classList.add("visible"); });
  }

  // Navbar scroll effect
  var nav = document.querySelector(".nav");
  if (nav) {
    window.addEventListener("scroll", function () {
      if (window.scrollY > 20) nav.classList.add("scrolled");
      else nav.classList.remove("scrolled");
    }, { passive: true });
  }

  global.RS = RS;
  window.RS = RS;
})(window);
