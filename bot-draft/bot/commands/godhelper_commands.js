/**
 * bot/commands/godhelper_commands.js
 * ============================================================================
 * GodHelper tier: senior management. Live pricing/config edits, promo code
 * management, manual blacklisting, announcements, and giveaway lifecycle
 * management (creation lives here; join/claim are user-tier, in
 * giveaway_handler.js, built in pass 3).
 * ========================================================================= */

const { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const { CONFIG, createEmbed, success, error, info, warning } = require("../config");
const { Promo, AuditLog, BanAppeal, PriceConfig } = require("../../database/schemas");
const { generateSecureId } = require("../utils");
const { guardAndReply } = require("../handlers/roleCheck");
const { blacklistUser } = require("../handlers/vouch_handler");
const { getOrCreateUser } = require("./user_commands");

/* ============================================================================
 * /config — view or edit live pricing/settings
 * Editable fields map directly to PriceConfig schema fields (see
 * database/schemas.ts's IPriceConfig) — this command is intentionally
 * generic (field name + new value) rather than one subcommand per setting,
 * so adding a new tunable field to PriceConfig doesn't require a matching
 * new subcommand here.
 * ========================================================================= */

const EDITABLE_CONFIG_FIELDS = {
  baseBDT: "number",
  baseUSD: "number",
  referralRobuxPer500: "number",
  verificationGroupDays: "number",
  vouchDeadlineHours: "number",
  vouchStrikesLimit: "number",
  escrowTimeoutHours: "number",
  inactivityCancelHours: "number",
  "paymentNumbers.bKash": "string",
  "paymentNumbers.nagad": "string",
  "paymentNumbers.crypto": "string",
};

/* ============================================================================
 * /price-update — dedicated, friendlier wrapper around updating the base
 * Robux rate specifically (100 Robux = X BDT = Y USD). Functionally
 * identical to /config set field:baseBDT and field:baseUSD, but doesn't
 * require remembering the exact field name string — this is the single
 * most frequently-changed setting in the whole system (Robux market rates
 * move often), so it gets its own guided command rather than making staff
 * use the generic config editor every time.
 * ========================================================================= */

async function priceUpdateCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "price-update", actorDoc)) return;

  const bdt = interaction.options.getNumber("bdt");
  const usd = interaction.options.getNumber("usd");

  if (bdt === null && usd === null) {
    await interaction.reply({ embeds: [error("Provide at least one of `bdt` or `usd`.")], ephemeral: true });
    return;
  }
  if ((bdt !== null && bdt <= 0) || (usd !== null && usd <= 0)) {
    await interaction.reply({ embeds: [error("Price values must be greater than 0.")], ephemeral: true });
    return;
  }

  const { PriceConfig } = require("../../database/schemas");
  const priceConfig = await PriceConfig.findOne({ id: "main" });
  if (!priceConfig) {
    await interaction.reply({ embeds: [error("PriceConfig hasn't been initialized yet.")], ephemeral: true });
    return;
  }

  const before = { baseBDT: priceConfig.baseBDT, baseUSD: priceConfig.baseUSD };
  if (bdt !== null) priceConfig.baseBDT = bdt;
  if (usd !== null) priceConfig.baseUSD = usd;
  priceConfig.updatedBy = interaction.user.id;
  priceConfig.updatedAt = new Date();
  await priceConfig.save();

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "price-update",
    targetId: null,
    details: `Base rate changed: ${before.baseBDT} BDT / $${before.baseUSD} -> ${priceConfig.baseBDT} BDT / $${priceConfig.baseUSD} (per ${priceConfig.baseRobuxUnit} Robux)`,
    flagged: false,
  });

  await interaction.reply({
    embeds: [
      success(`Base price updated — takes effect immediately, everywhere.`, {
        fields: [
          { name: "New rate", value: `${priceConfig.baseRobuxUnit} Robux = ${priceConfig.baseBDT} BDT / $${priceConfig.baseUSD}` },
        ],
      }),
    ],
  });
}

async function configCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "config", actorDoc)) return;

  const sub = interaction.options.getSubcommand();

  if (sub === "view") {
    const priceConfig = await PriceConfig.findOne({ id: "main" });
    if (!priceConfig) {
      await interaction.reply({ embeds: [error("PriceConfig hasn't been initialized yet.")], ephemeral: true });
      return;
    }
    const fields = [
      { name: "Base rate", value: `${priceConfig.baseRobuxUnit} Robux = ${priceConfig.baseBDT} BDT / $${priceConfig.baseUSD}` },
      { name: "bKash number", value: priceConfig.paymentNumbers.bKash || "Not set" },
      { name: "Nagad number", value: priceConfig.paymentNumbers.nagad || "Not set" },
      { name: "Crypto address", value: priceConfig.paymentNumbers.crypto || "Not set" },
      { name: "Referral rate", value: `${priceConfig.referralRobuxPer500} Robux per 500 purchased` },
      { name: "Group verification days", value: priceConfig.verificationGroupDays.toString() },
      { name: "Vouch deadline", value: `${priceConfig.vouchDeadlineHours}h` },
      { name: "Vouch strikes limit", value: priceConfig.vouchStrikesLimit.toString() },
      { name: "Escrow timeout", value: `${priceConfig.escrowTimeoutHours}h` },
      { name: "Inactivity auto-cancel", value: `${priceConfig.inactivityCancelHours}h` },
    ];
    await interaction.reply({ embeds: [createEmbed({ title: "Current Live Config", fields, color: CONFIG.theme.accent })], ephemeral: true });
    return;
  }

  if (sub === "set") {
    const field = interaction.options.getString("field", true);
    const value = interaction.options.getString("value", true);

    if (!EDITABLE_CONFIG_FIELDS[field]) {
      await interaction.reply({
        embeds: [error(`Unknown field. Valid fields: ${Object.keys(EDITABLE_CONFIG_FIELDS).join(", ")}`)],
        ephemeral: true,
      });
      return;
    }

    const priceConfig = await PriceConfig.findOne({ id: "main" });
    if (!priceConfig) {
      await interaction.reply({ embeds: [error("PriceConfig hasn't been initialized yet.")], ephemeral: true });
      return;
    }

    const expectedType = EDITABLE_CONFIG_FIELDS[field];
    let parsedValue = value;
    if (expectedType === "number") {
      parsedValue = parseFloat(value);
      if (Number.isNaN(parsedValue) || parsedValue < 0) {
        await interaction.reply({ embeds: [error("Value must be a non-negative number for this field.")], ephemeral: true });
        return;
      }
    }

    // Handle dotted paths (paymentNumbers.bKash) vs top-level fields.
    if (field.includes(".")) {
      const [parent, child] = field.split(".");
      priceConfig[parent][child] = parsedValue;
    } else {
      priceConfig[field] = parsedValue;
    }
    priceConfig.updatedBy = interaction.user.id;
    priceConfig.updatedAt = new Date();
    await priceConfig.save();

    await AuditLog.create({
      actorId: interaction.user.id,
      action: "config-change",
      targetId: field,
      details: `Set to: ${value}`,
      flagged: false,
    });

    await interaction.reply({ embeds: [success(`Updated \`${field}\` to \`${value}\`. This takes effect immediately, everywhere.`)], ephemeral: true });
  }
}

/* ============================================================================
 * /promo
 * ========================================================================= */

async function promoCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "promo", actorDoc)) return;

  const sub = interaction.options.getSubcommand();

  if (sub === "create") {
    const type = interaction.options.getString("type", true); // discount | robux | coins | giveaway-entry
    const value = interaction.options.getInteger("value", true);
    const maxUsesRaw = interaction.options.getInteger("max_uses"); // omit or 0 = unlimited
    const durationHours = interaction.options.getInteger("duration_hours"); // omit = never expires
    const targetGiveawayId = interaction.options.getString("giveaway_id"); // required only for giveaway-entry
    let code = interaction.options.getString("code");

    if (type === "giveaway-entry" && !targetGiveawayId) {
      await interaction.reply({
        embeds: [error("giveaway_id is required when type is giveaway-entry.")],
        ephemeral: true,
      });
      return;
    }

    if (!code) {
      code = `PROMO-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    } else {
      code = code.toUpperCase();
    }

    const existing = await Promo.findOne({ code });
    if (existing) {
      await interaction.reply({ embeds: [error(`Code \`${code}\` already exists.`)], ephemeral: true });
      return;
    }

    const maxUses = !maxUsesRaw || maxUsesRaw <= 0 ? null : maxUsesRaw;
    const expiresAt = durationHours ? new Date(Date.now() + durationHours * 60 * 60 * 1000) : null;

    await Promo.create({
      code,
      type,
      value,
      targetGiveawayId: type === "giveaway-entry" ? targetGiveawayId : null,
      maxUses,
      uses: 0,
      expiresAt,
      active: true,
      createdBy: interaction.user.id,
    });

    await interaction.reply({
      embeds: [
        success(`Promo code created.`, {
          fields: [
            { name: "Code", value: code },
            { name: "Type", value: type },
            { name: "Value", value: value.toString() },
            { name: "Max uses", value: maxUses === null ? "Unlimited" : maxUses.toString() },
            { name: "Expires", value: expiresAt ? `<t:${Math.floor(expiresAt.getTime() / 1000)}:R>` : "Never" },
          ],
        }),
      ],
    });
    return;
  }

  if (sub === "delete") {
    const code = interaction.options.getString("code", true).toUpperCase();
    const promo = await Promo.findOne({ code });
    if (!promo) {
      await interaction.reply({ embeds: [error(`Code \`${code}\` not found.`)], ephemeral: true });
      return;
    }
    promo.active = false;
    await promo.save();
    await interaction.reply({ embeds: [success(`Code \`${code}\` deactivated.`)] });
  }
}

/* ============================================================================
 * /blacklist — manual blacklist (reuses the same function the auto-strike
 * path calls, so both paths behave identically)
 * ========================================================================= */

async function blacklistCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "blacklist", actorDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason", true);

  await blacklistUser(interaction.client, targetUser.id, reason, interaction.user.id);

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "manual-blacklist",
    targetId: targetUser.id,
    details: reason,
    flagged: true,
  });

  await interaction.reply({ embeds: [success(`<@${targetUser.id}> has been blacklisted.`, { fields: [{ name: "Reason", value: reason }] })] });
}

/* ============================================================================
 * /unblacklist — same tier as /blacklist (godHelper). Distinct from the
 * appeal-approval path in handleBanAppealButton below — this is a direct
 * manual override for when staff want to lift a blacklist without going
 * through the formal appeal flow (e.g. the blacklist was a mistake in the
 * first place). Both paths converge on the same Blacklist document, so a
 * user unblacklisted either way ends up in an identical state.
 * ========================================================================= */

async function unblacklistCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "unblacklist", actorDoc)) return;

  const { Blacklist } = require("../../database/schemas");
  const targetUser = interaction.options.getUser("user", true);
  const entry = await Blacklist.findOne({ userId: targetUser.id });
  if (!entry) {
    await interaction.reply({ embeds: [error("That user isn't currently blacklisted.")], ephemeral: true });
    return;
  }

  entry.appealStatus = "approved";
  await entry.save();

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "manual-unblacklist",
    targetId: targetUser.id,
    details: "",
    flagged: false,
  });

  await interaction.reply({ embeds: [success(`<@${targetUser.id}> has been removed from the blacklist.`)] });
}

/* ============================================================================
 * /announce
 * ========================================================================= */

async function announceCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "announce", actorDoc)) return;

  const title = interaction.options.getString("title", true);
  const content = interaction.options.getString("content", true);

  const embed = createEmbed({ title, description: content, color: CONFIG.theme.primary });
  const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.announcements);
  await channel.send({ embeds: [embed] });

  await interaction.reply({ embeds: [success("Announcement posted.")], ephemeral: true });
}

/* ============================================================================
 * GIVEAWAY MANAGEMENT (creation + lifecycle; join/claim in giveaway_handler.js)
 * ========================================================================= */

async function giveawayCreateCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "giveaway-create", actorDoc)) return;

  const { createGiveaway } = require("../handlers/giveaway_handler");
  await createGiveaway(interaction);
}

async function giveawayListCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "giveaway-list", actorDoc)) return;

  const { Giveaway } = require("../../database/schemas");
  const active = await Giveaway.find({ status: "active" }).sort({ endsAt: 1 });

  if (active.length === 0) {
    await interaction.reply({ embeds: [info("No active giveaways.")], ephemeral: true });
    return;
  }

  const fields = active.map((g) => ({
    name: `${g.giveawayId} — ${g.prize}`,
    value: `Ends: <t:${Math.floor(new Date(g.endsAt).getTime() / 1000)}:R> — Entries: ${g.entries.length}`,
  }));

  await interaction.reply({ embeds: [createEmbed({ title: "Active Giveaways", fields, color: CONFIG.theme.primary })], ephemeral: true });
}

async function giveawayEndCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "giveaway-end", actorDoc)) return;

  const { endGiveaway } = require("../handlers/giveaway_handler");
  const giveawayId = interaction.options.getString("id", true);
  await endGiveaway(interaction, giveawayId, false);
}

async function giveawayCancelCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "giveaway-cancel", actorDoc)) return;

  const { cancelGiveaway } = require("../handlers/giveaway_handler");
  const giveawayId = interaction.options.getString("id", true);
  const reason = interaction.options.getString("reason", true);
  await cancelGiveaway(interaction, giveawayId, reason);
}

async function giveawayStatsCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "giveaway-stats", actorDoc)) return;

  const { Giveaway } = require("../../database/schemas");
  const giveawayId = interaction.options.getString("id", true);
  const giveaway = await Giveaway.findOne({ giveawayId });

  if (!giveaway) {
    await interaction.reply({ embeds: [error(`Giveaway \`${giveawayId}\` not found.`)], ephemeral: true });
    return;
  }

  const totalEntries = giveaway.entries.reduce((sum, e) => sum + e.entries, 0);
  const fields = [
    { name: "Prize", value: giveaway.prize },
    { name: "Unique participants", value: giveaway.entries.length.toString(), inline: true },
    { name: "Total weighted entries", value: totalEntries.toString(), inline: true },
    { name: "Status", value: giveaway.status, inline: true },
  ];

  await interaction.reply({ embeds: [createEmbed({ title: `Stats — ${giveawayId}`, fields, color: CONFIG.theme.accent })], ephemeral: true });
}

/* ============================================================================
 * BAN APPEAL REVIEW (button handler, not a slash command — triggered from
 * #appeals per the appeal flow)
 * ========================================================================= */

async function handleBanAppealButton(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "ban-appeal-review", actorDoc)) return;

  const [, action, appealId] = interaction.customId.split("_");
  const appeal = await BanAppeal.findOne({ appealId });
  if (!appeal) {
    await interaction.reply({ embeds: [error("Appeal not found.")], ephemeral: true });
    return;
  }

  if (action === "approve") {
    if (!appeal.approvals.includes(interaction.user.id)) appeal.approvals.push(interaction.user.id);

    // Needs 2 GodHelper+ approvals OR 1 exact God-role approval to resolve.
    // We check the exact God role rather than "godHelper or above" via
    // hasPermission() here specifically because a single God approval
    // should be sufficient on its own, while GodHelper approvals need to
    // accumulate to 2 — these are different thresholds, so a simple
    // tier-comparison helper doesn't fit; checking the literal role ID is
    // the correct approach for this specific rule.
    const isGodExact = interaction.member.roles.cache.has(CONFIG.discord.roles.god);

    if (isGodExact || appeal.approvals.length >= 2) {
      appeal.status = "approved";
      appeal.resolvedAt = new Date();
      await appeal.save();

      const { Blacklist } = require("../../database/schemas");
      await Blacklist.findOneAndUpdate({ userId: appeal.userId }, { appealStatus: "approved" });

      await interaction.reply({ embeds: [success(`Appeal \`${appealId}\` approved. <@${appeal.userId}> has been unblacklisted.`)] });
      return;
    }

    await appeal.save();
    await interaction.reply({
      embeds: [info(`Approval recorded (${appeal.approvals.length}/2 needed, or 1 God approval).`)],
      ephemeral: true,
    });
    return;
  }

  if (action === "reject") {
    if (!appeal.rejections.includes(interaction.user.id)) appeal.rejections.push(interaction.user.id);
    appeal.status = "rejected";
    appeal.resolvedAt = new Date();
    await appeal.save();
    await interaction.reply({ embeds: [error(`Appeal \`${appealId}\` rejected.`)] });
    return;
  }

  if (action === "info") {
    appeal.status = "needs-info";
    await appeal.save();
    await interaction.reply({ embeds: [info(`Marked appeal \`${appealId}\` as needing more information.`)] });
  }
}

/* ============================================================================
 * /command-override — block a command for a specific role or specific user,
 * on top of the command's normal minimum-role requirement. Reads/writes the
 * exact same CommandOverride collection the website's drag-and-drop editor
 * uses, so there is one source of truth regardless of which surface made
 * the change — a block created here shows up on the website instantly and
 * vice versa, same principle as PriceConfig and CommandPermission.
 * ========================================================================= */

/* ============================================================================
 * /command-rename — DISPLAY NAME ONLY. Does not touch permissions, does
 * not change what a user actually types in Discord's slash picker (that's
 * a Discord-side registration limit, not a choice), only what /help,
 * /commands, and this bot's own generated text call it.
 * ========================================================================= */

async function commandRenameCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "command-rename", actorDoc)) return;

  const { CommandAlias, CommandPermission } = require("../../database/schemas");
  const sub = interaction.options.getSubcommand();

  if (sub === "set") {
    const commandName = interaction.options.getString("command", true);
    const displayName = interaction.options.getString("display_name", true);

    const exists = await CommandPermission.findOne({ commandName });
    if (!exists) {
      await interaction.reply({ embeds: [error(`\`${commandName}\` isn't a real command name.`)], ephemeral: true });
      return;
    }

    await CommandAlias.findOneAndUpdate(
      { commandName },
      { commandName, displayName, updatedBy: interaction.user.id, updatedAt: new Date() },
      { upsert: true }
    );

    await interaction.reply({
      embeds: [
        success(`Display name updated.`, {
          fields: [
            { name: "Real command (still typed as-is in Discord)", value: `/${commandName}` },
            { name: "New display name", value: displayName },
          ],
        }),
      ],
    });
    return;
  }

  if (sub === "reset") {
    const commandName = interaction.options.getString("command", true);
    await CommandAlias.deleteOne({ commandName });
    await interaction.reply({ embeds: [success(`Display name for \`${commandName}\` reset to default.`)] });
  }
}

async function commandOverrideCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "command-override", actorDoc)) return;

  const { CommandOverride, HARD_LOCKED_GOD_COMMANDS } = require("../../database/schemas");
  const sub = interaction.options.getSubcommand();

  if (sub === "block-role") {
    const commandName = interaction.options.getString("command", true);
    const roleName = interaction.options.getString("role", true);
    const reason = interaction.options.getString("reason") || "";

    if (HARD_LOCKED_GOD_COMMANDS.includes(commandName)) {
      await interaction.reply({ embeds: [error(`\`${commandName}\` is hard-locked to God tier and can't be overridden.`)], ephemeral: true });
      return;
    }
    if (!CONFIG.roleHierarchy.includes(roleName)) {
      await interaction.reply({ embeds: [error(`Role must be one of: ${CONFIG.roleHierarchy.join(", ")}`)], ephemeral: true });
      return;
    }

    await CommandOverride.findOneAndUpdate(
      { commandName, type: "role", roleId: roleName, userId: null },
      { commandName, type: "role", roleId: roleName, userId: null, reason, createdBy: interaction.user.id },
      { upsert: true }
    );

    const { invalidatePermissionCache } = require("../utils");
    invalidatePermissionCache();

    await interaction.reply({ embeds: [success(`\`${commandName}\` is now blocked for the \`${roleName}\` role.`)] });
    return;
  }

  if (sub === "block-user") {
    const commandName = interaction.options.getString("command", true);
    const targetUser = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason") || "";

    if (HARD_LOCKED_GOD_COMMANDS.includes(commandName)) {
      await interaction.reply({ embeds: [error(`\`${commandName}\` is hard-locked to God tier and can't be overridden.`)], ephemeral: true });
      return;
    }

    await CommandOverride.findOneAndUpdate(
      { commandName, type: "user", userId: targetUser.id, roleId: null },
      { commandName, type: "user", userId: targetUser.id, roleId: null, reason, createdBy: interaction.user.id },
      { upsert: true }
    );

    await interaction.reply({ embeds: [success(`\`${commandName}\` is now blocked for <@${targetUser.id}>.`)] });
    return;
  }

  if (sub === "unblock") {
    const commandName = interaction.options.getString("command", true);
    const roleName = interaction.options.getString("role");
    const targetUser = interaction.options.getUser("user");

    if (!roleName && !targetUser) {
      await interaction.reply({ embeds: [error("Specify either a role or a user to unblock.")], ephemeral: true });
      return;
    }

    const query = roleName
      ? { commandName, type: "role", roleId: roleName }
      : { commandName, type: "user", userId: targetUser.id };

    const result = await CommandOverride.deleteOne(query);
    if (result.deletedCount === 0) {
      await interaction.reply({ embeds: [error("No matching override found.")], ephemeral: true });
      return;
    }

    const { invalidatePermissionCache } = require("../utils");
    invalidatePermissionCache();

    await interaction.reply({ embeds: [success(`Override removed for \`${commandName}\`.`)] });
    return;
  }

  if (sub === "list") {
    const commandName = interaction.options.getString("command");
    const query = commandName ? { commandName } : {};
    const overrides = await CommandOverride.find(query).limit(25);

    if (overrides.length === 0) {
      await interaction.reply({ embeds: [info("No active overrides found.")], ephemeral: true });
      return;
    }

    const fields = overrides.map((o) => ({
      name: `${o.commandName} — blocks ${o.type === "role" ? `role \`${o.roleId}\`` : `<@${o.userId}>`}`,
      value: o.reason || "*(no reason given)*",
    }));

    await interaction.reply({ embeds: [createEmbed({ title: "Active Command Overrides", fields, color: CONFIG.theme.warning })], ephemeral: true });
  }
}

module.exports = {
  configCommand,
  promoCommand,
  blacklistCommand,
  unblacklistCommand,
  announceCommand,
  giveawayCreateCommand,
  giveawayListCommand,
  giveawayEndCommand,
  giveawayCancelCommand,
  giveawayStatsCommand,
  handleBanAppealButton,
  commandOverrideCommand,
  commandRenameCommand,
  priceUpdateCommand,
};
