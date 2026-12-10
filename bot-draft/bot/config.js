/**
 * bot/config.js
 * ============================================================================
 * JS-side mirror of the structural config in /config.ts (role IDs, channel
 * IDs) since the bot runs as a plain Node process via `node bot/index.js`,
 * not through Next.js's TypeScript pipeline. Keep the two files' STRUCTURAL
 * values in sync manually if you ever add a new channel/role — there's no
 * automatic sync between them because they're loaded by two different
 * runtimes.
 *
 * LIVE-TUNABLE values (pricing, referral rate, deadlines) are NOT duplicated
 * here as static numbers — getPriceConfig() below fetches the live
 * PriceConfig document from MongoDB on every call. This is deliberate: if we
 * cached pricing in memory at boot, a /config price change wouldn't take
 * effect until the bot restarted, which defeats the entire point of a
 * database-backed config.
 * ============================================================================
 */

require("dotenv").config();
const { EmbedBuilder } = require("discord.js");

function requireEnv(key) {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}. Check your .env against .env.example.`);
  }
  return value;
}

function optionalEnv(key, fallback = "") {
  return process.env[key] ?? fallback;
}

const THEME = {
  primary: 0x10b981, // emerald — Discord embed colors are integers, not hex strings
  dark: 0x0f172a,
  accent: 0x06b6d4,
  danger: 0xef4444,
  warning: 0xf59e0b,
};

const ROLE_HIERARCHY = ["helper", "admin", "moderator", "godHelper", "god"];

const ROLE_DESCRIPTIONS = {
  helper: "Approves vouches, handles basic support tickets, and issues warnings/mutes.",
  admin: "Manages orders and users, handles bans/kicks, and can view deleted messages.",
  moderator: "Advanced moderation: raid defense, spam monitoring, slowmode, audit log access.",
  godHelper: "Senior management: pricing config, promo codes, blacklisting, announcements, giveaways.",
  god: "Full system control: exports, maintenance mode, database resets, emergency overrides.",
};

// Command -> minimum role required. Must stay in sync with config.ts's
// commandPermissions — this duplication exists for the same runtime-split
// reason as above. roleCheck.js is the only place that reads this.
const COMMAND_PERMISSIONS = {
  verify: "user", profile: "user", pending: "user", daily: "user", coinflip: "user",
  blackjack: "user", redeem: "user", vouch: "user", calc: "user", roblox: "user", ravatar: "user", gamepass: "user", "gamepass-link": "user", "duty-board": "user",
  leaderboard: "user", "referral-link": "user", inventory: "user", "referral-info": "user",
  appeal: "user", dispute: "user", "giveaway-join": "user", "giveaway-info": "user",
  "giveaway-claim": "user", ticket: "user", "bug-report": "user", "feature-request": "user",
  help: "user", commands: "user", settings: "user", status: "user",
  msg: "user", "verify-group": "user", accuse: "user", confess: "user", remind: "user", afk: "user", stock: "user", stats: "user", language: "user", "vouch-count": "user",

  "vouch-approve": "helper", "ticket-close": "helper", warn: "helper", mute: "helper",

  "force-verify": "admin", ban: "admin", kick: "admin", unban: "admin", mod: "admin", "my-duties": "admin",
  "ticket-manage": "admin", snipe: "admin",

  ghostping: "moderator", "raid-defense": "moderator", "spam-monitor": "moderator",
  slowmode: "moderator", "audit-log": "moderator", note: "moderator", unmute: "moderator",

  config: "godHelper", "price-update": "godHelper", promo: "godHelper", blacklist: "godHelper", unblacklist: "godHelper", announce: "godHelper",
  "giveaway-create": "godHelper", "giveaway-list": "godHelper", "giveaway-end": "godHelper",
  "giveaway-cancel": "godHelper", "giveaway-stats": "godHelper", "ban-appeal-review": "godHelper",
  "command-override": "godHelper", "command-rename": "godHelper",

  "export-logs": "god", "shutdown-bot": "god", "maintenance-mode": "god", "duty-assign": "god",
  "reset-db": "god", "emergency-lock": "god", "reset-user": "god", "set-prefix": "god", "stock-update": "god",
};

const STRIKE_PRIVILEGE_LOSS = {
  1: { lostCommands: [], warning: "1 strike. 2 more and you're blacklisted." },
  2: {
    lostCommands: ["daily", "giveaway-join"],
    warning: "2 strikes! Daily rewards and giveaway entry are disabled. One more strike and you're blacklisted.",
  },
  3: {
    lostCommands: ["order", "vouch", "daily", "giveaway-join"],
    warning: "BLACKLISTED — 3 strikes reached. Use /appeal to contest this.",
  },
};

const BRANDING = {
  officialName: "RENTAGONE",
  officialDisplayName: "RENTAGONE Empire",
  groupJoinUrl: "https://www.roblox.com/share/g/821984461",
  communityGroupUrl: null,
};

const CONFIG = {
  discord: {
    get token() {
      return requireEnv("DISCORD_TOKEN");
    },
    get clientId() {
      return requireEnv("DISCORD_CLIENT_ID");
    },
    get guildId() {
      return requireEnv("GUILD_ID");
    },
    get ownerId() {
      return requireEnv("OWNER_ID");
    },
    get staffIds() {
      return optionalEnv("STAFF_IDS").split(",").map((s) => s.trim()).filter(Boolean);
    },
    get groupId() {
      return requireEnv("GROUP_ID");
    },

    channels: {
      get orderFeed() {
        return requireEnv("ORDER_FEED_CHANNEL_ID");
      },
      get vouchApproval() {
        return requireEnv("VOUCH_APPROVAL_CHANNEL_ID");
      },
      get escrowProofs() {
        return requireEnv("ESCROW_PROOFS_CHANNEL_ID");
      },
      get modLog() {
        return requireEnv("MOD_LOG_CHANNEL_ID");
      },
      get ticketsCategory() {
        return requireEnv("TICKETS_CATEGORY_ID");
      },
      get disputes() {
        return requireEnv("DISPUTES_CHANNEL_ID");
      },
      get appeals() {
        return requireEnv("APPEALS_CHANNEL_ID");
      },
      get giveaways() {
        return requireEnv("GIVEAWAYS_CHANNEL_ID");
      },
      get announcements() {
        return requireEnv("ANNOUNCEMENTS_CHANNEL_ID");
      },
      get blacklistLog() {
        return requireEnv("BLACKLIST_LOG_CHANNEL_ID");
      },
      get bugReports() {
        return optionalEnv("BUG_REPORTS_CHANNEL_ID");
      },
      get auditLog() {
        return optionalEnv("AUDIT_LOG_CHANNEL_ID");
      },
      get helpAssistant() {
        return optionalEnv("HELP_ASSISTANT_CHANNEL_ID");
      },
    },

    roles: {
      get helper() {
        return requireEnv("HELPER_ROLE_ID");
      },
      get admin() {
        return requireEnv("ADMIN_ROLE_ID");
      },
      get moderator() {
        return requireEnv("MODERATOR_ROLE_ID");
      },
      get godHelper() {
        return requireEnv("GOD_HELPER_ROLE_ID");
      },
      get god() {
        return requireEnv("GOD_ROLE_ID");
      },
      get verified() {
        return requireEnv("VERIFIED_ROLE_ID");
      },
      get unverified() {
        return requireEnv("UNVERIFIED_ROLE_ID");
      },
      get pendingVerification() {
        return requireEnv("PENDING_VERIFICATION_ROLE_ID");
      },
      get blacklist() {
        return requireEnv("BLACKLIST_ROLE_ID");
      },
    },
  },

  roleHierarchy: ROLE_HIERARCHY,
  roleDescriptions: ROLE_DESCRIPTIONS,
  commandPermissions: COMMAND_PERMISSIONS,
  strikePrivilegeLoss: STRIKE_PRIVILEGE_LOSS,
  theme: THEME,
  branding: BRANDING,

  dispute: {
    robloxTaxRate: 0.30,
  },

  autoDelete: {
    defaultEnabled: true,
    delaySeconds: 1,
  },
};

/* ============================================================================
 * EMBED BUILDERS
 * Every numeric/ID value interpolated into an embed field MUST go through
 * .toString() first — Discord.js throws a fatal CombinedPropertyError if a
 * field's `value` isn't a string. Rather than trust every call site to
 * remember that, these helpers do it centrally.
 * ========================================================================= */

function createEmbed({ title, description, color = THEME.primary, fields = [], footer, thumbnail, image }) {
  const embed = new EmbedBuilder().setColor(color).setTimestamp();
  if (title) embed.setTitle(title);
  if (description) embed.setDescription(description);
  if (thumbnail) embed.setThumbnail(thumbnail);
  if (image) embed.setImage(image);
  if (footer) embed.setFooter({ text: footer });
  if (fields.length > 0) {
    embed.addFields(
      fields.map((f) => ({
        name: String(f.name),
        value: String(f.value),
        inline: Boolean(f.inline),
      }))
    );
  }
  return embed;
}

function success(description, extra = {}) {
  return createEmbed({ description: `✅ ${description}`, color: THEME.primary, ...extra });
}

function error(description, extra = {}) {
  return createEmbed({ description: `❌ ${description}`, color: THEME.danger, ...extra });
}

function info(description, extra = {}) {
  return createEmbed({ description: `ℹ️ ${description}`, color: THEME.accent, ...extra });
}

function warning(description, extra = {}) {
  return createEmbed({ description: `⚠️ ${description}`, color: THEME.warning, ...extra });
}

/**
 * Sends-adjacent helper: schedules deletion of a message THIS BOT sent,
 * after CONFIG.autoDelete.delaySeconds, if auto-delete applies for this
 * user. This is the ONLY function that should ever delete a bot message
 * for auto-delete purposes — every command that wants this behavior calls
 * it with the message it just sent, never with a user's own message.
 *
 * Two things this deliberately does NOT do, both by design:
 *   1. It never deletes the invoking user's own message (slash command
 *      replies are already bot-owned; for prefix commands, callers must
 *      only ever pass the bot's reply here, never `message` itself).
 *   2. It is never wired into the messageDelete listener that feeds the
 *      snipe cache — see bot/index.js's snipe-cache capture, which
 *      explicitly excludes message.author.bot BEFORE this function ever
 *      runs, so an auto-deleted bot reply can never show up in `/snipe`.
 *
 * @param {import('discord.js').Message} sentMessage - the bot's own message to delete.
 * @param {boolean|null|undefined} userPersonalPref - resolved User.autoDeletePersonal;
 *   null/undefined falls back to the universal default.
 */
async function scheduleAutoDelete(sentMessage, userPersonalPref) {
  const shouldDelete = userPersonalPref === null || userPersonalPref === undefined ? CONFIG.autoDelete.defaultEnabled : userPersonalPref;
  if (!shouldDelete) return;

  setTimeout(async () => {
    await sentMessage.delete().catch(() => {
      // Already gone (user deleted it manually, channel purged, etc.) — fine to ignore.
    });
  }, CONFIG.autoDelete.delaySeconds * 1000);
}

/* ============================================================================
 * READ-ONLY COMMAND EXCEPTIONS
 * Commands whose OUTPUT is the thing the person was trying to see — for
 * these, auto-delete removes the user's typed command (keeping the channel
 * clean of command spam) but leaves the bot's reply alone, since deleting
 * it would defeat the entire point of running the command. Every other
 * command auto-deletes BOTH the user's command and the bot's reply.
 *
 * This is the single source of truth for that split — the slash-command
 * router and the prefix-command dispatcher in bot/index.js both read from
 * this exact list rather than each maintaining their own, which is what
 * keeps a command's auto-delete behavior identical regardless of whether
 * someone typed "/snipe" or ".snipe".
 * ========================================================================= */

const READ_ONLY_COMMANDS = new Set([
  "snipe",
  "help",
  "commands",
  "audit-log",
  "status",
  "profile",
  "leaderboard",
  "pending",
  "inventory",
  "referral-info",
  "msg",
  "giveaway-info",
  "giveaway-stats",
  "giveaway-list",
  "ghostping",
]);

function isReadOnlyCommand(commandName) {
  return READ_ONLY_COMMANDS.has(commandName);
}

/**
 * The actual cleanup entry point every command flow calls, replacing the
 * old pattern of each command deciding for itself what to delete. Handles
 * all three confirmed behaviors:
 *   1. The user's invoking message is deleted for EVERY command (slash
 *      command interactions have no separate "invoking message" to delete —
 *      the interaction reply IS the only message — so this only applies to
 *      prefix commands, where invokingMessage is the real .command message).
 *   2. The bot's reply is deleted UNLESS commandName is in READ_ONLY_COMMANDS.
 *   3. A "who ran what" line is posted to the command-log channel,
 *      unconditionally, regardless of what gets cleaned up — this is a
 *      permanent record, not subject to auto-delete at all.
 *
 * @param {string} commandName - the permission-table key for this command
 * @param {import('discord.js').User} actor - who ran it
 * @param {import('discord.js').Message|null} invokingMessage - the user's
 *   own .command message (prefix commands only; null for slash commands,
 *   since there's nothing separate to delete there)
 * @param {import('discord.js').Message|null} botReply - the bot's response,
 *   if one was sent as a real Message object this function can delete
 * @param {boolean|null|undefined} userPersonalPref - resolved User.autoDeletePersonal
 */
async function cleanupCommandMessages(commandName, actor, invokingMessage, botReply, userPersonalPref) {
  const shouldAutoDelete = userPersonalPref === null || userPersonalPref === undefined ? CONFIG.autoDelete.defaultEnabled : userPersonalPref;

  if (shouldAutoDelete && invokingMessage) {
    setTimeout(async () => {
      await invokingMessage.delete().catch(() => {});
    }, CONFIG.autoDelete.delaySeconds * 1000);
  }

  if (shouldAutoDelete && botReply && !isReadOnlyCommand(commandName)) {
    setTimeout(async () => {
      await botReply.delete().catch(() => {});
    }, CONFIG.autoDelete.delaySeconds * 1000);
  }

  await logCommandUsage(commandName, actor);
}

/**
 * Posts one line to the command-log channel for every command execution,
 * naming who ran what. This is unconditional — it happens whether or not
 * auto-delete is even on, since it's a permanent record, not a UI-cleanup
 * concern. Silently no-ops if AUDIT_LOG_CHANNEL_ID isn't configured, rather
 * than throwing and breaking the command that triggered it.
 */
async function logCommandUsage(commandName, actor) {
  if (!CONFIG.discord.channels.auditLog) return;
  try {
    const { getClient } = require("./index");
    const client = getClient();
    const channel = await client.channels.fetch(CONFIG.discord.channels.auditLog);
    await channel.send({ content: `\`/${commandName}\` used by <@${actor.id}> (${actor.username})` });
  } catch (e) {
    // Logging channel unreachable — never let this break the actual command.
  }
}

/* ============================================================================
 * LIVE PRICE CONFIG
 * Fetches the PriceConfig singleton fresh from MongoDB every call — no
 * in-memory caching. On a bot with normal command volume this is a trivial
 * read cost, and it's what makes /config price changes apply immediately
 * without a restart. If this collection doesn't exist yet (fresh install),
 * seeds it from config.ts's defaultPricing.
 * ========================================================================= */

async function getPriceConfig() {
  // Required lazily (not at top of file) to avoid a circular-require issue:
  // schemas.ts itself has no dependency on this file, but bot/index.js loads
  // both at startup in an order that can otherwise race on first boot.
  const { PriceConfig } = require("../database/schemas");

  let doc = await PriceConfig.findOne({ id: "main" });
  if (!doc) {
    doc = await PriceConfig.create({
      id: "main",
      baseRobuxUnit: 100,
      baseBDT: 150,
      baseUSD: 1.5,
      paymentNumbers: { bKash: "", nagad: "", crypto: "" },
      referralRobuxPer500: 10,
      verificationGroupDays: 14,
      vouchDeadlineHours: 5,
      vouchStrikesLimit: 3,
      escrowTimeoutHours: 24,
      inactivityCancelHours: 24,
      updatedBy: "system-seed",
    });
  }
  return doc;
}

module.exports = {
  CONFIG,
  createEmbed,
  success,
  error,
  info,
  warning,
  scheduleAutoDelete,
  cleanupCommandMessages,
  isReadOnlyCommand,
  logCommandUsage,
  getPriceConfig,
};
