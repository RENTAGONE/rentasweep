/**
 * bot/handlers/dispute_handler.js
 * ============================================================================
 * Dispute/refund flow, matching the exact rule specified:
 *   - Robux NOT sent yet -> 100% refund, straightforward
 *   - Robux WAS sent, buyer wants a refund -> buyer must send the Robux
 *     BACK to the seller. The seller then has to re-sell that Robux, and
 *     Roblox takes its ~30% cut on that resale. So the refund reflects
 *     what the seller actually recovers, NOT the original payment amount.
 *   - Buyer's own mistake (wrong username, etc.) -> no refund (handled as
 *     a "rejected" dispute outcome, staff discretion)
 *
 * The math itself lives in bot/utils.js's calculateRefundAmount() — this
 * file is the workflow around that calculation (filing, posting, staff
 * resolution), not the calculation itself, so the same math is reusable
 * from the admin web panel later without duplicating the formula.
 * ========================================================================= */

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } = require("discord.js");
const { CONFIG, createEmbed, success, error, warning, info } = require("../config");
const { generateSecureId, calculateRefundAmount } = require("../utils");
const { Dispute, Order, User, AuditLog } = require("../../database/schemas");

const DISPUTE_REASONS = {
  "robux-not-received": "Robux not received",
  "wrong-amount": "Wrong amount received",
  "seller-issue": "Seller issue",
  other: "Other",
};

/* ============================================================================
 * FILING A DISPUTE
 * ========================================================================= */

async function showDisputeModal(interaction, orderId, reason) {
  const { t } = require("../i18n");
  const userDoc = await User.findOne({ discordId: interaction.user.id });
  const lang = userDoc?.language || "en";

  if (!DISPUTE_REASONS[reason]) {
    await interaction.reply({
      embeds: [error(t(lang, "disputeInvalidReason", Object.keys(DISPUTE_REASONS).join(", ")))],
      ephemeral: true,
    });
    return;
  }

  const order = await Order.findOne({ orderId });
  if (!order) {
    await interaction.reply({ embeds: [error(t(lang, "disputeOrderNotFound", orderId))], ephemeral: true });
    return;
  }
  if (order.userId !== interaction.user.id) {
    await interaction.reply({ embeds: [error(t(lang, "disputeNotYourOrder"))], ephemeral: true });
    return;
  }
  if (order.disputeStatus === "open") {
    await interaction.reply({ embeds: [error(t(lang, "disputeAlreadyOpen"))], ephemeral: true });
    return;
  }

  const modal = new ModalBuilder()
    .setCustomId(`disputemodal_${orderId}_${reason}`)
    .setTitle(`Dispute Order ${orderId}`);

  const description = new TextInputBuilder()
    .setCustomId("description")
    .setLabel("Describe what happened")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(1000);

  modal.addComponents(new ActionRowBuilder().addComponents(description));
  await interaction.showModal(modal);
}

async function handleDisputeModalSubmit(interaction, orderId, reason) {
  await interaction.deferReply({ ephemeral: true });

  const { t } = require("../i18n");
  const userDoc = await User.findOne({ discordId: interaction.user.id });
  const lang = userDoc?.language || "en";

  const order = await Order.findOne({ orderId });
  if (!order || order.disputeStatus === "open") {
    await interaction.editReply({ embeds: [error(t(lang, "disputeCouldNotFile"))] });
    return;
  }

  const description = interaction.fields.getTextInputValue("description").trim();
  const disputeId = generateSecureId("DSP");

  const robuxSent = order.status === "delivered" || order.status === "disputed";

  const dispute = await Dispute.create({
    disputeId,
    orderId,
    userId: interaction.user.id,
    reason,
    description,
    status: robuxSent ? "awaiting-robux-return" : "open",
  });

  order.disputeStatus = "open";
  order.disputeReason = reason;
  order.status = "disputed";
  await order.save();

  await postDisputeToChannel(interaction.client, dispute, order, robuxSent);

  await interaction.editReply({
    embeds: [
      success(t(lang, "disputeFiled", disputeId), {
        fields: robuxSent
          ? [{ name: "Next step", value: t(lang, "disputeRobuxSentNote") }]
          : [{ name: "Next step", value: t(lang, "disputeNotSentNote") }],
      }),
    ],
  });
}

async function postDisputeToChannel(client, dispute, order, robuxSent) {
  const embed = createEmbed({
    title: `Dispute Filed — ${dispute.disputeId}`,
    description: dispute.description,
    color: CONFIG.theme.warning,
    fields: [
      { name: "Order", value: order.orderId, inline: true },
      { name: "Buyer", value: `<@${dispute.userId}>`, inline: true },
      { name: "Reason", value: DISPUTE_REASONS[dispute.reason], inline: true },
      { name: "Robux already sent?", value: robuxSent ? "Yes — refund requires return + tax deduction" : "No — eligible for full refund" },
    ],
    footer: `Dispute ID: ${dispute.disputeId}`,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`disputebtn_refund_${dispute.disputeId}`).setLabel("Approve Refund").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`disputebtn_reject_${dispute.disputeId}`).setLabel("Reject").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`disputebtn_info_${dispute.disputeId}`).setLabel("Request Proof").setStyle(ButtonStyle.Secondary)
  );

  const channel = await client.channels.fetch(CONFIG.discord.channels.disputes);
  await channel.send({ embeds: [embed], components: [row] });
}

/* ============================================================================
 * STAFF RESOLUTION
 * customId format: disputebtn_{action}_{disputeId}
 * ========================================================================= */

async function handleDisputeButton(interaction) {
  const { guardAndReply } = require("./roleCheck");
  const [, action, disputeId] = interaction.customId.split("_");

  const actorUserDoc = await User.findOne({ discordId: interaction.user.id });
  // Dispute resolution requires the same tier as force-verify (Admin+) —
  // this is staff financial judgment, not something lower tiers should
  // resolve unilaterally.
  if (await guardAndReply(interaction, "force-verify", actorUserDoc)) return;

  const dispute = await Dispute.findOne({ disputeId });
  if (!dispute) {
    await interaction.reply({ embeds: [error("Dispute not found.")], ephemeral: true });
    return;
  }

  if (action === "reject") {
    dispute.status = "rejected";
    dispute.resolvedBy = interaction.user.id;
    dispute.resolvedAt = new Date();
    await dispute.save();

    const order = await Order.findOne({ orderId: dispute.orderId });
    if (order) {
      order.disputeStatus = "rejected";
      await order.save();
    }

    await interaction.reply({ embeds: [error(`Dispute \`${disputeId}\` rejected.`)] });
    return;
  }

  if (action === "info") {
    await interaction.reply({
      embeds: [info(`Requesting additional proof from <@${dispute.userId}> for dispute \`${disputeId}\`.`)],
    });
    try {
      const buyerUser = await interaction.client.users.fetch(dispute.userId);
      await buyerUser.send({
        embeds: [
          warning(`Staff need more information for your dispute on order \`${dispute.orderId}\`.`, {
            fields: [{ name: "Please reply in your ticket or DM staff directly with additional proof.", value: "\u200b" }],
          }),
        ],
      });
    } catch (e) {
      // DMs closed.
    }
    return;
  }

  if (action === "refund") {
    await showRefundResolutionModal(interaction, dispute);
  }
}

/**
 * Staff enters how much Robux the buyer actually returned (0 if the order
 * hadn't shipped yet, matching the original amount if the full amount was
 * returned). The refund math is computed automatically from that number —
 * staff never manually types a BDT figure, which prevents an honest
 * miscalculation or a dishonest one.
 */
async function showRefundResolutionModal(interaction, dispute) {
  const modal = new ModalBuilder()
    .setCustomId(`refundmodal_${dispute.disputeId}`)
    .setTitle(`Resolve Refund — ${dispute.disputeId}`);

  const robuxReturned = new TextInputBuilder()
    .setCustomId("robux_returned")
    .setLabel("Robux returned by buyer (0 if none)")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder("0");

  modal.addComponents(new ActionRowBuilder().addComponents(robuxReturned));
  await interaction.showModal(modal);
}

async function handleRefundResolutionSubmit(interaction, disputeId) {
  await interaction.deferReply();

  const dispute = await Dispute.findOne({ disputeId });
  const order = dispute ? await Order.findOne({ orderId: dispute.orderId }) : null;
  if (!dispute || !order) {
    await interaction.editReply({ embeds: [error("Dispute or order no longer exists.")] });
    return;
  }

  const robuxReturnedRaw = interaction.fields.getTextInputValue("robux_returned").trim();
  const robuxReturned = parseInt(robuxReturnedRaw, 10);
  if (!Number.isInteger(robuxReturned) || robuxReturned < 0) {
    await interaction.editReply({ embeds: [error("Robux returned must be zero or a positive whole number.")] });
    return;
  }

  let refundResult;
  if (order.status !== "delivered" && order.status !== "disputed") {
    // Robux was never sent — full refund, no tax deduction applies.
    refundResult = { refundBDT: order.priceBDT, note: "Robux was never delivered — full refund." };
  } else {
    refundResult = await calculateRefundAmount(order.priceBDT, order.roblox, robuxReturned);
  }

  dispute.status = "resolved";
  dispute.robuxReturned = robuxReturned;
  dispute.refundAmountBDT = refundResult.refundBDT;
  dispute.resolvedBy = interaction.user.id;
  dispute.resolvedAt = new Date();
  await dispute.save();

  order.disputeStatus = "resolved";
  order.status = "refunded";
  order.refundAmount = refundResult.refundBDT;
  order.refundApprovedBy = interaction.user.id;
  await order.save();

  await AuditLog.create({
    actorId: interaction.user.id,
    action: "dispute-refund-resolved",
    targetId: disputeId,
    details: `Refund: ${refundResult.refundBDT} BDT. ${refundResult.note}`,
    flagged: false,
  });

  await interaction.editReply({
    embeds: [
      success(`Dispute \`${disputeId}\` resolved.`, {
        fields: [
          { name: "Refund amount", value: `${refundResult.refundBDT} BDT`, inline: true },
          { name: "Robux returned", value: robuxReturned.toString(), inline: true },
          { name: "Calculation", value: refundResult.note },
        ],
      }),
    ],
  });

  try {
    const buyerUser = await interaction.client.users.fetch(dispute.userId);
    await buyerUser.send({
      embeds: [
        success(`Your dispute for order \`${order.orderId}\` was resolved.`, {
          fields: [
            { name: "Refund amount", value: `${refundResult.refundBDT} BDT` },
            { name: "Details", value: refundResult.note },
          ],
        }),
      ],
    });
  } catch (e) {
    // DMs closed.
  }
}

module.exports = {
  showDisputeModal,
  handleDisputeModalSubmit,
  handleDisputeButton,
  handleRefundResolutionSubmit,
  DISPUTE_REASONS,
};
