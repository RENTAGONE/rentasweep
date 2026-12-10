/**
 * bot/commands/admin_commands.js
 * ============================================================================
 * Admin tier: force-verify, ban, kick, unban, mod (purge/lock/lockdown), snipe.
 * Moderator tier: ghostping, raid-defense, spam-monitor, slowmode,
 *   audit-log, note, unmute, unblacklist.
 *
 * /snipe is Admin-tier per explicit correction (not Moderator, despite an
 * earlier draft of the spec placing it higher) — CONFIG.commandPermissions
 * in config.ts/config.js already reflects this; this file just implements it.
 *
 * /reset-user lives in god_commands.js, not here — it's God-tier only and
 * field-specific (reset coins, Robux history, message count, etc.), not a
 * blanket wipe any Admin can trigger. See god_commands.js for the full
 * rationale on why it's scoped that way.
 * ========================================================================= */

const { PermissionFlagsBits } = require("discord.js");
const { CONFIG, createEmbed, success, error, info, warning } = require("../config");
const { User, AuditLog } = require("../../database/schemas");
const { guardAndReply } = require("../handlers/roleCheck");
const { blacklistUser } = require("../handlers/vouch_handler");
const { getOrCreateUser } = require("./user_commands");

/* ============================================================================
 * ADMIN TIER
 * ========================================================================= */

async function forceVerifyCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "force-verify", actorDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const targetDoc = await getOrCreateUser(targetUser);

  targetDoc.verificationStatus = "verified";
  await targetDoc.save();

  try {
    const { syncVerificationRole } = require("./user_commands");
    const member = await interaction.guild.members.fetch(targetUser.id);
    await syncVerificationRole(member, "verified");
  } catch (e) {
    // Role assignment failed — DB status is still updated, staff can fix roles manually.
  }

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "force-verify",
    targetId: targetUser.id,
    details: "Manually approved verification, bypassing the 14-day group check.",
    flagged: true, // this bypasses a normal safety check, so it's flagged for visibility
  });

  await interaction.reply({
    embeds: [
      warning(`Force-verified <@${targetUser.id}>. This bypassed the normal 14-day group check.`, {
        fields: [{ name: "Logged", value: "This action is recorded in the audit log." }],
      }),
    ],
  });
}

async function banCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "ban", actorDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason", true);

  const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
  if (!member) {
    await interaction.reply({ embeds: [error("That user isn't in this server.")], ephemeral: true });
    return;
  }
  if (!member.bannable) {
    await interaction.reply({ embeds: [error("I don't have permission to ban that user (role hierarchy).")], ephemeral: true });
    return;
  }

  await member.ban({ reason: `${reason} — by ${interaction.user.username}` });

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "ban",
    targetId: targetUser.id,
    details: reason,
    flagged: false,
  });

  await interaction.reply({ embeds: [success(`Banned <@${targetUser.id}>.`, { fields: [{ name: "Reason", value: reason }] })] });
}

async function kickCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "kick", actorDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason", true);

  const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
  if (!member) {
    await interaction.reply({ embeds: [error("That user isn't in this server.")], ephemeral: true });
    return;
  }
  if (!member.kickable) {
    await interaction.reply({ embeds: [error("I don't have permission to kick that user (role hierarchy).")], ephemeral: true });
    return;
  }

  await member.kick(`${reason} — by ${interaction.user.username}`);

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "kick",
    targetId: targetUser.id,
    details: reason,
    flagged: false,
  });

  await interaction.reply({ embeds: [success(`Kicked <@${targetUser.id}>.`, { fields: [{ name: "Reason", value: reason }] })] });
}

/**
 * /mod — subcommand-style single command covering purge, lock, lockdown.
 * interaction.options.getSubcommand() determines the branch.
 */
async function modCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "mod", actorDoc)) return;

  const sub = interaction.options.getSubcommand();

  if (sub === "purge") {
    const amount = interaction.options.getInteger("amount", true);
    if (amount < 1 || amount > 100) {
      await interaction.reply({ embeds: [error("Amount must be between 1 and 100.")], ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    const deleted = await interaction.channel.bulkDelete(amount, true);
    await AuditLog.create({
      actorId: interaction.user.id,
      action: "purge",
      targetId: interaction.channel.id,
      details: `Deleted ${deleted.size} messages`,
      flagged: false,
    });
    await interaction.editReply({ embeds: [success(`Deleted ${deleted.size} messages.`)] });
    return;
  }

  if (sub === "lock") {
    await interaction.channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: false });
    await AuditLog.create({ actorId: interaction.user.id, action: "lock-channel", targetId: interaction.channel.id, details: "", flagged: false });
    await interaction.reply({ embeds: [success("Channel locked.")] });
    return;
  }

  if (sub === "unlock") {
    await interaction.channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: null });
    await AuditLog.create({ actorId: interaction.user.id, action: "unlock-channel", targetId: interaction.channel.id, details: "", flagged: false });
    await interaction.reply({ embeds: [success("Channel unlocked.")] });
    return;
  }

  if (sub === "lockdown") {
    await interaction.deferReply();
    const textChannels = interaction.guild.channels.cache.filter((c) => c.isTextBased() && !c.isThread());
    let lockedCount = 0;
    for (const [, channel] of textChannels) {
      try {
        await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: false });
        lockedCount++;
      } catch (e) {
        // Skip channels we don't have permission to edit.
      }
    }
    await AuditLog.create({
      actorId: interaction.user.id,
      action: "server-lockdown",
      targetId: interaction.guild.id,
      details: `Locked ${lockedCount} channels`,
      flagged: true, // server-wide action, worth flagging for visibility
    });
    await interaction.editReply({ embeds: [warning(`Server lockdown: ${lockedCount} channels locked.`)] });
  }
}

/* ============================================================================
 * /snipe — Admin tier. Reads from the in-memory 30s cache maintained by
 * bot/index.js's messageDelete listener (see pass 3), NOT a database
 * collection — deleted-message content is deliberately never persisted to
 * disk, since storing users' deleted messages indefinitely is a real
 * privacy liability with no upside proportional to the risk.
 * ========================================================================= */

async function snipeCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "snipe", actorDoc)) return;

  const count = interaction.options.getInteger("count") || 1;
  const { getSnipeCache } = require("../index"); // lazy require — index.js owns the cache; avoids a hard circular dependency at module-load time since index.js also requires this file

  const cached = getSnipeCache(interaction.channel.id);
  if (!cached || cached.length === 0) {
    await interaction.reply({ embeds: [info("Nothing to snipe in this channel (cache is only 30 seconds).")], ephemeral: true });
    return;
  }

  const toShow = cached.slice(0, Math.min(count, cached.length, 10));
  const fields = toShow.map((entry) => ({
    name: `${entry.author} — ${entry.deletedAt.toLocaleTimeString()}`,
    value: entry.content || "*(no text content — embed or attachment only)*",
  }));

  await interaction.reply({ embeds: [createEmbed({ title: "Sniped Messages", fields, color: CONFIG.theme.warning })] });
}

/* ============================================================================
 * MODERATOR TIER
 * ========================================================================= */

async function ghostpingCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "ghostping", actorDoc)) return;

  const { getGhostpingLog } = require("../index");
  const log = getGhostpingLog(interaction.channel.id);

  if (!log || log.length === 0) {
    await interaction.reply({ embeds: [info("No ghost-pings recorded in this channel recently.")], ephemeral: true });
    return;
  }

  const fields = log.slice(0, 10).map((entry) => ({
    name: `${entry.author} — ${entry.timestamp.toLocaleTimeString()}`,
    value: `Pinged: ${entry.mentioned.join(", ")}`,
  }));

  await interaction.reply({ embeds: [createEmbed({ title: "Ghost-Ping Log", fields, color: CONFIG.theme.warning })] });
}

async function raidDefenseCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "raid-defense", actorDoc)) return;

  const enabled = interaction.options.getBoolean("enabled", true);
  const { setRaidDefense } = require("../index");
  setRaidDefense(interaction.guild.id, enabled);

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "raid-defense-toggle",
    targetId: interaction.guild.id,
    details: enabled ? "enabled" : "disabled",
    flagged: false,
  });

  await interaction.reply({ embeds: [success(`Raid defense ${enabled ? "enabled" : "disabled"}.`)] });
}

async function spamMonitorCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "spam-monitor", actorDoc)) return;

  const enabled = interaction.options.getBoolean("enabled", true);
  const { setSpamMonitor } = require("../index");
  setSpamMonitor(interaction.guild.id, enabled);

  await interaction.reply({ embeds: [success(`Spam monitoring ${enabled ? "enabled" : "disabled"}.`)] });
}

async function slowmodeCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "slowmode", actorDoc)) return;

  const channel = interaction.options.getChannel("channel", true);
  const seconds = interaction.options.getInteger("seconds", true);

  if (seconds < 0 || seconds > 21600) {
    await interaction.reply({ embeds: [error("Slowmode must be between 0 and 21600 seconds (6 hours).")], ephemeral: true });
    return;
  }

  await channel.setRateLimitPerUser(seconds);
  await interaction.reply({ embeds: [success(`Slowmode for <#${channel.id}> set to ${seconds}s.`)] });
}

async function auditLogCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "audit-log", actorDoc)) return;

  const filterUser = interaction.options.getUser("user");
  const flaggedOnly = interaction.options.getBoolean("flagged_only") || false;

  const query = {};
  if (filterUser) query.$or = [{ actorId: filterUser.id }, { targetId: filterUser.id }];
  if (flaggedOnly) query.flagged = true;

  const entries = await AuditLog.find(query).sort({ createdAt: -1 }).limit(15);

  if (entries.length === 0) {
    await interaction.reply({ embeds: [info("No matching audit log entries found.")], ephemeral: true });
    return;
  }

  const fields = entries.map((e) => ({
    name: `${e.flagged ? "🚩 " : ""}${e.action} — ${e.createdAt.toLocaleString()}`,
    value: `By <@${e.actorId}>${e.targetId ? ` on \`${e.targetId}\`` : ""}${e.details ? `\n${e.details}` : ""}`,
  }));

  await interaction.reply({
    embeds: [createEmbed({ title: "Audit Log", fields, color: CONFIG.theme.accent })],
    ephemeral: true,
  });
}

async function noteCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "note", actorDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const text = interaction.options.getString("text", true);

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "internal-note",
    targetId: targetUser.id,
    details: text,
    flagged: false,
  });

  await interaction.reply({ embeds: [success(`Note added to <@${targetUser.id}>'s record.`)], ephemeral: true });
}

/* ============================================================================
 * /unban — Admin tier, matching /ban's tier. Discord bans are per-guild, so
 * this just reverses the guild ban; it does not touch Blacklist (that's a
 * separate concept — a user can be un-banned from the server but still
 * blacklisted from ordering, or vice versa in theory).
 * ========================================================================= */

async function unbanCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "unban", actorDoc)) return;

  const userId = interaction.options.getString("user_id", true);

  const bans = await interaction.guild.bans.fetch();
  if (!bans.has(userId)) {
    await interaction.reply({ embeds: [error("That user isn't currently banned.")], ephemeral: true });
    return;
  }

  await interaction.guild.members.unban(userId, `Unbanned by ${interaction.user.username}`);

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "unban",
    targetId: userId,
    details: "",
    flagged: false,
  });

  await interaction.reply({ embeds: [success(`Unbanned <@${userId}>.`)] });
}

/* ============================================================================
 * /warn — Helper tier. Adds a strike via the same vouchStrikes counter used
 * by missed-vouch strikes, since both represent the same underlying
 * "privilege erosion" mechanic (see CONFIG.strikePrivilegeLoss) rather than
 * maintaining two separate strike systems that would need to be checked
 * independently everywhere privilege loss matters.
 * ========================================================================= */

async function warnCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "warn", actorDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason", true);
  const targetDoc = await getOrCreateUser(targetUser);

  targetDoc.vouchStrikes += 1;
  await targetDoc.save();

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "warn",
    targetId: targetUser.id,
    details: reason,
    flagged: false,
  });

  const strikeLevel = Math.min(targetDoc.vouchStrikes, 3);
  const lossConfig = CONFIG.strikePrivilegeLoss?.[strikeLevel];

  if (targetDoc.vouchStrikes >= 3) {
    const { blacklistUser } = require("../handlers/vouch_handler");
    await blacklistUser(interaction.client, targetUser.id, `3 strikes (latest: ${reason})`, interaction.user.id);
  }

  try {
    const discordUser = await interaction.client.users.fetch(targetUser.id);
    await discordUser.send({
      embeds: [
        warning(`You've been warned in RENTAGONE.`, {
          fields: [
            { name: "Reason", value: reason },
            { name: "Strikes", value: `${targetDoc.vouchStrikes}/3` },
            { name: "Consequence", value: lossConfig ? lossConfig.warning : "" },
          ],
        }),
      ],
    });
  } catch (e) {
    // DMs closed.
  }

  await interaction.reply({
    embeds: [success(`Warned <@${targetUser.id}>.`, { fields: [{ name: "Reason", value: reason }, { name: "Strikes", value: `${targetDoc.vouchStrikes}/3` }] })],
  });
}

/* ============================================================================
 * /mute — Helper tier. A normal duration (e.g. "2h", "7d") applies a native
 * Discord timeout directly and nothing more happens after it expires —
 * Discord itself lifts it, no bot involvement needed. "infinite" instead
 * creates an IndefiniteMute record and applies the first 28-day timeout
 * chunk; a cron in bot/index.js (checkIndefiniteMutes) renews it in fresh
 * 28-day chunks for as long as the record exists, which is exactly what
 * lets a duration-less mute persist indefinitely despite Discord's API cap.
 * ========================================================================= */

async function muteCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "mute", actorDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const durationInput = interaction.options.getString("duration", true);
  const reason = interaction.options.getString("reason") || "No reason provided";

  const { parseDuration, DISCORD_MAX_TIMEOUT_MS } = require("../utils");
  const parsed = parseDuration(durationInput);
  if (!parsed) {
    await interaction.reply({
      embeds: [error('Invalid duration. Use a format like "30m", "2h", "7d", or "infinite".')],
      ephemeral: true,
    });
    return;
  }

  const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
  if (!member) {
    await interaction.reply({ embeds: [error("That user isn't in this server.")], ephemeral: true });
    return;
  }
  if (!member.moderatable) {
    await interaction.reply({ embeds: [error("I don't have permission to timeout that user (role hierarchy).")], ephemeral: true });
    return;
  }

  const { IndefiniteMute } = require("../../database/schemas");

  if (parsed.infinite) {
    const expiresAt = new Date(Date.now() + DISCORD_MAX_TIMEOUT_MS);
    await member.timeout(DISCORD_MAX_TIMEOUT_MS, `${reason} — indefinite mute by ${interaction.user.username}`);

    await IndefiniteMute.findOneAndUpdate(
      { userId: targetUser.id },
      { userId: targetUser.id, mutedBy: interaction.user.id, reason, currentTimeoutExpiresAt: expiresAt },
      { upsert: true }
    );

    await AuditLog.create({
      actorId: interaction.user.id,
      action: "mute-indefinite",
      targetId: targetUser.id,
      details: reason,
      flagged: true, // indefinite mutes are worth a visible trail — they persist until someone remembers to /unmute
    });

    await interaction.reply({
      embeds: [
        warning(`<@${targetUser.id}> muted indefinitely.`, {
          fields: [{ name: "Note", value: "This will be automatically renewed every 28 days until `/unmute` is used." }],
        }),
      ],
    });
    return;
  }

  const cappedMs = Math.min(parsed.ms, DISCORD_MAX_TIMEOUT_MS);
  await member.timeout(cappedMs, `${reason} — by ${interaction.user.username}`);

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "mute",
    targetId: targetUser.id,
    details: `${reason} (${durationInput})`,
    flagged: false,
  });

  await interaction.reply({
    embeds: [success(`Muted <@${targetUser.id}> for ${durationInput}.`, { fields: [{ name: "Reason", value: reason }] })],
  });
}

/* ============================================================================
 * /unmute — same tier as /mute (helper). An undo action should never
 * require a LOWER tier than the action it reverses, or a lower-tier staff
 * member could casually undo a higher-tier decision.
 *
 * Clears BOTH the live Discord timeout AND any IndefiniteMute record —
 * missing the second half would mean the renewal cron finds the record on
 * its next pass and silently re-mutes someone who was just unmuted.
 * ========================================================================= */

async function unmuteCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "unmute", actorDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
  if (!member) {
    await interaction.reply({ embeds: [error("That user isn't in this server.")], ephemeral: true });
    return;
  }

  await member.timeout(null, `Unmuted by ${interaction.user.username}`);

  const { IndefiniteMute } = require("../../database/schemas");
  await IndefiniteMute.deleteOne({ userId: targetUser.id });

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "unmute",
    targetId: targetUser.id,
    details: "",
    flagged: false,
  });

  await interaction.reply({ embeds: [success(`Unmuted <@${targetUser.id}>.`)] });
}

/* ============================================================================
 * /unblacklist has moved to godhelper_commands.js — it must match
 * /blacklist's godHelper tier, not sit here at a lower tier by accident.
 * ========================================================================= */

module.exports = {
  forceVerifyCommand,
  banCommand,
  kickCommand,
  unbanCommand,
  modCommand,
  snipeCommand,
  ghostpingCommand,
  raidDefenseCommand,
  spamMonitorCommand,
  slowmodeCommand,
  auditLogCommand,
  noteCommand,
  warnCommand,
  muteCommand,
  unmuteCommand,
};
