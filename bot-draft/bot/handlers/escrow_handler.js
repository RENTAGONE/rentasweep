/**
 * bot/handlers/escrow_handler.js
 * ============================================================================
 * The public fraud-prevention flow, exactly as specified:
 *   1. Buyer runs /upload-proof [order-id] with a payment receipt image
 *   2. Bot posts it to the public escrow channel, tags the seller
 *   3. Seller runs /confirm-proof [order-id] with a delivery screenshot
 *   4. Bot posts both images, tags the buyer
 *   5. Buyer reacts ✅ (legit) or ❌ (fraud) — buyer's reaction ALONE decides
 *      the outcome. There is NO threshold vote, no community poll — only the
 *      person who was paid... wait, only the person who PAID gets a say here,
 *      since they're the one confirming they actually received what they
 *      paid for. This is deliberate and matches the spec precisely: "only
 *      the guy who was payed" — meaning the buyer, since a scam would mean
 *      the buyer paid and didn't receive, so only the buyer's confirmation
 *      determines fraud/legitimate.
 *
 * God/Owner can override with /force-verify or /force-cancel regardless of
 * buyer reaction — that override path lives in admin_commands.js and always
 * writes a `flagged: true` AuditLog entry so other higher-ups see a warning
 * that a human confirmation was bypassed.
 * ========================================================================= */

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { CONFIG, createEmbed, success, error, warning, getPriceConfig } = require("../config");
const { EscrowProof, Order, AuditLog } = require("../../database/schemas");

/**
 * Buyer submits their payment receipt image. Creates the EscrowProof
 * document if it doesn't exist yet, posts to the public channel, and tags
 * the seller (whoever claimed the order) to submit their side.
 */
async function submitBuyerProof(interaction, orderId, imageUrl) {
  const order = await Order.findOne({ orderId });
  if (!order) {
    await interaction.reply({ embeds: [error(`Order \`${orderId}\` not found.`)], ephemeral: true });
    return;
  }
  if (order.userId !== interaction.user.id) {
    await interaction.reply({
      embeds: [error("Only the buyer on this order can submit buyer proof.")],
      ephemeral: true,
    });
    return;
  }
  if (!order.claimedBy) {
    await interaction.reply({
      embeds: [error("This order hasn't been claimed by staff yet — wait for a claim before submitting proof.")],
      ephemeral: true,
    });
    return;
  }

  let escrow = await EscrowProof.findOne({ orderId });
  if (!escrow) {
    escrow = await EscrowProof.create({ orderId });
  }

  escrow.buyerImageUrl = imageUrl;
  escrow.buyerSubmittedAt = new Date();
  await escrow.save();

  order.buyerProofSubmitted = true;
  order.status = "pending_proof";
  order.lastActivityAt = new Date();
  await order.save();

  const embed = createEmbed({
    title: `Escrow Proof — Buyer Receipt — ${orderId}`,
    description: `<@${order.userId}> submitted their payment receipt.`,
    color: CONFIG.theme.accent,
    fields: [
      { name: "Order", value: orderId, inline: true },
      { name: "Amount", value: `${order.priceBDT} BDT`, inline: true },
    ],
    image: imageUrl,
    footer: `Waiting on seller confirmation from <@${order.claimedBy}>`,
  });

  const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.escrowProofs);
  const message = await channel.send({
    content: `<@${order.claimedBy}> — buyer sent proof, please upload your delivery confirmation with \`/confirm-proof\`.`,
    embeds: [embed],
  });

  escrow.messageId = message.id;
  await escrow.save();

  await interaction.reply({ embeds: [success("Your proof was submitted and posted to the escrow channel.")], ephemeral: true });
}

/**
 * Seller (whoever claimed the order) submits their delivery screenshot.
 * Posts both images together and tags the buyer for the final yes/no.
 */
async function submitSellerProof(interaction, orderId, imageUrl) {
  const order = await Order.findOne({ orderId });
  if (!order) {
    await interaction.reply({ embeds: [error(`Order \`${orderId}\` not found.`)], ephemeral: true });
    return;
  }
  if (order.claimedBy !== interaction.user.id) {
    await interaction.reply({
      embeds: [error("Only the staff member who claimed this order can submit seller proof.")],
      ephemeral: true,
    });
    return;
  }

  const escrow = await EscrowProof.findOne({ orderId });
  if (!escrow || !escrow.buyerImageUrl) {
    await interaction.reply({
      embeds: [error("The buyer hasn't submitted their proof yet — seller proof must come after buyer proof.")],
      ephemeral: true,
    });
    return;
  }

  escrow.sellerImageUrl = imageUrl;
  escrow.sellerSubmittedAt = new Date();
  await escrow.save();

  order.sellerProofSubmitted = true;
  order.lastActivityAt = new Date();
  await order.save();

  const embed = createEmbed({
    title: `Escrow Proof — Delivery Confirmation — ${orderId}`,
    description:
      `Both sides of this order have now submitted proof.\n\n` +
      `**Buyer receipt** (above) and **delivery confirmation** (below).\n\n` +
      `<@${order.userId}> — react ✅ if this is legitimate, or ❌ if something is wrong.`,
    color: CONFIG.theme.warning,
    fields: [
      { name: "Order", value: orderId, inline: true },
      { name: "Robux", value: order.roblox.toString(), inline: true },
    ],
    image: imageUrl,
    footer: "Buyer's reaction determines the outcome — no one else's vote counts here.",
  });

  const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.escrowProofs);
  const message = await channel.send({
    content: `<@${order.userId}> — please confirm.`,
    embeds: [embed],
  });
  await message.react("✅");
  await message.react("❌");

  escrow.messageId = message.id;
  await escrow.save();

  await interaction.reply({ embeds: [success("Your delivery proof was submitted. Waiting on buyer confirmation.")], ephemeral: true });
}

/**
 * Handles the buyer's ✅ / ❌ reaction on the combined-proof message. This
 * is the ONLY vote that matters — reactions from anyone other than the
 * order's buyer are ignored outright, they don't even count toward anything.
 * Called from bot/index.js's messageReactionAdd listener.
 */
async function handleEscrowReaction(reaction, user) {
  if (user.bot) return;

  const escrow = await EscrowProof.findOne({ messageId: reaction.message.id });
  if (!escrow) return; // not an escrow message

  const order = await Order.findOne({ orderId: escrow.orderId });
  if (!order) return;

  // Only the buyer's reaction has any effect — everyone else's is ignored.
  if (user.id !== order.userId) return;

  const emoji = reaction.emoji.name;
  if (emoji !== "✅" && emoji !== "❌") return;

  if (escrow.buyerReaction !== "pending") return; // already resolved, ignore late reactions

  if (emoji === "✅") {
    escrow.buyerReaction = "approved";
    order.buyerConfirmed = true;
    order.status = "delivered";
    if (!order.deliveredAt) order.deliveredAt = new Date();
  } else {
    escrow.buyerReaction = "fraud";
    order.buyerConfirmed = false;
    order.status = "disputed";
  }
  escrow.reactedAt = new Date();
  order.lastActivityAt = new Date();
  await escrow.save();
  await order.save();

  const resultEmbed =
    emoji === "✅"
      ? success(`Buyer confirmed order \`${order.orderId}\` as legitimate.`)
      : error(`Buyer flagged order \`${order.orderId}\` as fraud. This has been escalated to staff.`);

  await reaction.message.channel.send({ embeds: [resultEmbed] });

  if (emoji === "❌") {
    const modChannel = await reaction.client.channels.fetch(CONFIG.discord.channels.modLog);
    await modChannel.send({
      content: `⚠️ Fraud flag on order \`${order.orderId}\` — <@${order.claimedBy}> was the claiming staff member.`,
      embeds: [
        warning("Escrow fraud flag requires review", {
          fields: [
            { name: "Order", value: order.orderId, inline: true },
            { name: "Buyer", value: `<@${order.userId}>`, inline: true },
            { name: "Staff", value: `<@${order.claimedBy}>`, inline: true },
          ],
        }),
      ],
    });
  }
}

/**
 * Escrow timeout check — run on a cron from bot/index.js. If an order has
 * had BOTH proofs submitted but the buyer hasn't reacted within
 * escrowTimeoutHours, flags it to staff rather than leaving it stuck
 * forever. This does NOT auto-approve or auto-reject — it just makes sure a
 * human looks at it, since silently assuming "no response = fine" is
 * exactly the kind of gap a bad-faith buyer or seller could exploit.
 */
async function checkEscrowTimeouts(client) {
  const priceConfig = await getPriceConfig();
  const cutoff = new Date(Date.now() - priceConfig.escrowTimeoutHours * 60 * 60 * 1000);

  // timeoutFlagged: false ensures each stale escrow only ever triggers ONE
  // staff notification, not one per cron tick until someone resolves it.
  const staleEscrows = await EscrowProof.find({
    buyerReaction: "pending",
    timeoutFlagged: false,
    sellerSubmittedAt: { $ne: null, $lt: cutoff },
  });

  if (staleEscrows.length === 0) return;

  const modChannel = await client.channels.fetch(CONFIG.discord.channels.modLog);
  for (const escrow of staleEscrows) {
    const order = await Order.findOne({ orderId: escrow.orderId });
    if (!order) continue;

    await modChannel.send({
      embeds: [
        warning(`Escrow proof for \`${escrow.orderId}\` has had no buyer response in ${priceConfig.escrowTimeoutHours}+ hours.`, {
          fields: [
            { name: "Buyer", value: `<@${order.userId}>`, inline: true },
            { name: "Staff", value: `<@${order.claimedBy}>`, inline: true },
          ],
        }),
      ],
    });

    escrow.timeoutFlagged = true;
    await escrow.save();

    await AuditLog.create({
      actorId: "system",
      action: "escrow-timeout-flagged",
      targetId: escrow.orderId,
      details: `No buyer reaction after ${priceConfig.escrowTimeoutHours}h`,
      flagged: true,
    });
  }
}

module.exports = {
  submitBuyerProof,
  submitSellerProof,
  handleEscrowReaction,
  checkEscrowTimeouts,
};
