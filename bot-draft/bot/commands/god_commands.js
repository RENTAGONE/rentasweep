/**
 * bot/commands/god_commands.js
 * ============================================================================
 * God-only tier — not even GodHelper. Per explicit instruction: "for the
 * export part... it's for gods only not even helper I don't want lower
 * tiers getting such high level infos." CONFIG.commandPermissions gates
 * every command in this file at "god", the top of the hierarchy.
 * ========================================================================= */

const { CONFIG, createEmbed, success, error, warning } = require("../config");
const { Order, Vouch, User, Blacklist, BanAppeal, AuditLog } = require("../../database/schemas");
const { guardAndReply } = require("../handlers/roleCheck");
const { getOrCreateUser } = require("./user_commands");

/* ============================================================================
 * /export-logs
 * Generates a CSV as an in-memory string and attaches it directly to the
 * reply — no file is written to disk on the bot's host, which avoids
 * leaving exported financial/personal data sitting in a filesystem that
 * isn't part of the backup/retention plan.
 * ========================================================================= */

function toCSV(rows, columns) {
  const header = columns.join(",");
  const lines = rows.map((row) =>
    columns
      .map((col) => {
        const val = row[col] ?? "";
        const str = String(val).replace(/"/g, '""');
        return str.includes(",") || str.includes('"') || str.includes("\n") ? `"${str}"` : str;
      })
      .join(",")
  );
  return [header, ...lines].join("\n");
}

function getDateRange(rangeStr) {
  const now = new Date();
  if (rangeStr === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { $gte: start };
  }
  if (rangeStr === "week") {
    return { $gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) };
  }
  if (rangeStr === "month") {
    return { $gte: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000) };
  }
  return {}; // "all" or unrecognized — no filter
}

async function exportLogsCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "export-logs", actorDoc)) return;

  const type = interaction.options.getString("type", true);
  const range = interaction.options.getString("range") || "all";
  await interaction.deferReply({ ephemeral: true });

  const dateFilter = getDateRange(range);
  const dateQuery = Object.keys(dateFilter).length ? { createdAt: dateFilter } : {};

  let csv, filename;

  if (type === "orders") {
    const orders = await Order.find(dateQuery).lean();
    csv = toCSV(orders, ["orderId", "userId", "roblox", "priceBDT", "status", "method", "paymentMethod", "source", "createdAt", "deliveredAt"]);
    filename = "orders-export.csv";
  } else if (type === "vouches") {
    const vouches = await Vouch.find(dateQuery).lean();
    csv = toCSV(vouches, ["userId", "orderId", "rating", "approved", "createdAt"]);
    filename = "vouches-export.csv";
  } else if (type === "strikes") {
    const users = await User.find({ vouchStrikes: { $gt: 0 } }).lean();
    csv = toCSV(users, ["discordId", "discordUsername", "vouchStrikes"]);
    filename = "strikes-export.csv";
  } else if (type === "bans") {
    const bans = await Blacklist.find(dateQuery).lean();
    csv = toCSV(bans, ["userId", "reason", "strikeCount", "blacklistedBy", "appealStatus", "createdAt"]);
    filename = "bans-export.csv";
  } else if (type === "appeals") {
    const appeals = await BanAppeal.find(dateQuery).lean();
    csv = toCSV(appeals, ["appealId", "userId", "banReason", "status", "createdAt"]);
    filename = "appeals-export.csv";
  } else {
    await interaction.editReply({ embeds: [error("Type must be one of: orders, vouches, strikes, bans, appeals, all")] });
    return;
  }

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "export-logs",
    targetId: null,
    details: `Exported ${type} (${range})`,
    flagged: true, // exports of user/financial data are always worth a visible trail
  });

  const { AttachmentBuilder } = require("discord.js");
  const attachment = new AttachmentBuilder(Buffer.from(csv, "utf-8"), { name: filename });

  await interaction.editReply({ embeds: [success(`Export ready: ${type} (${range})`)], files: [attachment] });
}

/* ============================================================================
 * /shutdown-bot
 * ========================================================================= */

async function shutdownBotCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "shutdown-bot", actorDoc)) return;

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "bot-shutdown",
    targetId: null,
    details: "Manual shutdown via /shutdown-bot",
    flagged: true,
  });

  await interaction.reply({ embeds: [warning("Shutting down. The web admin panel remains available for manual order fulfillment while the bot is offline.")] });

  // Graceful shutdown: give Discord a moment to actually send the reply
  // before the process exits, and destroy the client cleanly rather than
  // just calling process.exit() immediately.
  setTimeout(async () => {
    await interaction.client.destroy();
    process.exit(0);
  }, 2000);
}

/* ============================================================================
 * /maintenance-mode
 * Maintenance state lives in PriceConfig-adjacent storage — reusing
 * GlobalStat's pattern of a singleton document rather than adding yet
 * another collection for a single boolean + reason + timestamp.
 * ========================================================================= */

async function maintenanceModeCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "maintenance-mode", actorDoc)) return;

  const enabled = interaction.options.getBoolean("enabled", true);
  const reason = interaction.options.getString("reason") || "general";
  const durationStr = interaction.options.getString("duration") || null;

  const { getMaintenanceState, setMaintenanceState } = require("../index");
  setMaintenanceState({ enabled, reason, durationStr, setAt: new Date(), setBy: interaction.user.id });

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "maintenance-mode-toggle",
    targetId: null,
    details: `${enabled ? "Enabled" : "Disabled"}: ${reason}${durationStr ? ` for ${durationStr}` : ""}`,
    flagged: false,
  });

  if (enabled) {
    const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.announcements);
    await channel.send({
      embeds: [
        warning(`🔧 MAINTENANCE MODE: ${reason}`, {
          fields: durationStr ? [{ name: "Expected duration", value: durationStr }] : [],
        }),
      ],
    });
  }

  await interaction.reply({ embeds: [success(`Maintenance mode ${enabled ? "enabled" : "disabled"}.`)] });
}

/* ============================================================================
 * /reset-db — requires typed confirmation, not just a button click, since
 * this is the single most destructive command in the entire bot.
 * ========================================================================= */

async function resetDbCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "reset-db", actorDoc)) return;

  const confirmation = interaction.options.getString("confirm", true);
  if (confirmation !== "CONFIRM RESET") {
    await interaction.reply({
      embeds: [error('You must type exactly "CONFIRM RESET" (case-sensitive) in the confirm field to proceed. Nothing was changed.')],
      ephemeral: true,
    });
    return;
  }

  await interaction.reply({
    embeds: [
      warning(
        "This command requires a manual database backup BEFORE running, per the mandatory backup policy. " +
          "This bot does not perform the reset itself — run your backup script, then use your MongoDB provider's " +
          "dashboard or `mongosh` directly to drop collections. This command only LOGS your confirmed intent " +
          "to do so, for audit purposes, since destructive database operations should not be a single Discord " +
          "button press away from execution."
      ),
    ],
    ephemeral: true,
  });

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "reset-db-confirmed-intent",
    targetId: null,
    details: "Owner confirmed intent to reset the database. Actual reset must be performed manually outside Discord.",
    flagged: true,
  });
}

/* ============================================================================
 * /emergency-lock
 * ========================================================================= */

async function emergencyLockCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "emergency-lock", actorDoc)) return;

  await interaction.deferReply();

  const textChannels = interaction.guild.channels.cache.filter((c) => c.isTextBased() && !c.isThread());
  let lockedCount = 0;
  for (const [, channel] of textChannels) {
    try {
      await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: false });
      lockedCount++;
    } catch (e) {
      // Skip channels we can't edit.
    }
  }

  const { setMaintenanceState } = require("../index");
  setMaintenanceState({ enabled: true, reason: "Emergency lockdown", durationStr: null, setAt: new Date(), setBy: interaction.user.id });

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "emergency-lock",
    targetId: interaction.guild.id,
    details: `Locked ${lockedCount} channels and enabled maintenance mode`,
    flagged: true,
  });

  await interaction.editReply({ embeds: [warning(`🚨 EMERGENCY LOCKDOWN: ${lockedCount} channels locked, maintenance mode enabled.`)] });
}

/* ============================================================================
 * /reset-user — God tier only, field-specific. This is deliberately NOT a
 * single "wipe this user" button: it takes a `field` option so staff must
 * explicitly choose what to clear (coins, Robux purchase history, message
 * count, strikes, or "all" as an explicit opt-in to everything at once).
 * Every reset is written to AuditLog with flagged: true and the PRE-RESET
 * value recorded, since "what did this used to be" is exactly the question
 * that matters if a reset turns out to have been a mistake.
 * ========================================================================= */

const RESETTABLE_FIELDS = {
  coins: { label: "Coins balance", defaultValue: 0 },
  "robux-history": { label: "Total Robux purchased (tier resets to Bronze)", defaultValue: 0 },
  "message-count": { label: "Message count", defaultValue: 0 },
  strikes: { label: "Vouch strikes", defaultValue: 0 },
  "referral-earnings": { label: "Referral Robux earned", defaultValue: 0 },
  all: { label: "ALL of the above", defaultValue: null },
};

/* ============================================================================
 * /stock-update (God tier) — sets or adjusts current Robux inventory.
 * Public /stock (user tier, in user_commands.js) reads the same GlobalStat
 * document. Stock is also decremented automatically on order delivery
 * (see order_handler.js's handleDeliver) so it reflects real depletion
 * without staff needing to manually update it after every single sale.
 * ========================================================================= */

async function stockUpdateCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "stock-update", actorDoc)) return;

  const { GlobalStat } = require("../../database/schemas");
  const mode = interaction.options.getString("mode", true); // "set" or "add"
  const amount = interaction.options.getInteger("amount", true);

  if (amount < 0 && mode === "set") {
    await interaction.reply({ embeds: [error("Stock can't be set to a negative amount.")], ephemeral: true });
    return;
  }

  let stat = await GlobalStat.findOne({ id: "main" });
  if (!stat) stat = await GlobalStat.create({ id: "main" });

  const before = stat.robuxInStock;
  if (mode === "set") {
    stat.robuxInStock = amount;
  } else {
    stat.robuxInStock = Math.max(0, stat.robuxInStock + amount); // "add" can be negative to subtract, but never below 0
  }
  await stat.save();

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "stock-update",
    targetId: null,
    details: `${mode} ${amount} — stock went from ${before} to ${stat.robuxInStock}`,
    flagged: false,
  });

  await interaction.reply({
    embeds: [success(`Stock updated: ${before} → ${stat.robuxInStock} Robux.`)],
  });
}

async function resetUserCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "reset-user", actorDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const field = interaction.options.getString("field", true);

  if (!RESETTABLE_FIELDS[field]) {
    await interaction.reply({
      embeds: [error(`Field must be one of: ${Object.keys(RESETTABLE_FIELDS).join(", ")}`)],
      ephemeral: true,
    });
    return;
  }

  const targetDoc = await getOrCreateUser(targetUser);
  const { calculateTier } = require("../../database/schemas");

  // Snapshot pre-reset values for the audit trail before mutating anything.
  const before = {
    coins: targetDoc.coins,
    totalRobuxPurchased: targetDoc.totalRobuxPurchased,
    messageCount: targetDoc.messageCount,
    vouchStrikes: targetDoc.vouchStrikes,
    referralRobuxEarned: targetDoc.referralRobuxEarned,
  };

  const applyReset = (f) => {
    if (f === "coins") targetDoc.coins = 0;
    if (f === "robux-history") {
      targetDoc.totalRobuxPurchased = 0;
      targetDoc.totalSpent = 0;
      targetDoc.tier = calculateTier(0);
    }
    if (f === "message-count") targetDoc.messageCount = 0;
    if (f === "strikes") targetDoc.vouchStrikes = 0;
    if (f === "referral-earnings") targetDoc.referralRobuxEarned = 0;
  };

  if (field === "all") {
    ["coins", "robux-history", "message-count", "strikes", "referral-earnings"].forEach(applyReset);
  } else {
    applyReset(field);
  }

  await targetDoc.save();

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "reset-user",
    targetId: targetUser.id,
    details: `Field: ${field}. Before: ${JSON.stringify(before)}`,
    flagged: true,
  });

  await interaction.reply({
    embeds: [
      warning(`Reset \`${field}\` for <@${targetUser.id}>.`, {
        fields: [{ name: "Logged", value: "Pre-reset values are recorded in the audit log in case this needs to be reversed manually." }],
      }),
    ],
  });
}

/* ============================================================================
 * /set-prefix — changes the bot's prefix-command trigger (e.g. `.` -> `>`).
 * Stored in PriceConfig alongside other live-tunable settings so bot/index.js's
 * message listener can read the CURRENT prefix on every message rather than
 * having it fixed at startup — this is what makes the change take effect
 * immediately with no restart.
 * ========================================================================= */

async function setPrefixCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "set-prefix", actorDoc)) return;

  const newPrefix = interaction.options.getString("prefix", true);

  if (newPrefix.length > 3 || newPrefix.includes(" ")) {
    await interaction.reply({
      embeds: [error("Prefix must be 1-3 characters with no spaces.")],
      ephemeral: true,
    });
    return;
  }

  const { PriceConfig } = require("../../database/schemas");
  const priceConfig = await PriceConfig.findOne({ id: "main" });
  if (!priceConfig) {
    await interaction.reply({ embeds: [error("PriceConfig hasn't been initialized yet.")], ephemeral: true });
    return;
  }

  const oldPrefix = priceConfig.prefix || ".";
  priceConfig.prefix = newPrefix;
  priceConfig.updatedBy = interaction.user.id;
  priceConfig.updatedAt = new Date();
  await priceConfig.save();

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "set-prefix",
    targetId: null,
    details: `Changed from "${oldPrefix}" to "${newPrefix}"`,
    flagged: false,
  });

  await interaction.reply({ embeds: [success(`Prefix changed from \`${oldPrefix}\` to \`${newPrefix}\`. Takes effect immediately.`)] });
}

module.exports = {
  exportLogsCommand,
  shutdownBotCommand,
  maintenanceModeCommand,
  resetDbCommand,
  emergencyLockCommand,
  resetUserCommand,
  setPrefixCommand,
};
