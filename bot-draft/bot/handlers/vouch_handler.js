/**
 * bot/handlers/vouch_handler.js
 * ============================================================================
 * Vouch flow: buyer submits a text review (+ optional rating, optional
 * image) via modal -> posted to #vouch-approval with Approve/Reject buttons
 * -> approved vouches are the ONLY source for the website's testimonials
 * page (see app/api/vouch/route.ts in pass 4), which is what makes "no fake
 * testimonials" a data-layer guarantee rather than a policy promise.
 *
 * The 5-hour deadline (configurable) is tracked via User.lastDeliveredAt.
 * A cron in bot/index.js calls checkVouchDeadlines() on an interval; this
 * file owns the actual logic for what happens at each stage (1h warning,
 * deadline miss -> strike -> privilege loss).
 * ========================================================================= */

const {
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require("discord.js");
const { CONFIG, createEmbed, success, error, warning, getPriceConfig } = require("../config");
const { Vouch, User, Order, Blacklist } = require("../../database/schemas");

/* ============================================================================
 * VOUCH SUBMISSION
 * ========================================================================= */

async function showVouchModal(interaction, orderId) {
  const { t } = require("../i18n");
  const userDoc = await User.findOne({ discordId: interaction.user.id });
  const lang = userDoc?.language || "en";

  const order = await Order.findOne({ orderId });
  if (!order) {
    await interaction.reply({ embeds: [error(t(lang, "vouchOrderNotFound", orderId))], ephemeral: true });
    return;
  }
  if (order.userId !== interaction.user.id) {
    await interaction.reply({ embeds: [error(t(lang, "vouchNotBuyer"))], ephemeral: true });
    return;
  }
  if (order.status !== "delivered") {
    await interaction.reply({
      embeds: [error(t(lang, "vouchNotDelivered"))],
      ephemeral: true,
    });
    return;
  }
  if (order.vouched) {
    await interaction.reply({ embeds: [error(t(lang, "vouchAlreadyDone"))], ephemeral: true });
    return;
  }

  const modal = new ModalBuilder().setCustomId(`vouch_modal_${orderId}`).setTitle(`Vouch for ${orderId}`);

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

  const recommend = new TextInputBuilder()
    .setCustomId("would_recommend")
    .setLabel("Would you recommend us? (yes/no)")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder("yes");

  const imageUrl = new TextInputBuilder()
    .setCustomId("image_url")
    .setLabel("Proof image URL (optional)")
    .setStyle(TextInputStyle.Short)
    .setRequired(false);

  modal.addComponents(
    new ActionRowBuilder().addComponents(reviewText),
    new ActionRowBuilder().addComponents(rating),
    new ActionRowBuilder().addComponents(recommend),
    new ActionRowBuilder().addComponents(imageUrl)
  );

  await interaction.showModal(modal);
}

async function handleVouchModalSubmit(interaction, orderId) {
  await interaction.deferReply({ ephemeral: true });

  const { t } = require("../i18n");
  const userDoc = await User.findOne({ discordId: interaction.user.id });
  const lang = userDoc?.language || "en";

  const order = await Order.findOne({ orderId });
  if (!order || order.vouched) {
    await interaction.editReply({ embeds: [error(t(lang, "vouchNoLongerValid"))] });
    return;
  }

  const reviewText = interaction.fields.getTextInputValue("review_text").trim();
  const ratingRaw = interaction.fields.getTextInputValue("rating").trim();
  const recommendRaw = interaction.fields.getTextInputValue("would_recommend").trim().toLowerCase();
  const imageUrlRaw = interaction.fields.getTextInputValue("image_url").trim();

  const rating = parseInt(ratingRaw, 10);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    await interaction.editReply({ embeds: [error(t(lang, "vouchInvalidRating"))] });
    return;
  }

  if (!["yes", "no"].includes(recommendRaw)) {
    await interaction.editReply({ embeds: [error(t(lang, "vouchInvalidRecommend"))] });
    return;
  }

  const vouch = await Vouch.create({
    userId: interaction.user.id,
    orderId,
    reviewText,
    rating,
    wouldRecommend: recommendRaw === "yes",
    imageUrl: imageUrlRaw || null,
    approved: false,
  });

  order.vouched = true;
  await order.save();

  await postVouchForApproval(interaction.client, vouch, interaction.user);

  await interaction.editReply({ embeds: [success(t(lang, "vouchSubmitted"))] });
}

async function postVouchForApproval(client, vouch, discordUser) {
  const stars = "⭐".repeat(vouch.rating) + "☆".repeat(5 - vouch.rating);

  const embed = createEmbed({
    title: `Vouch Pending Approval — ${vouch.orderId}`,
    description: vouch.reviewText,
    color: CONFIG.theme.accent,
    fields: [
      { name: "Rating", value: stars, inline: true },
      { name: "Would recommend", value: vouch.wouldRecommend ? "Yes" : "No", inline: true },
      { name: "Submitted by", value: `<@${vouch.userId}>`, inline: false },
    ],
    image: vouch.imageUrl || undefined,
    footer: `Vouch ID: ${vouch._id}`,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`vouchbtn_approve_${vouch._id}`).setLabel("Approve").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`vouchbtn_reject_${vouch._id}`).setLabel("Reject").setStyle(ButtonStyle.Danger)
  );

  const channel = await client.channels.fetch(CONFIG.discord.channels.vouchApproval);
  await channel.send({ embeds: [embed], components: [row] });
}

/* ============================================================================
 * MOD APPROVAL BUTTONS
 * customId format: vouchbtn_{action}_{vouchMongoId}
 * ========================================================================= */

async function handleVouchApprovalButton(interaction) {
  const { guardAndReply } = require("./roleCheck");
  const [, action, vouchId] = interaction.customId.split("_");

  const actorUserDoc = await User.findOne({ discordId: interaction.user.id });
  if (await guardAndReply(interaction, "vouch-approve", actorUserDoc)) return;

  const vouch = await Vouch.findById(vouchId);
  if (!vouch) {
    await interaction.reply({ embeds: [error("Vouch not found — it may have already been processed.")], ephemeral: true });
    return;
  }

  if (action === "approve") {
    vouch.approved = true;
    vouch.approvedBy = interaction.user.id;
    await vouch.save();

    // GlobalStat.totalVouches is a cached lifetime count of approved
    // vouches, kept in sync here rather than computed with a full
    // collection count on every page load / stats command.
    const { GlobalStat } = require("../../database/schemas");
    await GlobalStat.updateOne({ id: "main" }, { $inc: { totalVouches: 1 } }, { upsert: true });

    // Small coin reward for an approved vouch — encourages participation
    // without being large enough to meaningfully distort the economy.
    const buyer = await User.findOne({ discordId: vouch.userId });
    if (buyer) {
      buyer.coins += 25;
      await buyer.save();
    }

    await interaction.reply({ embeds: [success(`Vouch approved and published to the website.`)] });
  } else if (action === "reject") {
    vouch.approved = false;
    await vouch.save();
    await interaction.reply({ embeds: [error(`Vouch rejected — it will not appear on the website.`)] });
  }
}

/* ============================================================================
 * DEADLINE TRACKING (called from a cron in bot/index.js)
 * Stages, based on hours since lastDeliveredAt:
 *   < (deadline - 1)h : nothing
 *   >= (deadline - 1)h and < deadline, not yet vouched, not yet warned : send 1h warning DM
 *   >= deadline, not yet vouched : apply strike, notify, reset lastDeliveredAt
 *     so this user isn't struck again for the same order on the next tick
 * ========================================================================= */

async function checkVouchDeadlines(client) {
  const priceConfig = await getPriceConfig();
  const deadlineHours = priceConfig.vouchDeadlineHours;
  const now = Date.now();

  const candidates = await User.find({
    lastDeliveredAt: { $ne: null },
  });

  for (const user of candidates) {
    const hoursSinceDelivery = (now - new Date(user.lastDeliveredAt).getTime()) / (1000 * 60 * 60);

    // Find the most recent delivered-but-not-vouched order for this user —
    // if they've already vouched for it, lastDeliveredAt is stale and we
    // should stop tracking it (set to null) rather than re-checking forever.
    const pendingOrder = await Order.findOne({
      userId: user.discordId,
      status: "delivered",
      vouched: false,
    }).sort({ deliveredAt: -1 });

    if (!pendingOrder) {
      // Nothing pending — either they vouched already or there's no
      // delivered order at all. Clear the tracking field so this user
      // stops being scanned every cron tick for no reason.
      user.lastDeliveredAt = null;
      user.vouchDeadlineWarned1h = false;
      await user.save();
      continue;
    }

    if (hoursSinceDelivery >= deadlineHours) {
      await applyMissedVouchStrike(client, user, pendingOrder);
    } else if (hoursSinceDelivery >= deadlineHours - 1 && !user.vouchDeadlineWarned1h) {
      await sendOneHourWarning(client, user, pendingOrder, deadlineHours);
    }
  }
}

async function sendOneHourWarning(client, user, order, deadlineHours) {
  user.vouchDeadlineWarned1h = true;
  await user.save();

  try {
    const discordUser = await client.users.fetch(user.discordId);
    await discordUser.send({
      embeds: [
        warning(`⏰ 1 hour left to vouch for order \`${order.orderId}\`!`, {
          fields: [{ name: "Deadline", value: `${deadlineHours} hours from delivery` }],
        }),
      ],
    });
  } catch (e) {
    // DMs closed — can't warn them, but we still tried.
  }
}

async function applyMissedVouchStrike(client, user, order) {
  user.vouchStrikes += 1;
  // Clear tracking so this exact order doesn't strike the user again next tick.
  user.lastDeliveredAt = null;
  user.vouchDeadlineWarned1h = false;
  await user.save();

  const priceConfig = await getPriceConfig();
  const strikeLevel = Math.min(user.vouchStrikes, 3);
  const lossConfig = CONFIG.strikePrivilegeLoss?.[strikeLevel];

  try {
    const discordUser = await client.users.fetch(user.discordId);
    await discordUser.send({
      embeds: [
        error(`You missed the vouch deadline for order \`${order.orderId}\` and received a strike.`, {
          fields: [
            { name: "Strikes", value: `${user.vouchStrikes}/${priceConfig.vouchStrikesLimit}` },
            { name: "Consequence", value: lossConfig ? lossConfig.warning : "Continued misses may result in blacklisting." },
          ],
        }),
      ],
    });
  } catch (e) {
    // DMs closed.
  }

  if (user.vouchStrikes >= priceConfig.vouchStrikesLimit) {
    await blacklistUser(client, user.discordId, `${user.vouchStrikes} vouch strikes (auto)`, "system");
  }
}

/**
 * Shared blacklist function — called both from the strike auto-blacklist
 * path above and from the manual /blacklist command (admin_commands.js),
 * so the two paths can never drift into different behavior.
 */
async function blacklistUser(client, discordId, reason, blacklistedBy) {
  const existing = await Blacklist.findOne({ userId: discordId });
  if (existing) return; // already blacklisted, don't duplicate

  await Blacklist.create({
    userId: discordId,
    reason,
    strikeCount: (await User.findOne({ discordId }))?.vouchStrikes ?? 0,
    blacklistedBy,
  });

  const channel = await client.channels.fetch(CONFIG.discord.channels.blacklistLog);
  await channel.send({
    embeds: [
      error(`User <@${discordId}> has been blacklisted.`, {
        fields: [
          { name: "Reason", value: reason },
          { name: "By", value: blacklistedBy },
        ],
      }),
    ],
  });
}

module.exports = {
  showVouchModal,
  handleVouchModalSubmit,
  handleVouchApprovalButton,
  checkVouchDeadlines,
  blacklistUser,
};
