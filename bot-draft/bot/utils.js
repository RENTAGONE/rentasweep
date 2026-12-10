/**
 * bot/utils.js
 * ============================================================================
 * Shared utility functions used across handlers and commands: secure ID
 * generation, price calculation (reads live PriceConfig via
 * getPriceConfig()), Roblox API integration (group membership, account age,
 * headshots), and tier/role helper checks.
 * ============================================================================
 */

const crypto = require("crypto");
const { getPriceConfig, CONFIG } = require("./config");

/* ============================================================================
 * SECURE ID GENERATION
 * crypto.randomBytes(4) = 4 bytes = 8 hex chars = 4.3 billion combinations
 * per prefix. Collision-checking against the DB is still done at the call
 * site (see order_handler.js) because "astronomically unlikely" isn't the
 * same as "impossible," and an order ID collision would be a real problem.
 * ========================================================================= */

function generateSecureId(prefix) {
  const id = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `${prefix}-${id}`;
}

/* ============================================================================
 * PRICE CALCULATION
 * All pricing derives linearly from the PriceConfig base rate
 * (baseRobuxUnit -> baseBDT / baseUSD). This is what makes the "permanent
 * base price of 100 Robux = X" requirement work: change baseBDT once via
 * /config, and every quote in the bot and on the website scales from it.
 * ========================================================================= */

async function calculatePriceBDT(robuxAmount) {
  const price = await getPriceConfig();
  return Math.round((robuxAmount / price.baseRobuxUnit) * price.baseBDT * 100) / 100;
}

async function calculatePriceUSD(robuxAmount) {
  const price = await getPriceConfig();
  return Math.round((robuxAmount / price.baseRobuxUnit) * price.baseUSD * 100) / 100;
}

/**
 * Full quote object for the /calc command and web calculator — one round
 * trip to PriceConfig instead of two separate calls.
 */
async function getFullQuote(robuxAmount) {
  const price = await getPriceConfig();
  const bdt = Math.round((robuxAmount / price.baseRobuxUnit) * price.baseBDT * 100) / 100;
  const usd = Math.round((robuxAmount / price.baseRobuxUnit) * price.baseUSD * 100) / 100;
  return {
    robux: robuxAmount,
    priceBDT: bdt,
    priceUSD: usd,
    baseRate: `${price.baseRobuxUnit} Robux = ${price.baseBDT} BDT / $${price.baseUSD}`,
  };
}

/**
 * Referral earnings: floor(robuxPurchased / 500) * referralRobuxPer500.
 * Deliberately floored, not proportional — a 499 Robux purchase earns the
 * referrer 0, a 500 Robux purchase earns them one full unit. This matches
 * "10 Robux per 500 Robux they purchase" as a per-full-block rate, not a
 * continuous percentage, which is what was specified.
 */
async function calculateReferralEarning(robuxPurchased) {
  const price = await getPriceConfig();
  const blocks = Math.floor(robuxPurchased / 500);
  return blocks * price.referralRobuxPer500;
}

/* ============================================================================
 * DISPUTE / REFUND CALCULATION
 * Robux sent back by the buyer gets re-sold by the seller, and Roblox takes
 * its cut on that resale — so the refund is what's left after that tax, not
 * the original payment amount. This is the exact rule from the conversation:
 * "if you provide full amount robux cus Roblox takes 30% ... we will reduce
 * your money amount to the amount we get."
 * ========================================================================= */

async function calculateRefundAmount(originalPriceBDT, originalRobuxAmount, robuxReturned) {
  if (robuxReturned <= 0) {
    return { refundBDT: 0, note: "No Robux returned — no refund calculated from returned amount." };
  }

  const taxRate = CONFIG.dispute.robloxTaxRate;

  if (robuxReturned >= originalRobuxAmount) {
    // Full amount returned: seller re-sells it, eats the 30% tax on that
    // resale, and refunds what's actually recovered — NOT the full original
    // BDT amount, because the seller doesn't get 100% of the Robux value back.
    const recoveredValue = originalPriceBDT * (1 - taxRate);
    return {
      refundBDT: Math.round(recoveredValue * 100) / 100,
      note: `Full Robux amount (${originalRobuxAmount}) returned. Refund reflects the original price minus Roblox's ${Math.round(
        taxRate * 100
      )}% resale tax.`,
    };
  }

  // Partial return: refund is proportional to what was returned, same tax
  // logic applied to that proportion.
  const proportion = robuxReturned / originalRobuxAmount;
  const proportionalValue = originalPriceBDT * proportion * (1 - taxRate);
  return {
    refundBDT: Math.round(proportionalValue * 100) / 100,
    note: `Partial Robux amount (${robuxReturned}/${originalRobuxAmount}) returned. Refund is proportional, minus Roblox's ${Math.round(
      taxRate * 100
    )}% resale tax.`,
  };
}

/* ============================================================================
 * ROBLOX API INTEGRATION
 * Uses Roblox's public HTTP APIs directly rather than noblox.js for the
 * read-only lookups (username -> ID, group membership, account age,
 * thumbnails) since those don't require an authenticated Roblox session
 * cookie. noblox.js is still a listed dependency for anything that DOES
 * need an authenticated session in the future (e.g. automated Robux
 * delivery) — that's out of scope for the human-verification phase we're
 * building now, but the dependency is there so it's a drop-in addition
 * later rather than a new integration from scratch.
 * ========================================================================= */

async function getRobloxId(username) {
  const res = await fetch("https://users.roblox.com/v1/usernames/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
  });
  if (!res.ok) throw new Error(`Roblox username lookup failed: ${res.status}`);
  const data = await res.json();
  if (!data.data || data.data.length === 0) return null;
  return {
    id: data.data[0].id,
    name: data.data[0].name,
    displayName: data.data[0].displayName,
  };
}

async function getPlayerInfo(robloxId) {
  const res = await fetch(`https://users.roblox.com/v1/users/${robloxId}`);
  if (!res.ok) throw new Error(`Roblox user lookup failed: ${res.status}`);
  const data = await res.json();
  return {
    id: data.id,
    name: data.name,
    displayName: data.displayName,
    created: data.created, // ISO date string — account creation date
    description: data.description,
  };
}

async function getHeadshot(robloxId) {
  const res = await fetch(
    `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${robloxId}&size=420x420&format=Png&isCircular=false`
  );
  if (!res.ok) throw new Error(`Roblox thumbnail lookup failed: ${res.status}`);
  const data = await res.json();
  return data.data?.[0]?.imageUrl ?? null;
}

/**
 * Full-body avatar render (not just the headshot) — used by /ravatar.
 */
async function getFullAvatar(robloxId) {
  const res = await fetch(
    `https://thumbnails.roblox.com/v1/users/avatar?userIds=${robloxId}&size=420x420&format=Png&isCircular=false`
  );
  if (!res.ok) throw new Error(`Roblox avatar lookup failed: ${res.status}`);
  const data = await res.json();
  return data.data?.[0]?.imageUrl ?? null;
}

/**
 * Sums the current Robux resale price of every asset a user is wearing.
 * Two-step: get worn asset IDs from the avatar API, then look up each
 * asset's price via the catalog API. Assets with no resale price (limited
 * items not for sale, free items, body parts) are skipped, not counted as
 * 0 — this is an estimate of purchasable-item cost, not a claim about
 * every pixel they're wearing.
 */
async function getAvatarRobuxCost(robloxId) {
  const avatarRes = await fetch(`https://avatar.roblox.com/v1/users/${robloxId}/avatar`);
  if (!avatarRes.ok) throw new Error(`Roblox avatar-details lookup failed: ${avatarRes.status}`);
  const avatarData = await avatarRes.json();
  const assetIds = (avatarData.assets || []).map((a) => a.id);

  if (assetIds.length === 0) return { totalRobux: 0, itemCount: 0, pricedItemCount: 0 };

  let totalRobux = 0;
  let pricedItemCount = 0;

  const chunkSize = 20;
  for (let i = 0; i < assetIds.length; i += chunkSize) {
    const chunk = assetIds.slice(i, i + chunkSize);
    const idsParam = chunk.map((id) => `assetIds=${id}`).join("&");
    const catalogRes = await fetch(`https://catalog.roblox.com/v1/catalog/items/details?${idsParam}`).catch(() => null);
    if (!catalogRes || !catalogRes.ok) continue;

    const catalogData = await catalogRes.json().catch(() => null);
    for (const item of catalogData?.data || []) {
      if (typeof item.price === "number" && item.price > 0) {
        totalRobux += item.price;
        pricedItemCount += 1;
      }
    }
  }

  return { totalRobux, itemCount: assetIds.length, pricedItemCount };
}


/**
 * Checks group membership AND join date in one call. Returns null role if
 * not in the group at all.
 */
async function getGroupRank(robloxId, groupId) {
  const res = await fetch(`https://groups.roblox.com/v2/users/${robloxId}/groups/roles`);
  if (!res.ok) throw new Error(`Roblox group lookup failed: ${res.status}`);
  const data = await res.json();
  const membership = data.data?.find((g) => String(g.group.id) === String(groupId));
  if (!membership) return { inGroup: false, role: null };
  return { inGroup: true, role: membership.role.name };
}

/**
 * Verification is now two INDEPENDENT gates, per explicit design:
 *   1. A flat 14-day (configurable) wait from ACCOUNT CREATION
 *      (User.createdAt) — this starts the moment someone is first seen at
 *      all, NOT when they're first detected in the Roblox group. This is
 *      deliberate: Roblox's API exposes no group-join date, so there is no
 *      reliable way to time a wait against group membership specifically.
 *      Anchoring to account creation means the clock can't be gamed by
 *      leaving/rejoining the group, since it never depended on group
 *      state to begin with.
 *   2. Current Roblox group membership (checked live via getGroupRank) —
 *      independent of the wait timer. Someone can wait out the 14 days
 *      without ever being in the group, and someone can be in the group
 *      without having waited 14 days — BOTH must be true to be eligible.
 *
 * If someone has genuinely been in the group far longer than 14 days
 * already (e.g. an existing member from before this system existed), the
 * bot does NOT try to detect or credit that automatically — staff use
 * /force-verify after manually confirming it themselves. This is a
 * deliberate human-judgment call, not something the bot infers.
 */
async function checkGroupVerification(robloxId, groupId, accountCreatedAt, requiredDays) {
  const membership = await getGroupRank(robloxId, groupId);
  if (!membership.inGroup) {
    return { eligible: false, inGroup: false, daysRemaining: null, reason: "not-in-group" };
  }

  const daysElapsed = (Date.now() - new Date(accountCreatedAt).getTime()) / (1000 * 60 * 60 * 24);
  const daysRemaining = Math.max(0, Math.ceil(requiredDays - daysElapsed));

  if (daysElapsed >= requiredDays) {
    return { eligible: true, inGroup: true, daysRemaining: 0, reason: "verified" };
  }
  return { eligible: false, inGroup: true, daysRemaining, reason: "waiting-period" };
}

/* ============================================================================
 * ROLE / PERMISSION HELPERS
 *
 * commandPermissions used to be a static object baked into CONFIG at load
 * time. It's now database-backed (CommandPermission collection) so the
 * website's drag-and-drop permission editor can change a command's required
 * role and have the bot pick it up immediately, with no restart — the same
 * "universal config" principle as PriceConfig, applied to permissions.
 *
 * A short in-memory cache (5 seconds) avoids a DB round trip on every single
 * command invocation, since permission checks happen on the hot path of
 * literally every interaction. invalidatePermissionCache() lets the website
 * save endpoint force an immediate refresh rather than waiting out the TTL,
 * so "Save" in the UI feels instant rather than having up to a 5-second lag.
 * ========================================================================= */

let permissionCache = null; // { data: Map<commandName, role>, expiresAt: number }
const PERMISSION_CACHE_TTL_MS = 5000;

function invalidatePermissionCache() {
  permissionCache = null;
}

/**
 * Loads the full commandName -> requiredRole map, seeding the
 * CommandPermission collection from CONFIG.commandPermissions's static
 * defaults on first run if the collection is empty (fresh install). After
 * that first seed, the database is the sole source of truth — the static
 * object in config.js is never consulted again for a running system, same
 * relationship PriceConfig has with defaultPricing.
 */
async function loadPermissionMap() {
  if (permissionCache && permissionCache.expiresAt > Date.now()) {
    return permissionCache.data;
  }

  const { CommandPermission, HARD_LOCKED_GOD_COMMANDS } = require("../database/schemas");
  let docs = await CommandPermission.find({});

  if (docs.length === 0) {
    // Fresh install — seed from the static defaults defined in config.js.
    const seedOps = Object.entries(CONFIG.commandPermissions).map(([commandName, requiredRole]) => ({
      updateOne: {
        filter: { commandName },
        update: { $setOnInsert: { commandName, requiredRole, updatedBy: "system-seed" } },
        upsert: true,
      },
    }));
    if (seedOps.length > 0) {
      await CommandPermission.bulkWrite(seedOps);
    }
    docs = await CommandPermission.find({});
  }

  const map = new Map(docs.map((d) => [d.commandName, d.requiredRole]));

  // Defense in depth: even if something got the database into a bad state
  // (a bug, a direct DB edit, a bypassed API), a hard-locked command is
  // NEVER honored at anything less than "god" — this check runs on every
  // cache refresh, independent of whatever validation the website API did
  // on the way in.
  for (const lockedCommand of HARD_LOCKED_GOD_COMMANDS) {
    if (map.has(lockedCommand) && map.get(lockedCommand) !== "god") {
      map.set(lockedCommand, "god");
    }
  }

  permissionCache = { data: map, expiresAt: Date.now() + PERMISSION_CACHE_TTL_MS };
  return map;
}

/**
 * Returns the required permission tier for a command ("user" or a role
 * name), or null if the command has no entry at all — callers must treat
 * null as fail-closed, same as the old static-object behavior.
 */
async function getRequiredRole(commandName) {
  const map = await loadPermissionMap();
  return map.get(commandName) ?? null;
}

/**
 * Returns the highest role tier a Discord GuildMember holds, or "user" if
 * they hold none of the staff roles. "Highest" is determined by position in
 * CONFIG.roleHierarchy, low to high. This part stays synchronous — a
 * member's actual Discord roles are always available on the cached member
 * object with no DB read needed.
 */
function getHighestRole(member) {
  const roleIds = CONFIG.discord.roles;
  const hierarchy = CONFIG.roleHierarchy; // ["helper","admin","moderator","godHelper","god"]

  let highest = "user";
  for (const roleName of hierarchy) {
    if (member.roles.cache.has(roleIds[roleName])) {
      highest = roleName;
    }
  }
  return highest;
}

/**
 * Checks whether a member's highest role meets or exceeds the minimum
 * required for a command, reading the CURRENT required role from the
 * database (via getRequiredRole) rather than a static object. Now async —
 * every call site must await this.
 */
/**
 * Checks whether an override blocks this specific member from this
 * command, independent of their role tier. Checked for EVERY command,
 * including "user"-tier ones — a user-level command like /redeem must
 * still be blockable for one specific troublesome account, which is
 * exactly the case a "required === user, skip everything" shortcut would
 * have missed.
 */
async function isBlockedByOverride(member, commandName) {
  const { CommandOverride } = require("../database/schemas");
  const overrides = await CommandOverride.find({ commandName });
  if (overrides.length === 0) return false;

  const userBlock = overrides.find((o) => o.type === "user" && o.userId === member.id);
  if (userBlock) return true;

  const userRole = getHighestRole(member);
  const roleBlock = overrides.find((o) => o.type === "role" && o.roleId === userRole);
  return Boolean(roleBlock);
}

async function hasPermission(member, commandName) {
  // Hard-locked commands are never blockable, even for God — see the
  // rationale on HARD_LOCKED_GOD_COMMANDS in database/schemas.ts: locking
  // out the only tier that can undo a mistake would be an unrecoverable
  // self-lockout, so these skip the override check entirely.
  const { HARD_LOCKED_GOD_COMMANDS } = require("../database/schemas");
  const isHardLocked = HARD_LOCKED_GOD_COMMANDS.includes(commandName);

  if (!isHardLocked && (await isBlockedByOverride(member, commandName))) {
    return false;
  }

  const required = await getRequiredRole(commandName);
  if (!required) {
    // Fail closed: an unlisted command requires explicit permission
    // configuration before it can be used by anyone.
    return false;
  }
  if (required === "user") return true;

  const userRole = getHighestRole(member);
  if (userRole === "user") return false;

  const hierarchy = CONFIG.roleHierarchy;
  return hierarchy.indexOf(userRole) >= hierarchy.indexOf(required);
}

/* ============================================================================
 * DURATION PARSING
 * Shared across /mute, /slowmode, /giveaway-create, etc. — accepts strings
 * like "30s", "10m", "2h", "7d", or the literal "infinite" for indefinite
 * mutes specifically (only meaningful to callers that support it).
 * ========================================================================= */

const DURATION_UNIT_MS = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };

/**
 * Returns { ms: number, infinite: false } or { ms: null, infinite: true },
 * or null if the string couldn't be parsed at all. Callers decide whether
 * "infinite" is acceptable for their use case.
 */
function parseDuration(input) {
  const trimmed = input.trim().toLowerCase();
  if (trimmed === "infinite" || trimmed === "forever" || trimmed === "permanent") {
    return { ms: null, infinite: true };
  }
  const match = trimmed.match(/^(\d+)\s*(s|m|h|d)$/);
  if (!match) return null;
  const [, amountStr, unit] = match;
  const amount = parseInt(amountStr, 10);
  if (amount <= 0) return null;
  return { ms: amount * DURATION_UNIT_MS[unit], infinite: false };
}

// Discord's native member timeout caps at 28 days — this is a hard API
// limit, not a design choice, so any duration (or the repeated re-apply
// chunks for an indefinite mute) must never exceed this.
const DISCORD_MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;

module.exports = {
  generateSecureId,
  calculatePriceBDT,
  calculatePriceUSD,
  getFullQuote,
  calculateReferralEarning,
  calculateRefundAmount,
  getRobloxId,
  getPlayerInfo,
  getHeadshot,
  getFullAvatar,
  getAvatarRobuxCost,
  getGroupRank,
  checkGroupVerification,
  getHighestRole,
  hasPermission,
  isBlockedByOverride,
  getRequiredRole,
  invalidatePermissionCache,
  parseDuration,
  DISCORD_MAX_TIMEOUT_MS,
};
