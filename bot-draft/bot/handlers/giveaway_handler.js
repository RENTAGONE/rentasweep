/**
 * bot/handlers/giveaway_handler.js
 * ============================================================================
 * Giveaway lifecycle: creation (God Helper+), button-based join (anyone
 * verified), tier-weighted winner selection, and the post-win vouch flow.
 *
 * JOIN IS A BUTTON, NOT A SLASH COMMAND — confirmed explicitly. The
 * giveaway-join permission entry exists for guardCommand's strike-privilege
 * check (losing giveaway-join at 2 strikes still needs to block the button
 * click), but there is no /giveaway-join slash command; the embed posted by
 * createGiveaway has a Join button whose customId this file's button
 * handler reads directly.
 *
 * WINNER VOUCH FLOW (confirmed): winner gets a temporary "Giveaway Vouch"
 * role granting access to a dedicated vouch channel. They post a vouch.
 * Staff can Approve or Reject:
 *   - Approve -> vouch counts, role removed, done.
 *   - Reject (1st time) -> warning DM, role STAYS, they can resubmit.
 *   - Reject (2nd time) -> strike added, role removed.
 * This is a different flow from a normal order vouch's approve/reject
 * (which never grants or removes a role at all), so it's tracked with its
 * own rejection counter rather than reusing Vouch's fields.
 * ========================================================================= */

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const { CONFIG, createEmbed, success, error, info, warning } = require("../config");
const { generateSecureId } = require("../utils");
const { Giveaway, User, Vouch, AuditLog, TIER_GIVEAWAY_WEIGHT } = require("../../database/schemas");

/* ============================================================================
 * CREATION
 * ========================================================================= */

async function createGiveaway(interaction) {
  const prize = interaction.options.getString("prize", true);
  const durationHours = interaction.options.getInteger("duration_hours", true);
  const entryCostCoins = interaction.options.getInteger("entry_cost") || 0;
  const minTier = interaction.options.getString("min_tier") || null;
  const maxEntriesPerUser = interaction.options.getInteger("max_entries") || null;
  const description = interaction.options.getString("description") || "";

  if (durationHours <= 0 || durationHours > 24 * 30) {
    await interaction.reply({ embeds: [error("Duration must be between 1 hour and 30 days.")], ephemeral: true });
    return;
  }

  const giveawayId = generateSecureId("GVY");
  const endsAt = new Date(Date.now() + durationHours * 60 * 60 * 1000);

  const giveaway = await Giveaway.create({
    giveawayId,
    prize,
    description,
    durationHours,
    entryCostCoins,
    minTier,
    maxEntriesPerUser,
    entries: [],
    status: "active",
    createdBy: interaction.user.id,
    endsAt,
  });

  await postGiveawayEmbed(interaction.client, giveaway);

  await interaction.reply({ embeds: [success(`Giveaway \`${giveawayId}\` created and posted.`)], ephemeral: true });
}

async function postGiveawayEmbed(client, giveaway) {
  const fields = [
    { name: "Prize", value: giveaway.prize, inline: true },
    { name: "Ends", value: `<t:${Math.floor(new Date(giveaway.endsAt).getTime() / 1000)}:R>`, inline: true },
    { name: "Entries so far", value: giveaway.entries.length.toString(), inline: true },
  ];
  if (giveaway.entryCostCoins > 0) fields.push({ name: "Entry cost", value: `${giveaway.entryCostCoins} coins`, inline: true });
  if (giveaway.minTier) fields.push({ name: "Minimum tier", value: giveaway.minTier, inline: true });
  if (giveaway.maxEntriesPerUser) fields.push({ name: "Max entries per person", value: giveaway.maxEntriesPerUser.toString(), inline: true });

  const embed = createEmbed({
    title: `🎉 Giveaway — ${giveaway.prize}`,
    description: giveaway.description || "Click Join below to enter!",
    fields,
    color: CONFIG.theme.primary,
    footer: `ID: ${giveaway.giveawayId}`,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`giveawaybtn_join_${giveaway.giveawayId}`).setLabel("Join Giveaway").setStyle(ButtonStyle.Success).setEmoji("🎉")
  );

  const channel = await client.channels.fetch(CONFIG.discord.channels.giveaways);
  const message = await channel.send({ embeds: [embed], components: [row] });

  // discordMessageId isn't a typed schema field (giveaways can be joined
  // from the website too, where there's no Discord message at all), so it's
  // stored as an untyped extra via a direct Mongoose update rather than
  // adding a dedicated schema field for a Discord-only concern.
  await Giveaway.updateOne({ giveawayId: giveaway.giveawayId }, { $set: { discordMessageId: message.id } });
}

/* ============================================================================
 * JOIN (button handler — NOT a slash command)
 * ========================================================================= */

async function handleGiveawayJoinButton(interaction) {
  const giveawayId = interaction.customId.split("_")[2];
  const giveaway = await Giveaway.findOne({ giveawayId });

  if (!giveaway || giveaway.status !== "active") {
    await interaction.reply({ embeds: [error("This giveaway is no longer active.")], ephemeral: true });
    return;
  }
  if (new Date() > new Date(giveaway.endsAt)) {
    await interaction.reply({ embeds: [error("This giveaway has ended.")], ephemeral: true });
    return;
  }

  const { getOrCreateUser } = require("../commands/user_commands");
  const userDoc = await getOrCreateUser(interaction.user);

  // Strike-privilege check: losing giveaway-join at 2 strikes must block
  // this button the same way it would block a slash command.
  const { guardCommand } = require("./roleCheck");
  const guard = await guardCommand(interaction.member, "giveaway-join", userDoc);
  if (guard.blocked) {
    await interaction.reply({ embeds: [guard.embed], ephemeral: true });
    return;
  }

  if (userDoc.verificationStatus !== "verified") {
    await interaction.reply({
      embeds: [error("You must be fully verified to join giveaways. Use `/verify` first.")],
      ephemeral: true,
    });
    return;
  }

  const existingEntry = giveaway.entries.find((e) => e.userId === interaction.user.id);
  if (existingEntry) {
    await interaction.reply({ embeds: [info(`You're already entered with ${existingEntry.entries} entries.`)], ephemeral: true });
    return;
  }

  if (giveaway.minTier) {
    const tierOrder = ["Bronze", "Silver", "Gold", "Platinum", "Mythic"];
    if (tierOrder.indexOf(userDoc.tier) < tierOrder.indexOf(giveaway.minTier)) {
      await interaction.reply({
        embeds: [error(`This giveaway requires ${giveaway.minTier} tier or higher. Your tier: ${userDoc.tier}.`)],
        ephemeral: true,
      });
      return;
    }
  }

  if (giveaway.entryCostCoins > 0) {
    if (userDoc.coins < giveaway.entryCostCoins) {
      await interaction.reply({
        embeds: [error(`This giveaway costs ${giveaway.entryCostCoins} coins to enter. You have ${userDoc.coins}.`)],
        ephemeral: true,
      });
      return;
    }
    userDoc.coins -= giveaway.entryCostCoins;
    await userDoc.save();
  }

  let entryCount = TIER_GIVEAWAY_WEIGHT[userDoc.tier] || 1;
  if (giveaway.maxEntriesPerUser) entryCount = Math.min(entryCount, giveaway.maxEntriesPerUser);

  giveaway.entries.push({ userId: interaction.user.id, entries: entryCount, enteredAt: new Date() });
  await giveaway.save();

  await interaction.reply({
    embeds: [success(`You're entered! Tier: ${userDoc.tier} (${entryCount} entries).`)],
    ephemeral: true,
  });
}

/* ============================================================================
 * ENDING / CANCELLING
 * ========================================================================= */

function pickWeightedWinner(entries) {
  const totalWeight = entries.reduce((sum, e) => sum + e.entries, 0);
  if (totalWeight <= 0) return null;
  let roll = Math.random() * totalWeight;
  for (const entry of entries) {
    roll -= entry.entries;
    if (roll <= 0) return entry.userId;
  }
  return entries[entries.length - 1].userId; // floating-point fallback
}

async function endGiveaway(interaction, giveawayId, isAutomatic) {
  const giveaway = await Giveaway.findOne({ giveawayId });
  if (!giveaway) {
    if (interaction) await interaction.reply({ embeds: [error(`Giveaway \`${giveawayId}\` not found.`)], ephemeral: true });
    return;
  }
  if (giveaway.status !== "active") {
    if (interaction) await interaction.reply({ embeds: [error(`Giveaway \`${giveawayId}\` has already ended.`)], ephemeral: true });
    return;
  }

  if (interaction && !isAutomatic) await interaction.deferReply();

  const winnerId = pickWeightedWinner(giveaway.entries);
  giveaway.status = "ended";
  giveaway.winnerId = winnerId;
  giveaway.endedAt = new Date();
  await giveaway.save();

  const client = interaction ? interaction.client : require("../index").getClient();
  const channel = await client.channels.fetch(CONFIG.discord.channels.giveaways);

  if (!winnerId) {
    await channel.send({ embeds: [info(`Giveaway \`${giveawayId}\` (${giveaway.prize}) ended with no entries — no winner.`)] });
    if (interaction && !isAutomatic) await interaction.editReply({ embeds: [info("Giveaway ended with no entries.")] });
    return;
  }

  await channel.send({
    embeds: [
      success(`🎉 Giveaway ended: ${giveaway.prize}`, {
        fields: [{ name: "Winner", value: `<@${winnerId}>` }],
      }),
    ],
  });

  await grantGiveawayVouchAccess(client, winnerId, giveawayId);

  try {
    const winnerUser = await client.users.fetch(winnerId);
    await winnerUser.send({
      embeds: [
        success(`🎉 You won: ${giveaway.prize}!`, {
          fields: [
            { name: "Claim it", value: `Use \`/giveaway-claim ${giveawayId}\` to claim your prize.` },
            { name: "Leave a vouch", value: "You've been given temporary access to the giveaway vouch channel — share your experience there!" },
          ],
        }),
      ],
    });
  } catch (e) {
    // DMs closed.
  }

  if (interaction && !isAutomatic) {
    await interaction.editReply({ embeds: [success(`Winner selected: <@${winnerId}>`)] });
  }
}

async function cancelGiveaway(interaction, giveawayId, reason) {
  const giveaway = await Giveaway.findOne({ giveawayId });
  if (!giveaway) {
    await interaction.reply({ embeds: [error(`Giveaway \`${giveawayId}\` not found.`)], ephemeral: true });
    return;
  }
  if (giveaway.status !== "active") {
    await interaction.reply({ embeds: [error(`Giveaway \`${giveawayId}\` is not active.`)], ephemeral: true });
    return;
  }

  giveaway.status = "cancelled";
  await giveaway.save();

  // Refund entry costs to everyone who paid coins to enter.
  if (giveaway.entryCostCoins > 0) {
    for (const entry of giveaway.entries) {
      await User.updateOne({ discordId: entry.userId }, { $inc: { coins: giveaway.entryCostCoins } });
    }
  }

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "giveaway-cancel",
    targetId: giveawayId,
    details: reason,
    flagged: false,
  });

  const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.giveaways);
  await channel.send({ embeds: [warning(`Giveaway \`${giveawayId}\` (${giveaway.prize}) was cancelled.`, { fields: [{ name: "Reason", value: reason }] })] });

  await interaction.reply({ embeds: [success(`Giveaway cancelled and entry costs refunded.`)] });
}

/* ============================================================================
 * WINNER VOUCH FLOW
 * Uses a dedicated role (GIVEAWAY_VOUCH_ROLE_ID) and channel
 * (GIVEAWAY_VOUCH_CHANNEL_ID env vars) — separate from the normal vouch
 * flow, since this one gates a whole channel behind role possession rather
 * than just gating a button click.
 * ========================================================================= */

async function grantGiveawayVouchAccess(client, winnerId, giveawayId) {
  const guild = await client.guilds.fetch(CONFIG.discord.guildId);
  const member = await guild.members.fetch(winnerId).catch(() => null);
  if (!member) return;

  const roleId = process.env.GIVEAWAY_VOUCH_ROLE_ID;
  if (!roleId) return; // not configured — winner still gets the DM, just no channel access
  const role = await guild.roles.fetch(roleId).catch(() => null);
  if (role) await member.roles.add(role).catch(() => {});

  await Giveaway.updateOne({ giveawayId }, { $set: { winnerRejectionCount: 0 } });
}

async function revokeGiveawayVouchAccess(client, userId) {
  const guild = await client.guilds.fetch(CONFIG.discord.guildId);
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return;

  const roleId = process.env.GIVEAWAY_VOUCH_ROLE_ID;
  if (roleId && member.roles.cache.has(roleId)) {
    await member.roles.remove(roleId).catch(() => {});
  }
}

async function showGiveawayVouchModal(interaction, giveawayId) {
  const giveaway = await Giveaway.findOne({ giveawayId });
  if (!giveaway || giveaway.winnerId !== interaction.user.id) {
    await interaction.reply({ embeds: [error("You're not the winner of this giveaway.")], ephemeral: true });
    return;
  }

  const modal = new ModalBuilder().setCustomId(`gvyvouchmodal_${giveawayId}`).setTitle(`Vouch — ${giveaway.prize}`);
  const reviewText = new TextInputBuilder()
    .setCustomId("review_text")
    .setLabel("Your review")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMinLength(10)
    .setMaxLength(500);
  const rating = new TextInputBuilder()
    .setCustomId("rating")
    .setLabel("Rating (1-5)")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder("5");

  modal.addComponents(new ActionRowBuilder().addComponents(reviewText), new ActionRowBuilder().addComponents(rating));
  await interaction.showModal(modal);
}

async function handleGiveawayVouchModalSubmit(interaction, giveawayId) {
  await interaction.deferReply({ ephemeral: true });

  const giveaway = await Giveaway.findOne({ giveawayId });
  if (!giveaway || giveaway.winnerId !== interaction.user.id) {
    await interaction.editReply({ embeds: [error("This giveaway vouch could not be submitted.")] });
    return;
  }

  const reviewText = interaction.fields.getTextInputValue("review_text").trim();
  const ratingRaw = interaction.fields.getTextInputValue("rating").trim();
  const rating = parseInt(ratingRaw, 10);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    await interaction.editReply({ embeds: [error("Rating must be a whole number from 1 to 5.")] });
    return;
  }

  const vouch = await Vouch.create({
    userId: interaction.user.id,
    orderId: giveawayId, // giveaway vouches use the giveawayId in place of an orderId — there is no paid order behind this vouch
    reviewText,
    rating,
    wouldRecommend: true,
    approved: false,
    isGiveawayVouch: true,
    giveawayId,
  });

  const stars = "⭐".repeat(rating) + "☆".repeat(5 - rating);
  const embed = createEmbed({
    title: `Giveaway Vouch Pending Approval — ${giveaway.prize}`,
    description: reviewText,
    fields: [
      { name: "Rating", value: stars, inline: true },
      { name: "Winner", value: `<@${interaction.user.id}>`, inline: true },
    ],
    color: CONFIG.theme.accent,
    footer: `Vouch ID: ${vouch._id} — Giveaway: ${giveawayId}`,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`gvyvouchbtn_approve_${vouch._id}`).setLabel("Approve").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`gvyvouchbtn_reject_${vouch._id}`).setLabel("Reject").setStyle(ButtonStyle.Danger)
  );

  const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.vouchApproval);
  await channel.send({ embeds: [embed], components: [row] });

  await interaction.editReply({ embeds: [success("Your giveaway vouch was submitted for staff approval!")] });
}

/**
 * Approve/reject handler for giveaway vouches specifically. Confirmed
 * behavior: 1st rejection = warning DM, role stays, can resubmit. 2nd
 * rejection = strike added, role removed. Approval always removes the role
 * (its purpose — temporary channel access — is fulfilled either way).
 */
async function handleGiveawayVouchApprovalButton(interaction) {
  const { guardAndReply } = require("./roleCheck");
  const { getOrCreateUser } = require("../commands/user_commands");
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "vouch-approve", actorDoc)) return;

  const [, action, vouchId] = interaction.customId.split("_");
  const vouch = await Vouch.findById(vouchId);
  if (!vouch || !vouch.isGiveawayVouch) {
    await interaction.reply({ embeds: [error("Giveaway vouch not found.")], ephemeral: true });
    return;
  }

  if (action === "approve") {
    vouch.approved = true;
    vouch.approvedBy = interaction.user.id;
    await vouch.save();
    await revokeGiveawayVouchAccess(interaction.client, vouch.userId);

    const winner = await User.findOne({ discordId: vouch.userId });
    if (winner) {
      winner.coins += 25;
      await winner.save();
    }

    await interaction.reply({ embeds: [success("Giveaway vouch approved and published.")] });
    return;
  }

  if (action === "reject") {
    const giveaway = await Giveaway.findOne({ giveawayId: vouch.giveawayId });
    const rejectionCount = (giveaway?.winnerRejectionCount ?? 0) + 1;

    if (giveaway) {
      await Giveaway.updateOne({ giveawayId: vouch.giveawayId }, { $set: { winnerRejectionCount: rejectionCount } });
    }

    await Vouch.deleteOne({ _id: vouchId }); // rejected submission is discarded; a resubmission creates a fresh Vouch doc

    if (rejectionCount >= 2) {
      const winner = await User.findOne({ discordId: vouch.userId });
      if (winner) {
        winner.vouchStrikes += 1;
        await winner.save();
      }
      await revokeGiveawayVouchAccess(interaction.client, vouch.userId);

      try {
        const winnerUser = await interaction.client.users.fetch(vouch.userId);
        await winnerUser.send({
          embeds: [
            error("Your giveaway vouch was rejected a second time.", {
              fields: [{ name: "Consequence", value: "A strike has been added and your vouch channel access has been removed." }],
            }),
          ],
        });
      } catch (e) {
        // DMs closed.
      }

      await interaction.reply({ embeds: [error("Rejected. This was the 2nd rejection — strike applied, access revoked.")] });
    } else {
      try {
        const winnerUser = await interaction.client.users.fetch(vouch.userId);
        await winnerUser.send({
          embeds: [
            warning("Your giveaway vouch was rejected.", {
              fields: [{ name: "You can try again", value: "Your vouch channel access is still active — feel free to resubmit." }],
            }),
          ],
        });
      } catch (e) {
        // DMs closed.
      }

      await interaction.reply({ embeds: [warning("Rejected (1st time) — winner warned, access retained for a resubmission.")] });
    }
  }
}

module.exports = {
  createGiveaway,
  handleGiveawayJoinButton,
  endGiveaway,
  cancelGiveaway,
  showGiveawayVouchModal,
  handleGiveawayVouchModalSubmit,
  handleGiveawayVouchApprovalButton,
};
