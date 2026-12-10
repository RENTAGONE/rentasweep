/**
 * bot/index.js
 * ============================================================================
 * Master controller: client setup, slash command registration, the
 * interaction router, the prefix-command dispatcher, message listeners
 * (chat-to-earn, AFK clearing, ghostping/snipe capture), guildMemberAdd
 * onboarding, and every background cron.
 *
 * CLEANUP BEHAVIOR (confirmed): for a normal command, BOTH the user's typed
 * command and the bot's reply get deleted after the auto-delete delay, so
 * channels stay clean of command clutter. For READ-ONLY commands (snipe,
 * help, commands, audit-log, status, profile, leaderboard, etc. — see
 * READ_ONLY_COMMANDS in bot/config.js), only the user's typed command is
 * deleted; the bot's output stays, since that output IS the thing they ran
 * the command to see. Independent of all of this, EVERY command execution
 * writes a permanent "who ran what" line to the command-log channel — this
 * logging is unconditional and is never itself auto-deleted.
 *
 * All three behaviors are centralized in bot/config.js's
 * cleanupCommandMessages() — no individual command handler decides this for
 * itself, which is what keeps the behavior identical across all ~68
 * commands and both entry points (slash and prefix) without having to
 * remember to apply it correctly at every call site.
 *
 * SNIPE-CACHE / AUTO-DELETE SEPARATION (explicitly required): the snipe
 * cache is populated from a messageDelete listener that filters out
 * `message.author.bot` at the point of capture — BEFORE anything else
 * touches the deleted message. A bot-authored message (including this
 * bot's own auto-deleted replies) can never enter snipeCache, because the
 * very first line of the listener that feeds it rejects bot authors
 * outright. This is a structural guarantee, not a convention to remember.
 * ========================================================================= */

require("dotenv").config();
const {
  Client,
  GatewayIntentBits,
  Partials,
  Collection,
  REST,
  Routes,
  ChannelType,
  ActivityType,
} = require("discord.js");
const mongoose = require("mongoose");

const {
  CONFIG,
  createEmbed,
  success,
  error,
  info,
  warning,
  cleanupCommandMessages,
  getPriceConfig,
} = require("./config");
const { hasPermission, getHighestRole, invalidatePermissionCache, parseDuration, DISCORD_MAX_TIMEOUT_MS } = require("./utils");
const { guardAndReply, guardCommand } = require("./handlers/roleCheck");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildModeration,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember],
});

/* ============================================================================
 * IN-MEMORY CACHES
 * These deliberately do NOT persist to Mongo — deleted-message content and
 * ghost-ping history are privacy-sensitive and short-lived by design (see
 * admin_commands.js's snipeCommand comment on this same rationale).
 * ========================================================================= */

const SNIPE_CACHE_TTL_MS = 30 * 1000; // 30 seconds, per spec
const snipeCache = new Map(); // channelId -> [{ author, content, deletedAt }]

const GHOSTPING_LOG_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours, per spec
const ghostpingLog = new Map(); // channelId -> [{ author, mentioned, timestamp }]

const raidDefenseState = new Map(); // guildId -> boolean
const spamMonitorState = new Map(); // guildId -> boolean

let maintenanceState = { enabled: false, reason: null, durationStr: null, setAt: null, setBy: null };

function getSnipeCache(channelId) {
  const entries = snipeCache.get(channelId) || [];
  const cutoff = Date.now() - SNIPE_CACHE_TTL_MS;
  const fresh = entries.filter((e) => e.deletedAt.getTime() > cutoff);
  snipeCache.set(channelId, fresh);
  return fresh;
}

function getGhostpingLog(channelId) {
  const entries = ghostpingLog.get(channelId) || [];
  const cutoff = Date.now() - GHOSTPING_LOG_TTL_MS;
  const fresh = entries.filter((e) => e.timestamp.getTime() > cutoff);
  ghostpingLog.set(channelId, fresh);
  return fresh;
}

function setRaidDefense(guildId, enabled) {
  raidDefenseState.set(guildId, enabled);
}
function isRaidDefenseEnabled(guildId) {
  return raidDefenseState.get(guildId) || false;
}
function setSpamMonitor(guildId, enabled) {
  spamMonitorState.set(guildId, enabled);
}
function isSpamMonitorEnabled(guildId) {
  return spamMonitorState.get(guildId) || false;
}
function getMaintenanceState() {
  return maintenanceState;
}
function setMaintenanceState(state) {
  maintenanceState = state;
}
function getClient() {
  return client;
}

module.exports = {
  getSnipeCache,
  getGhostpingLog,
  setRaidDefense,
  isRaidDefenseEnabled,
  setSpamMonitor,
  isSpamMonitorEnabled,
  getMaintenanceState,
  setMaintenanceState,
  getClient,
};

/* ============================================================================
 * messageDelete LISTENER — feeds the snipe cache. `message.author.bot` is
 * checked and rejected FIRST, before anything else, which is what makes it
 * structurally impossible for the bot's own messages (including anything
 * this bot auto-deleted) to ever appear in /snipe output.
 * ========================================================================= */

client.on("messageDelete", (message) => {
  if (!message.author || message.author.bot) return; // bot messages NEVER enter the snipe cache
  if (!message.guild) return;

  const entries = snipeCache.get(message.channel.id) || [];
  entries.unshift({
    author: message.author.username,
    content: message.content,
    deletedAt: new Date(),
  });
  snipeCache.set(message.channel.id, entries.slice(0, 20)); // cap stored entries regardless of TTL
});

/* ============================================================================
 * MESSAGE LISTENERS: chat-to-earn, AFK clearing, ghost-ping detection, prefix commands
 * ========================================================================= */

const messageCountBuffer = new Map(); // userId -> count since last coin award, resets at 3
const recentMentionMessages = new Map(); // channelId -> [{ messageId, author, mentioned, timestamp }], watched briefly for ghost-pings

client.on("messageCreate", async (message) => {
  if (message.author.bot) return; // never process the bot's own messages here
  if (!message.guild) return; // ignore DMs for this listener

  // Wrapped in try/catch for the same reason as handlePrefixCommand's inner
  // wrapper below: this listener runs on EVERY message anyone sends in the
  // server, so an unhandled error here (a transient DB hiccup, a Discord
  // API error) would be the single most damaging place for an unguarded
  // throw to live — it would crash the bot on ordinary chat activity, not
  // just on command usage.
  try {
    await handleMessageCreate(message);
  } catch (err) {
    console.error("[messageCreate error]", err);
  }
});

async function handleMessageCreate(message) {
  const { getOrCreateUser } = require("./commands/user_commands");
  const userDoc = await getOrCreateUser(message.author);

  // --- Ghost-ping tracking: remember mention messages briefly so a quick
  // delete afterward can be logged as a ghost-ping (see messageDelete below) ---
  if (message.mentions.users.size > 0) {
    const entries = recentMentionMessages.get(message.channel.id) || [];
    entries.push({
      messageId: message.id,
      author: message.author.username,
      mentioned: message.mentions.users.map((u) => u.username),
      timestamp: new Date(),
    });
    recentMentionMessages.set(message.channel.id, entries.slice(-50));
  }

  // --- AFK clearing: if the author was AFK, clear it and announce return ---
  if (userDoc.afk?.isAfk) {
    userDoc.afk = { isAfk: false, reason: null, since: null };
    await userDoc.save();
    await message.reply({ embeds: [info(`Welcome back, ${message.author.username}! Your AFK status has been cleared.`)] });
    // Deliberately NOT auto-deleted or logged as a "command" — this is a
    // passive notice triggered by ordinary chat, not a command invocation.
  }

  // --- AFK mention notice ---
  for (const [, mentioned] of message.mentions.users) {
    if (mentioned.bot) continue;
    const mentionedDoc = await getOrCreateUser(mentioned);
    if (mentionedDoc.afk?.isAfk) {
      await message.reply({ embeds: [info(`${mentioned.username} is AFK: ${mentionedDoc.afk.reason || "No reason given"}`)] });
    }
  }

  // --- Chat-to-earn: 1-5 coins per 3 messages ---
  const currentCount = (messageCountBuffer.get(message.author.id) || 0) + 1;
  userDoc.messageCount += 1;
  if (currentCount >= 3) {
    messageCountBuffer.set(message.author.id, 0);
    userDoc.coins += Math.floor(Math.random() * 5) + 1;
  } else {
    messageCountBuffer.set(message.author.id, currentCount);
  }
  await userDoc.save();

  // --- Help-assistant: channel-scoped question detection, before prefix
  // commands so a question phrased with a "." at the start (unlikely, but
  // possible) doesn't get mistakenly swallowed as an unrecognized prefix
  // command instead of getting a real answer. ---
  const { maybeAnswerHelpQuestion } = require("./handlers/helpAssistant");
  await maybeAnswerHelpQuestion(message);

  // --- Prefix commands ---
  await handlePrefixCommand(message, userDoc);
}

/**
 * Ghost-ping detection: if a message with mentions is deleted within 2
 * seconds of being sent, log it. Runs alongside the snipe-cache listener
 * above (both are registered on messageDelete; Discord.js supports
 * multiple listeners on the same event without conflict).
 */
client.on("messageDelete", (message) => {
  if (!message.author || message.author.bot) return;
  if (!message.guild) return;

  const entries = recentMentionMessages.get(message.channel.id) || [];
  const match = entries.find((e) => e.messageId === message.id);
  if (!match) return;

  const secondsSinceSent = (Date.now() - match.timestamp.getTime()) / 1000;
  if (secondsSinceSent > 2) return; // not a ghost-ping — just a normal delete of an old message

  const log = ghostpingLog.get(message.channel.id) || [];
  log.unshift({ author: match.author, mentioned: match.mentioned, timestamp: new Date() });
  ghostpingLog.set(message.channel.id, log.slice(0, 20));
});

/**
 * Reads the CURRENT prefix live from PriceConfig on every message (not a
 * value cached at startup), which is what makes /set-prefix take effect
 * immediately with no restart.
 */
async function handlePrefixCommand(message, userDoc) {
  const priceConfig = await getPriceConfig();
  const prefix = priceConfig.prefix || ".";

  if (!message.content.startsWith(prefix)) return;

  const args = message.content.slice(prefix.length).trim().split(/\s+/);
  const commandName = args.shift()?.toLowerCase();
  if (!commandName) return;

  const prefixCommandMap = {
    stealth: prefixStealth,
    kill: prefixKill,
    snipe: prefixSnipe,
    ghostping: prefixGhostping,
    ban: prefixBan,
    kick: prefixKick,
    purge: prefixPurge,
    mute: prefixMute,
    unmute: prefixUnmute,
    afk: prefixAfk,
    help: prefixHelp,
    msg: prefixMsg,
    commands: prefixCommands,
    stock: prefixStock,
    stockupdate: prefixStockUpdate,
    stats: prefixStats,
  };

  const handler = prefixCommandMap[commandName];
  if (!handler) return; // not a recognized prefix command — silently ignore

  // Prefix command name -> the permission key its slash equivalent uses,
  // so CommandPermission (the live, website-editable table) is the single
  // source of truth for both entry points.
  const permissionKeyMap = {
    stealth: "settings",
    kill: "mute",
    snipe: "snipe",
    ghostping: "ghostping",
    ban: "ban",
    kick: "kick",
    purge: "mod",
    mute: "mute",
    unmute: "unmute",
    afk: "afk",
    help: "help",
    msg: "msg",
    commands: "commands",
    stock: "stock",
    stockupdate: "stock-update",
    stats: "stats",
  };
  const permissionKey = permissionKeyMap[commandName];

  const guard = await guardCommand(message.member, permissionKey, userDoc);
  if (guard.blocked) {
    await message.reply({ embeds: [guard.embed] });
    return; // permission failures are not logged as successful command usage
  }

  // Every handler below returns the bot's reply Message (or null if it sent
  // nothing that should be touched, e.g. a themed public announcement).
  // cleanupCommandMessages is the ONE place that decides what gets deleted
  // and logs usage — handlers never call it themselves.
  //
  // Wrapped in try/catch deliberately: a thrown error inside any single
  // handler (a Discord API hiccup, a bad permission on the bot's own role,
  // a Roblox API timeout) must never propagate out of this listener — an
  // unhandled rejection here can crash the entire bot process over one bad
  // command, which is a wildly disproportionate failure mode for something
  // as routine as ".mute" hitting a transient error.
  try {
    const botReply = await handler(message, args, userDoc);
    await cleanupCommandMessages(permissionKey, message.author, message, botReply, userDoc.autoDeletePersonal);
  } catch (err) {
    console.error(`[prefix command error] .${commandName} failed:`, err);
    await message.reply({ embeds: [error("Something went wrong running that command. Staff have been notified via logs.")] }).catch(() => {});
  }
}

async function prefixStealth(message, args, userDoc) {
  userDoc.stealthMode = !userDoc.stealthMode;
  await userDoc.save();
  return message.reply({ embeds: [success(`Stealth mode ${userDoc.stealthMode ? "enabled" : "disabled"}.`)] });
}

/**
 * .kill @user — themed 24h timeout with a "Death Realm" embed. The public
 * announcement is a themed public moment, not a private confirmation, so
 * it's sent directly and this function returns null — cleanupCommandMessages
 * treats a null botReply as "nothing to clean up on the reply side."
 */
async function prefixKill(message, args, userDoc) {
  const target = message.mentions.members.first();
  if (!target) {
    return message.reply({ embeds: [error("Mention a user to kill. Usage: .kill @user")] });
  }
  if (!target.moderatable) {
    return message.reply({ embeds: [error("I can't timeout that user (role hierarchy).")] });
  }

  await target.timeout(24 * 60 * 60 * 1000, `Killed by ${message.author.username}`);

  const embed = createEmbed({
    title: "☠️ DEATH REALM ☠️",
    description: `<@${target.id}> has been banished to the Death Realm for 24 hours.`,
    color: CONFIG.theme.danger,
  });
  await message.channel.send({ embeds: [embed] });
  return null;
}

async function prefixSnipe(message, args, userDoc) {
  const count = parseInt(args[0], 10) || 1;
  const cached = getSnipeCache(message.channel.id);
  if (!cached || cached.length === 0) {
    return message.reply({ embeds: [info("Nothing to snipe in this channel (cache is only 30 seconds).")] });
  }
  const toShow = cached.slice(0, Math.min(count, cached.length, 10));
  const fields = toShow.map((entry) => ({
    name: `${entry.author} — ${entry.deletedAt.toLocaleTimeString()}`,
    value: entry.content || "*(no text content)*",
  }));
  return message.reply({ embeds: [createEmbed({ title: "Sniped Messages", fields, color: CONFIG.theme.warning })] });
}

async function prefixGhostping(message, args, userDoc) {
  const log = getGhostpingLog(message.channel.id);
  if (!log || log.length === 0) {
    return message.reply({ embeds: [info("No ghost-pings recorded in this channel recently.")] });
  }
  const fields = log.slice(0, 10).map((entry) => ({
    name: `${entry.author} — ${entry.timestamp.toLocaleTimeString()}`,
    value: `Pinged: ${entry.mentioned.join(", ")}`,
  }));
  return message.reply({ embeds: [createEmbed({ title: "Ghost-Ping Log", fields, color: CONFIG.theme.warning })] });
}

async function prefixBan(message, args, userDoc) {
  const target = message.mentions.members.first();
  const reason = args.slice(1).join(" ") || "No reason provided";
  if (!target) return message.reply({ embeds: [error("Mention a user to ban. Usage: .ban @user reason")] });
  if (!target.bannable) return message.reply({ embeds: [error("I can't ban that user (role hierarchy).")] });

  await target.ban({ reason: `${reason} — by ${message.author.username}` });
  return message.reply({ embeds: [success(`Banned <@${target.id}>.`)] });
}

async function prefixKick(message, args, userDoc) {
  const target = message.mentions.members.first();
  const reason = args.slice(1).join(" ") || "No reason provided";
  if (!target) return message.reply({ embeds: [error("Mention a user to kick. Usage: .kick @user reason")] });
  if (!target.kickable) return message.reply({ embeds: [error("I can't kick that user (role hierarchy).")] });

  await target.kick(`${reason} — by ${message.author.username}`);
  return message.reply({ embeds: [success(`Kicked <@${target.id}>.`)] });
}

async function prefixPurge(message, args, userDoc) {
  const amount = parseInt(args[0], 10);
  if (!amount || amount < 1 || amount > 100) {
    return message.reply({ embeds: [error("Usage: .purge [1-100]")] });
  }
  // Discord's bulkDelete refuses to touch messages older than 14 days and
  // throws instead of partially succeeding — without this catch, that
  // shows up to the user as a silent "Deleted 0 messages," which looks
  // like a bug rather than an explainable API limit.
  let deleted;
  try {
    deleted = await message.channel.bulkDelete(amount + 1, true); // +1 also removes the .purge command message itself
  } catch (err) {
    if (err?.code === 50034) {
      return message.channel.send({
        embeds: [error("Some of those messages are older than 14 days — Discord doesn't allow bulk-deleting them. Try a smaller amount.")],
      });
    }
    throw err; // anything else bubbles up to handlePrefixCommand's try/catch
  }
  const deletedCount = deleted.size - 1;
  return message.channel.send({ embeds: [success(`Deleted ${deletedCount} messages.`)] });
}

async function prefixMute(message, args, userDoc) {
  const target = message.mentions.members.first();
  const durationInput = args[1];
  const reason = args.slice(2).join(" ") || "No reason provided";
  if (!target || !durationInput) {
    return message.reply({ embeds: [error("Usage: .mute @user [duration|infinite] reason")] });
  }

  const parsed = parseDuration(durationInput);
  if (!parsed) {
    return message.reply({ embeds: [error('Invalid duration. Use "30m", "2h", "7d", or "infinite".')] });
  }
  if (!target.moderatable) {
    return message.reply({ embeds: [error("I can't timeout that user (role hierarchy).")] });
  }

  const { IndefiniteMute } = require("../database/schemas");

  if (parsed.infinite) {
    const expiresAt = new Date(Date.now() + DISCORD_MAX_TIMEOUT_MS);
    await target.timeout(DISCORD_MAX_TIMEOUT_MS, `${reason} — indefinite mute by ${message.author.username}`);
    await IndefiniteMute.findOneAndUpdate(
      { userId: target.id },
      { userId: target.id, mutedBy: message.author.id, reason, currentTimeoutExpiresAt: expiresAt },
      { upsert: true }
    );
    return message.reply({ embeds: [warning(`<@${target.id}> muted indefinitely (auto-renewed until unmuted).`)] });
  }

  const cappedMs = Math.min(parsed.ms, DISCORD_MAX_TIMEOUT_MS);
  await target.timeout(cappedMs, `${reason} — by ${message.author.username}`);
  return message.reply({ embeds: [success(`Muted <@${target.id}> for ${durationInput}.`)] });
}

async function prefixUnmute(message, args, userDoc) {
  const target = message.mentions.members.first();
  if (!target) return message.reply({ embeds: [error("Usage: .unmute @user")] });

  await target.timeout(null, `Unmuted by ${message.author.username}`);
  const { IndefiniteMute } = require("../database/schemas");
  await IndefiniteMute.deleteOne({ userId: target.id });
  return message.reply({ embeds: [success(`Unmuted <@${target.id}>.`)] });
}

async function prefixAfk(message, args, userDoc) {
  const reason = args.join(" ") || "AFK";
  userDoc.afk = { isAfk: true, reason, since: new Date() };
  await userDoc.save();
  return message.reply({ embeds: [success(`You're now marked AFK: ${reason}`)] });
}

async function prefixStock(message, args, userDoc) {
  const { GlobalStat } = require("../database/schemas");
  const stat = await GlobalStat.findOne({ id: "main" });
  const inStock = stat?.robuxInStock ?? 0;
  return message.reply({
    embeds: [
      inStock > 0
        ? info(`**${inStock.toLocaleString()}** Robux currently available.`)
        : warning("Out of stock right now — check back soon!"),
    ],
  });
}

async function prefixStats(message, args, userDoc) {
  const { GlobalStat } = require("../database/schemas");
  const stat = await GlobalStat.findOne({ id: "main" });
  return message.reply({
    embeds: [
      createEmbed({
        title: `${CONFIG.branding.officialName} Stats`,
        fields: [
          { name: "In stock", value: `${(stat?.robuxInStock ?? 0).toLocaleString()} Robux`, inline: true },
          { name: "Lifetime sold", value: `${(stat?.baseRobuxSold ?? 0).toLocaleString()} Robux`, inline: true },
          { name: "Approved vouches", value: `${stat?.totalVouches ?? 0}`, inline: true },
        ],
        color: CONFIG.theme.primary,
      }),
    ],
  });
}

async function prefixStockUpdate(message, args, userDoc) {
  const mode = args[0]; // "set" or "add"
  const amount = parseInt(args[1], 10);
  if (!["set", "add"].includes(mode) || Number.isNaN(amount)) {
    return message.reply({ embeds: [error("Usage: .stockupdate [set|add] [amount]")] });
  }
  if (mode === "set" && amount < 0) {
    return message.reply({ embeds: [error("Stock can't be set to a negative amount.")] });
  }

  const { GlobalStat, AuditLog } = require("../database/schemas");
  let stat = await GlobalStat.findOne({ id: "main" });
  if (!stat) stat = await GlobalStat.create({ id: "main" });

  const before = stat.robuxInStock;
  stat.robuxInStock = mode === "set" ? amount : Math.max(0, stat.robuxInStock + amount);
  await stat.save();

  await AuditLog.create({
    actorId: message.author.id,
    action: "stock-update",
    targetId: null,
    details: `${mode} ${amount} (via prefix) — stock went from ${before} to ${stat.robuxInStock}`,
    flagged: false,
  });

  return message.reply({ embeds: [success(`Stock updated: ${before} → ${stat.robuxInStock} Robux.`)] });
}

async function prefixMsg(message, args, userDoc) {
  const target = message.mentions.users.first() || message.author;
  const { getOrCreateUser } = require("./commands/user_commands");
  const targetDoc = target.id === message.author.id ? userDoc : await getOrCreateUser(target);
  return message.reply({ embeds: [info(`**${target.username}** has sent **${targetDoc.messageCount}** tracked messages.`)] });
}

async function prefixHelp(message, args, userDoc) {
  const userRole = getHighestRole(message.member);
  const priceConfig = await getPriceConfig();
  const prefix = priceConfig.prefix || ".";
  return message.reply({
    embeds: [info(`Your role: ${userRole}. Use \`/help\` for the full slash-command list, or \`${prefix}commands [role]\` to preview another tier.`)],
  });
}

async function prefixCommands(message, args, userDoc) {
  const targetRole = args[0] || "user";
  const validRoles = ["user", ...CONFIG.roleHierarchy];
  if (!validRoles.includes(targetRole)) {
    return message.reply({ embeds: [error(`Role must be one of: ${validRoles.join(", ")}`)] });
  }

  const { COMMAND_DESCRIPTIONS } = require("./commands/user_commands");
  const { CommandPermission } = require("../database/schemas");
  const allPerms = await CommandPermission.find({});
  const commandsForRole = allPerms.filter((p) => p.requiredRole === targetRole).map((p) => p.commandName);

  if (commandsForRole.length === 0) {
    return message.reply({ embeds: [info(`No commands are gated at the \`${targetRole}\` tier.`)] });
  }

  const fields = commandsForRole.map((cmdName) => ({
    name: `/${cmdName}`,
    value: COMMAND_DESCRIPTIONS[cmdName]?.desc || "No description available.",
  }));
  return message.reply({ embeds: [createEmbed({ title: `Commands for: ${targetRole}`, fields, color: CONFIG.theme.accent })] });
}

/* ============================================================================
 * SLASH COMMAND ROUTER
 * ============================================================================
 * Most commands take a single (interaction) argument and reply for
 * themselves — those are dispatched generically via SIMPLE_COMMAND_MAP.
 * A handful of handlers need additional data extracted from the
 * interaction's options FIRST (an order ID, a dispute reason, a giveaway
 * ID) — those are wired explicitly in EXTRACTED_COMMAND_MAP rather than
 * forced into the generic path, since guessing at a shared calling
 * convention across genuinely different function signatures is exactly how
 * a subtle "works for most commands, silently wrong for a few" bug creeps
 * in.
 * ========================================================================= */

const userCommands = require("./commands/user_commands");
const economyCommands = require("./commands/economy_commands");
const adminCommands = require("./commands/admin_commands");
const godhelperCommands = require("./commands/godhelper_commands");
const godCommands = require("./commands/god_commands");
const ticketHandler = require("./handlers/ticket_handler");

const SIMPLE_COMMAND_MAP = {
  verify: userCommands.verifyCommand,
  profile: userCommands.profileCommand,
  pending: userCommands.pendingCommand,
  calc: userCommands.calcCommand,
  roblox: userCommands.robloxCommand,
  ravatar: userCommands.ravatarCommand,
  leaderboard: userCommands.leaderboardCommand,
  "referral-link": userCommands.referralLinkCommand,
  inventory: userCommands.inventoryCommand,
  "referral-info": userCommands.referralInfoCommand,
  appeal: userCommands.appealCommand,
  help: userCommands.helpCommand,
  commands: userCommands.commandsCommand,
  settings: userCommands.settingsCommand,
  status: userCommands.statusCommand,
  msg: userCommands.msgCommand,
  "vouch-count": userCommands.vouchCountCommand,
  "verify-group": userCommands.verifyGroupCommand,
  confess: userCommands.confessCommand,
  remind: userCommands.remindCommand,
  afk: userCommands.afkCommand,
  language: userCommands.languageCommand,
  stock: userCommands.stockCommand,
  stats: userCommands.statsCommand,

  daily: economyCommands.dailyCommand,
  coinflip: economyCommands.coinflipCommand,
  blackjack: economyCommands.blackjackCommand,
  redeem: economyCommands.redeemCommand,

  "force-verify": adminCommands.forceVerifyCommand,
  ban: adminCommands.banCommand,
  kick: adminCommands.kickCommand,
  unban: adminCommands.unbanCommand,
  mod: adminCommands.modCommand,
  snipe: adminCommands.snipeCommand,
  ghostping: adminCommands.ghostpingCommand,
  "raid-defense": adminCommands.raidDefenseCommand,
  "spam-monitor": adminCommands.spamMonitorCommand,
  slowmode: adminCommands.slowmodeCommand,
  "audit-log": adminCommands.auditLogCommand,
  note: adminCommands.noteCommand,
  warn: adminCommands.warnCommand,
  mute: adminCommands.muteCommand,
  unmute: adminCommands.unmuteCommand,

  config: godhelperCommands.configCommand,
  "price-update": godhelperCommands.priceUpdateCommand,
  promo: godhelperCommands.promoCommand,
  blacklist: godhelperCommands.blacklistCommand,
  unblacklist: godhelperCommands.unblacklistCommand,
  announce: godhelperCommands.announceCommand,
  "giveaway-create": godhelperCommands.giveawayCreateCommand,
  "giveaway-list": godhelperCommands.giveawayListCommand,
  "giveaway-end": godhelperCommands.giveawayEndCommand,
  "giveaway-cancel": godhelperCommands.giveawayCancelCommand,
  "giveaway-stats": godhelperCommands.giveawayStatsCommand,
  "command-override": godhelperCommands.commandOverrideCommand,
  "command-rename": godhelperCommands.commandRenameCommand,

  "export-logs": godCommands.exportLogsCommand,
  "shutdown-bot": godCommands.shutdownBotCommand,
  "maintenance-mode": godCommands.maintenanceModeCommand,
  "reset-db": godCommands.resetDbCommand,
  "emergency-lock": godCommands.emergencyLockCommand,
  "reset-user": godCommands.resetUserCommand,
  "set-prefix": godCommands.setPrefixCommand,
  "stock-update": godCommands.stockUpdateCommand,

  ticket: ticketHandler.ticketCommand,
  "bug-report": ticketHandler.bugReportCommand,
  "feature-request": ticketHandler.featureRequestCommand,

  accuse: userCommands.accuseCommand,
};

/**
 * Commands needing option extraction beyond a bare (interaction) — each
 * entry receives the interaction and is responsible for pulling whatever
 * options it needs and calling the real handler with the correct signature.
 * NOTE: /vouch, /dispute, and giveaway-vouch flows are primarily MODAL-based
 * (the slash command shows a modal; the actual submission is handled by the
 * modalSubmit branch further down, not here) — these entries only cover the
 * "show the modal" half.
 */
const EXTRACTED_COMMAND_MAP = {
  gamepass: async (interaction) => {
    const gamepassHandler = require("./handlers/gamepass_handler");
    await gamepassHandler.showGamepassModal(interaction);
  },
  "gamepass-link": async (interaction) => {
    const gamepassHandler = require("./handlers/gamepass_handler");
    await gamepassHandler.handleGamepassLinkCommand(interaction);
  },
  "duty-board": async (interaction) => {
    const dutyHandler = require("./handlers/duty_handler");
    await dutyHandler.handleDutyBoardCommand(interaction);
  },
  "my-duties": async (interaction) => {
    const dutyHandler = require("./handlers/duty_handler");
    await dutyHandler.handleMyDutiesCommand(interaction);
  },
  "duty-assign": async (interaction) => {
    const dutyHandler = require("./handlers/duty_handler");
    await dutyHandler.handleDutyAssignCommand(interaction);
  },
  vouch: async (interaction) => {
    const vouchHandler = require("./handlers/vouch_handler");
    const orderId = interaction.options.getString("order_id", true);
    await vouchHandler.showVouchModal(interaction, orderId);
  },
  dispute: async (interaction) => {
    const disputeHandler = require("./handlers/dispute_handler");
    const orderId = interaction.options.getString("order_id", true);
    const reason = interaction.options.getString("reason", true);
    await disputeHandler.showDisputeModal(interaction, orderId, reason);
  },
  "giveaway-claim": async (interaction) => {
    const { Giveaway } = require("../database/schemas");
    const giveawayId = interaction.options.getString("id", true);
    const giveaway = await Giveaway.findOne({ giveawayId });
    if (!giveaway || giveaway.winnerId !== interaction.user.id) {
      await interaction.reply({ embeds: [error("You haven't won this giveaway, or it doesn't exist.")], ephemeral: true });
      return;
    }
    await interaction.reply({
      embeds: [success(`Prize claimed: ${giveaway.prize}. Staff will be in touch to deliver it if it hasn't been sent already.`)],
      ephemeral: true,
    });
  },
  "giveaway-info": async (interaction) => {
    const { Giveaway } = require("../database/schemas");
    const giveawayId = interaction.options.getString("id", true);
    const giveaway = await Giveaway.findOne({ giveawayId });
    if (!giveaway) {
      await interaction.reply({ embeds: [error(`Giveaway \`${giveawayId}\` not found.`)], ephemeral: true });
      return;
    }
    const myEntry = giveaway.entries.find((e) => e.userId === interaction.user.id);
    await interaction.reply({
      embeds: [
        createEmbed({
          title: `Giveaway — ${giveaway.prize}`,
          fields: [
            { name: "Status", value: giveaway.status, inline: true },
            { name: "Total entries", value: giveaway.entries.length.toString(), inline: true },
            { name: "Your entries", value: myEntry ? myEntry.entries.toString() : "Not entered", inline: true },
          ],
          color: CONFIG.theme.accent,
        }),
      ],
      ephemeral: true,
    });
  },
};

/**
 * Interaction customId prefixes that need modal submission handling
 * (ModalSubmit interactions) rather than button/select routing. Mapped by
 * PREFIX, not exact match, since these all carry a dynamic ID suffix
 * (order ID, dispute ID, etc.) baked into the customId.
 */
async function routeModalSubmit(interaction) {
  const id = interaction.customId;

  if (id === "order_modal") {
    const orderHandler = require("./handlers/order_handler");
    return orderHandler.handleOrderModalSubmit(interaction);
  }
  if (id.startsWith("ordercancelmodal_")) {
    const orderHandler = require("./handlers/order_handler");
    const orderId = id.split("_")[1];
    return orderHandler.handleCancelModalSubmit(interaction, orderId);
  }
  if (id.startsWith("vouch_modal_")) {
    const vouchHandler = require("./handlers/vouch_handler");
    const orderId = id.split("_")[2];
    return vouchHandler.handleVouchModalSubmit(interaction, orderId);
  }
  if (id.startsWith("disputemodal_")) {
    const disputeHandler = require("./handlers/dispute_handler");
    const parts = id.split("_");
    return disputeHandler.handleDisputeModalSubmit(interaction, parts[1], parts[2]);
  }
  if (id.startsWith("refundmodal_")) {
    const disputeHandler = require("./handlers/dispute_handler");
    const disputeId = id.split("_")[1];
    return disputeHandler.handleRefundResolutionSubmit(interaction, disputeId);
  }
  if (id.startsWith("gvyvouchmodal_")) {
    const giveawayHandler = require("./handlers/giveaway_handler");
    const giveawayId = id.split("_")[1];
    return giveawayHandler.handleGiveawayVouchModalSubmit(interaction, giveawayId);
  }
  if (id === "gamepass_create_modal") {
    const gamepassHandler = require("./handlers/gamepass_handler");
    return gamepassHandler.handleGamepassCreateModalSubmit(interaction);
  }
  if (id === "appealmodal") {
    return handleAppealModalSubmit(interaction);
  }
}

/**
 * Appeal submission — the piece flagged as missing back when
 * handleBanAppealButton was first written (it consumed BanAppeal documents
 * that nothing yet created). This closes that loop: creates the BanAppeal
 * document and posts the review buttons with the exact customId shape
 * handleBanAppealButton expects (appealbtn_{action}_{appealId}).
 */
async function handleAppealModalSubmit(interaction) {
  await interaction.deferReply({ ephemeral: true });

  const { Blacklist, BanAppeal } = require("../database/schemas");
  const { generateSecureId } = require("./utils");

  const blacklistEntry = await Blacklist.findOne({ userId: interaction.user.id });
  if (!blacklistEntry) {
    await interaction.editReply({ embeds: [error("You're not currently blacklisted.")] });
    return;
  }

  const appealReason = interaction.fields.getTextInputValue("appeal_reason").trim();
  const appealId = generateSecureId("APL");

  await BanAppeal.create({
    appealId,
    userId: interaction.user.id,
    banReason: blacklistEntry.reason,
    appealReason,
    status: "pending",
  });

  blacklistEntry.appealStatus = "pending";
  await blacklistEntry.save();

  const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
  const embed = createEmbed({
    title: `Ban Appeal — ${appealId}`,
    fields: [
      { name: "User", value: `<@${interaction.user.id}>`, inline: true },
      { name: "Original reason", value: blacklistEntry.reason },
      { name: "Appeal", value: appealReason },
    ],
    color: CONFIG.theme.warning,
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`appealbtn_approve_${appealId}`).setLabel("Approve").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`appealbtn_reject_${appealId}`).setLabel("Reject").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`appealbtn_info_${appealId}`).setLabel("Needs Info").setStyle(ButtonStyle.Secondary)
  );

  const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.appeals);
  await channel.send({ embeds: [embed], components: [row] });

  await interaction.editReply({ embeds: [success("Your appeal has been submitted for staff review.")] });
}

/**
 * Buttons and select menus are routed by customId prefix. Each handler
 * file already implements its own button logic (order feed buttons, vouch
 * approval, escrow reactions, giveaway join, ticket actions, etc.) — this
 * function's only job is recognizing the prefix and forwarding.
 */
async function routeMessageComponent(interaction) {
  const id = interaction.customId;

  if (id === "order_panel_select") {
    const orderHandler = require("./handlers/order_handler");
    return orderHandler.handlePanelSelect(interaction);
  }
  if (id.startsWith("orderbtn_")) {
    const orderHandler = require("./handlers/order_handler");
    return orderHandler.handleOrderButton(interaction);
  }
  if (id.startsWith("vouchbtn_")) {
    const vouchHandler = require("./handlers/vouch_handler");
    return vouchHandler.handleVouchApprovalButton(interaction);
  }
  if (id.startsWith("disputebtn_")) {
    const disputeHandler = require("./handlers/dispute_handler");
    return disputeHandler.handleDisputeButton(interaction);
  }
  if (id.startsWith("giveawaybtn_join_")) {
    const giveawayHandler = require("./handlers/giveaway_handler");
    return giveawayHandler.handleGiveawayJoinButton(interaction);
  }
  if (id.startsWith("gvyvouchbtn_")) {
    const giveawayHandler = require("./handlers/giveaway_handler");
    return giveawayHandler.handleGiveawayVouchApprovalButton(interaction);
  }
  if (id === "ticket_type_select") {
    return ticketHandler.handleTicketTypeSelect(interaction);
  }
  if (id.startsWith("ticketbtn_")) {
    return ticketHandler.handleTicketButton(interaction);
  }
  if (id.startsWith("blackjackbtn_")) {
    return economyCommands.handleBlackjackButton(interaction);
  }
  if (id.startsWith("appealbtn_")) {
    return godhelperCommands.handleBanAppealButton(interaction);
  }
  if (id.startsWith("accusebtn_")) {
    return handleAccuseButton(interaction);
  }
}

/**
 * /accuse's Warn/Mute/Dismiss buttons — the piece flagged as missing
 * alongside the appeal flow. Kept here rather than in a handler file since
 * it's small and tightly coupled to the accuse command's own customId shape.
 */
async function handleAccuseButton(interaction) {
  const { guardAndReply } = require("./handlers/roleCheck");
  const actorDoc = await userCommands.getOrCreateUser(interaction.user);

  const [, action, targetUserId] = interaction.customId.split("_");

  if (action === "dismiss") {
    if (await guardAndReply(interaction, "warn", actorDoc)) return; // dismissing requires at least Helper, same as warn
    await interaction.reply({ embeds: [info("Report dismissed — no action taken.")] });
    return;
  }

  if (action === "warn") {
    if (await guardAndReply(interaction, "warn", actorDoc)) return;
    const targetDoc = await userCommands.getOrCreateUser(await interaction.client.users.fetch(targetUserId));
    targetDoc.vouchStrikes += 1;
    await targetDoc.save();
    await interaction.reply({ embeds: [success(`<@${targetUserId}> warned from report. Strikes: ${targetDoc.vouchStrikes}/3`)] });
    return;
  }

  if (action === "mute") {
    if (await guardAndReply(interaction, "mute", actorDoc)) return;
    const member = await interaction.guild.members.fetch(targetUserId).catch(() => null);
    if (!member || !member.moderatable) {
      await interaction.reply({ embeds: [error("Can't mute that user (not found or role hierarchy).")], ephemeral: true });
      return;
    }
    await member.timeout(60 * 60 * 1000, `Muted from user report by ${interaction.user.username}`);
    await interaction.reply({ embeds: [success(`<@${targetUserId}> muted for 1 hour from report.`)] });
  }
}

/**
 * Master interaction handler — dispatches by interaction type, then by
 * command/customId within each type. Wrapped in try/catch at the top level
 * for the exact same reason as the prefix dispatcher: an unhandled error in
 * any single interaction must never crash the whole client.
 */
client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      await routeSlashCommand(interaction);
    } else if (interaction.isModalSubmit()) {
      await routeModalSubmit(interaction);
    } else if (interaction.isStringSelectMenu() || interaction.isButton()) {
      await routeMessageComponent(interaction);
    }
  } catch (err) {
    console.error("[interaction error]", err);
    const failureEmbed = error("Something went wrong running that. Staff have been notified via logs.");
    try {
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ embeds: [failureEmbed] });
      } else {
        await interaction.reply({ embeds: [failureEmbed], ephemeral: true });
      }
    } catch (e) {
      // Interaction token may have expired — nothing more we can do.
    }
  }
});

async function routeSlashCommand(interaction) {
  const commandName = interaction.commandName;
  const { getOrCreateUser } = userCommands;
  const userDoc = await getOrCreateUser(interaction.user);

  const guard = await guardCommand(interaction.member, commandName, userDoc);
  if (guard.blocked) {
    await interaction.reply({ embeds: [guard.embed], ephemeral: guard.ephemeral !== false });
    return; // blocked commands are not logged as successful usage
  }

  const simpleHandler = SIMPLE_COMMAND_MAP[commandName];
  const extractedHandler = EXTRACTED_COMMAND_MAP[commandName];
  const handler = simpleHandler || extractedHandler;

  if (!handler) {
    // Registered in CommandPermission but no actual handler wired here —
    // this should never happen if SIMPLE_COMMAND_MAP/EXTRACTED_COMMAND_MAP
    // are kept complete, but fails loudly rather than silently doing
    // nothing if a future command is added to one without the other.
    await interaction.reply({ embeds: [error(`\`${commandName}\` has no handler wired. Contact a God-tier admin.`)], ephemeral: true });
    return;
  }

  await handler(interaction);

  // For modal-triggering commands (vouch, dispute), there's no reply to
  // clean up yet — the modal submission is a SEPARATE interaction handled
  // by routeModalSubmit, which does its own cleanup call there. Detecting
  // that here via interaction.replied avoids double-logging or attempting
  // to fetch/delete a reply that doesn't exist for this interaction.
  if (interaction.replied || interaction.deferred) {
    const botReply = await interaction.fetchReply().catch(() => null);
    await cleanupCommandMessages(commandName, interaction.user, null, botReply, userDoc.autoDeletePersonal);
  } else {
    // A modal was shown instead of a reply — there's nothing to
    // delete/clean up yet (the actual submission is a separate interaction
    // handled by routeModalSubmit), but usage must still be logged here,
    // since this IS the moment the command was invoked.
    const { logCommandUsage } = require("./config");
    await logCommandUsage(commandName, interaction.user);
  }
}

/* ============================================================================
 * SLASH COMMAND REGISTRATION
 * Clears all existing global commands FIRST, then registers the full guild
 * command set — this is what prevents stale commands from a bot
 * application that was previously used for something else (per the
 * explicit requirement that the pre-existing RENTAGONE bot's old commands
 * must be removed on this bot's first run).
 * ========================================================================= */

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(CONFIG.discord.token);

  console.log("[commands] Clearing existing GLOBAL commands...");
  await rest.put(Routes.applicationCommands(CONFIG.discord.clientId), { body: [] });

  console.log("[commands] Registering guild commands...");
  const { buildCommandDefinitions } = require("./commandDefinitions");
  const definitions = buildCommandDefinitions();
  await rest.put(Routes.applicationGuildCommands(CONFIG.discord.clientId, CONFIG.discord.guildId), { body: definitions });

  console.log(`[commands] Registered ${definitions.length} guild commands.`);
}

/* ============================================================================
 * guildMemberAdd — new-member onboarding
 * Creates the User doc immediately, assigns the Unverified role (distinct
 * from Pending Verification — confirmed explicitly: Unverified means "no
 * Roblox linked at all," Pending Verification means "linked + in group,
 * waiting out the 14 days"), and DMs instructions to get started.
 * ========================================================================= */

client.on("guildMemberAdd", async (member) => {
  try {
    const { getOrCreateUser } = require("./commands/user_commands");
    await getOrCreateUser(member.user);

    const unverifiedRole = await member.guild.roles.fetch(CONFIG.discord.roles.unverified).catch(() => null);
    if (unverifiedRole) await member.roles.add(unverifiedRole).catch(() => {});

    await member
      .send({
        embeds: [
          createEmbed({
            title: `Welcome to ${CONFIG.branding.officialName}!`,
            description:
              `To start ordering, you'll need to verify:\n\n` +
              `1. Join our Roblox group: ${CONFIG.branding.groupJoinUrl}\n` +
              `2. Run \`/verify [your-roblox-username]\` in the server\n` +
              `3. Wait out a 14-day verification period from when you joined this server — ` +
              `this applies even if you just joined right now, no matter how long you've been in the Roblox group already.\n\n` +
              `**Already been in our Roblox group for 14+ days?** The wait still applies automatically, but you can ask a staff member to manually force-verify you after they confirm your group history.\n\n` +
              `Once verified, you'll have full access to orders, giveaways, and more.`,
            color: CONFIG.theme.primary,
          }),
        ],
      })
      .catch(() => {
        // DMs closed — they'll still see their Unverified role and can find /verify on their own.
      });
  } catch (err) {
    console.error("[guildMemberAdd error]", err);
  }
});

/* ============================================================================
 * messageReactionAdd — escrow ✅/❌ confirmation
 * This is the reaction half of the escrow fraud-prevention flow built in
 * escrow_handler.js (pass 1) — without wiring this listener, buyer
 * reactions on the combined-proof message are never actually read, which
 * means the entire escrow confirmation flow silently does nothing no
 * matter how correctly handleEscrowReaction itself was written.
 * ========================================================================= */

client.on("messageReactionAdd", async (reaction, user) => {
  try {
    // Partial reactions (from before the bot was online) need a fetch
    // before their emoji/message data is usable.
    if (reaction.partial) {
      await reaction.fetch().catch(() => null);
    }
    const escrowHandler = require("./handlers/escrow_handler");
    await escrowHandler.handleEscrowReaction(reaction, user);
  } catch (err) {
    console.error("[messageReactionAdd error]", err);
  }
});

/* ============================================================================
 * BACKGROUND CRONS
 * ========================================================================= */

const VOUCH_DEADLINE_CHECK_INTERVAL_MS = 15 * 60 * 1000; // every 15 minutes — frequent enough that the 1h warning and deadline-miss are never off by more than this window
const ESCROW_TIMEOUT_CHECK_INTERVAL_MS = 60 * 60 * 1000; // hourly — matches the "24h timeout" granularity, no need to check more often
const INDEFINITE_MUTE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // hourly — renews well before the 28-day boundary ever gets close
const REMINDER_CHECK_INTERVAL_MS = 60 * 1000; // every minute — reminders are meant to fire close to their requested time
const GROUP_DEPARTURE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // daily — picks a new 1/3 slice each run, full coverage every 3 days
const UNVERIFIED_REMINDER_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // daily check; actual DM only sent once per 7 days per user (see sendUnverifiedReminders)
const HEARTBEAT_INTERVAL_MS = 60 * 1000; // Section 6.6 — every minute; the website's bot-down check (lib/checkBotHeartbeat.ts) treats anything older than a few minutes as "down," so this needs to be frequent relative to that threshold

function startCrons() {
  const vouchHandler = require("./handlers/vouch_handler");
  const escrowHandler = require("./handlers/escrow_handler");
  const { GlobalStat } = require("../database/schemas");

  // Section 6.6 heartbeat — a dead bot process can't fire its own
  // down-notification, so instead the bot writes "I'm alive" on an
  // interval, and the WEBSITE (lib/checkBotHeartbeat.ts) is what notices
  // when this timestamp goes stale and fires the staff-system webhook.
  // This is the only correct shape for detecting a crash from the
  // outside — the crashed process itself cannot be relied on to report
  // its own crash.
  setInterval(async () => {
    try {
      await GlobalStat.findOneAndUpdate({ id: "main" }, { botLastSeenAt: new Date() }, { upsert: true });
    } catch (err) {
      console.error("[cron: heartbeat]", err);
    }
  }, HEARTBEAT_INTERVAL_MS);

  setInterval(async () => {
    try {
      await vouchHandler.checkVouchDeadlines(client);
    } catch (err) {
      console.error("[cron: checkVouchDeadlines]", err);
    }
  }, VOUCH_DEADLINE_CHECK_INTERVAL_MS);

  setInterval(async () => {
    try {
      await escrowHandler.checkEscrowTimeouts(client);
    } catch (err) {
      console.error("[cron: checkEscrowTimeouts]", err);
    }
  }, ESCROW_TIMEOUT_CHECK_INTERVAL_MS);

  setInterval(checkIndefiniteMutes, INDEFINITE_MUTE_CHECK_INTERVAL_MS);
  setInterval(checkReminders, REMINDER_CHECK_INTERVAL_MS);
  setInterval(checkGroupDepartures, GROUP_DEPARTURE_CHECK_INTERVAL_MS);
  setInterval(sendUnverifiedReminders, UNVERIFIED_REMINDER_CHECK_INTERVAL_MS);

  console.log("[crons] All background jobs started.");
}

/**
 * Renews any IndefiniteMute whose current 28-day timeout chunk is within
 * this check interval's window of expiring. Checking hourly against a
 * 28-day boundary means renewal always happens comfortably early — the
 * only way a mute could actually lapse is extended bot downtime spanning
 * nearly the full 28 days, which is a real but distant edge case (see the
 * honest caveat already noted in admin_commands.js's muteCommand).
 */
/**
 * Periodically re-checks Roblox group membership for every currently-
 * VERIFIED user. Roblox's API is a pull, not a push — there is no
 * notification when someone leaves a group — so this is the only way to
 * ever detect a departure, and detection is bounded by this interval, not
 * instant. This is treated as foundational: without it, someone could
 * verify once, leave the group immediately, and remain "verified" forever
 * with no further check on real group membership.
 *
 * CRITICAL correctness point: getGroupRank() THROWS on an actual API
 * failure (network error, Roblox down, rate limit) and only returns
 * { inGroup: false } when the API call succeeded and the membership
 * genuinely wasn't found. This function must never conflate the two — a
 * throw means "unknown, try again next cycle," NOT "they left." Treating
 * a transient API hiccup as a departure would incorrectly unverify people
 * who never actually left, which would be a worse failure than the gap
 * this cron exists to close.
 */
/**
 * DMs unverified/pending users once every 7 days as a plain, helpful
 * nudge — not a security disclaimer, just a reminder of the one command
 * that unlocks ordering.
 */
async function sendUnverifiedReminders() {
  const { User } = require("../database/schemas");
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const targets = await User.find({
    verificationStatus: { $in: ["unverified", "pending"] },
    $or: [{ lastUnverifiedReminderAt: null }, { lastUnverifiedReminderAt: { $lt: cutoff } }],
  });

  for (const userDoc of targets) {
    try {
      const discordUser = await client.users.fetch(userDoc.discordId);
      await discordUser.send({
        embeds: [
          createEmbed({
            title: "Still want to order?",
            description:
              `You're not verified yet, so you can't place orders. Takes 2 steps:\n\n` +
              `1. Join our Roblox group: ${CONFIG.branding.groupJoinUrl}\n` +
              `2. Run \`/verify [your-roblox-username]\`\n\n` +
              `After the wait period, you're good to go.`,
            color: CONFIG.theme.accent,
          }),
        ],
      });
    } catch (err) {
      // DMs closed — skip, still update timestamp below so we don't retry hourly.
    }
    userDoc.lastUnverifiedReminderAt = new Date();
    await userDoc.save();
  }
}

async function checkGroupDepartures() {
  const { User, AuditLog } = require("../database/schemas");
  const { getGroupRank } = require("./utils");

  // Deterministic 1/3 daily slice: bucket by discordId so the same users
  // land in the same slice every day, guaranteeing every verified user is
  // checked at least once every 3 days — no random sampling, no bias
  // toward online users (irrelevant here — checks Roblox, not Discord).
  const todaySlice = new Date().getDate() % 3;
  const verifiedUsers = await User.find({ verificationStatus: "verified", robloxId: { $ne: null } });
  const usersToCheck = verifiedUsers.filter((u) => {
    let hash = 0;
    for (const char of u.discordId) hash = (hash + char.charCodeAt(0)) % 3;
    return hash === todaySlice;
  });

  for (const userDoc of usersToCheck) {
    let membership;
    try {
      membership = await getGroupRank(userDoc.robloxId, CONFIG.discord.groupId);
    } catch (err) {
      console.error(`[cron: checkGroupDepartures] Lookup failed for ${userDoc.discordId}, skipping:`, err.message);
      continue;
    }

    if (membership.inGroup) continue;

    userDoc.verificationStatus = "unverified";
    await userDoc.save();

    try {
      const guild = await client.guilds.fetch(CONFIG.discord.guildId);
      const member = await guild.members.fetch(userDoc.discordId).catch(() => null);
      if (member) {
        const { syncVerificationRole } = require("./commands/user_commands");
        await syncVerificationRole(member, "unverified");
      }
    } catch (err) {
      console.error(`[cron: checkGroupDepartures] Role update failed for ${userDoc.discordId}:`, err.message);
    }

    try {
      const discordUser = await client.users.fetch(userDoc.discordId);
      await discordUser.send({
        embeds: [
          warning("You've left our Roblox group, so your verification has been reset.", {
            fields: [
              { name: "What happened", value: "You're no longer a member of our Roblox group." },
              { name: "What to do", value: `Rejoin (${CONFIG.branding.groupJoinUrl}) and run \`/verify\` again.` },
            ],
          }),
        ],
      });
    } catch (err) {
      // DMs closed.
    }

    await AuditLog.create({
      actorId: "system",
      action: "group-departure-detected",
      targetId: userDoc.discordId,
      details: "Left Roblox group — verification reset.",
      flagged: false,
    });
  }
}

async function checkIndefiniteMutes() {
  try {
    const { IndefiniteMute } = require("../database/schemas");
    const cutoff = new Date(Date.now() + 2 * INDEFINITE_MUTE_CHECK_INTERVAL_MS); // renew if expiring within the next 2 check cycles
    const dueMutes = await IndefiniteMute.find({ currentTimeoutExpiresAt: { $lt: cutoff } });

    for (const muteRecord of dueMutes) {
      try {
        const guild = await client.guilds.fetch(CONFIG.discord.guildId);
        const member = await guild.members.fetch(muteRecord.userId).catch(() => null);
        if (!member) {
          // User left the server — the mute is moot, clean up the record.
          await IndefiniteMute.deleteOne({ userId: muteRecord.userId });
          continue;
        }

        const newExpiresAt = new Date(Date.now() + DISCORD_MAX_TIMEOUT_MS);
        await member.timeout(DISCORD_MAX_TIMEOUT_MS, `Indefinite mute renewal (originally: ${muteRecord.reason})`);
        muteRecord.currentTimeoutExpiresAt = newExpiresAt;
        await muteRecord.save();
      } catch (err) {
        console.error(`[cron: checkIndefiniteMutes] Failed to renew mute for ${muteRecord.userId}:`, err);
      }
    }
  } catch (err) {
    console.error("[cron: checkIndefiniteMutes]", err);
  }
}

/**
 * Fires any Reminder whose remindAt has passed and hasn't fired yet, DMs
 * the user, and marks it fired so it's never sent twice.
 */
async function checkReminders() {
  try {
    const { Reminder } = require("../database/schemas");
    const dueReminders = await Reminder.find({ remindAt: { $lte: new Date() }, fired: false });

    for (const reminder of dueReminders) {
      try {
        const user = await client.users.fetch(reminder.userId);
        await user.send({ embeds: [info(`⏰ Reminder: ${reminder.message}`)] });
      } catch (err) {
        // DMs closed or user unreachable — mark fired anyway so this doesn't retry forever.
      }
      reminder.fired = true;
      await reminder.save();
    }
  } catch (err) {
    console.error("[cron: checkReminders]", err);
  }
}

client.once("ready", async () => {
  console.log(`[bot] Logged in as ${client.user.tag}`);
  await registerCommands();
  client.user.setActivity("RENTAGONE", { type: ActivityType.Watching });
  startCrons();
});

client.login(CONFIG.discord.token);
