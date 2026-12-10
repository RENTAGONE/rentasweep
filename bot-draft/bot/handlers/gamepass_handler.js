const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder } = require("discord.js");
const { CONFIG, success, error, info } = require("../config");
const { getRobloxId } = require("../utils");
const { GamepassOrder, GamepassPriceTier, PriceConfig } = require("../../database/schemas");
const crypto = require("crypto");

/**
 * Bot-side gamepass ordering — mirrors app/api/gamepass/*.ts on the
 * website exactly (same GamepassOrder/GamepassPriceTier collections, same
 * pricing math, same Roblox verification endpoint), since both surfaces
 * write to the same shared database. This was the gap flagged when the
 * website-only gamepass flow was built: without this, a Discord-only
 * customer had no way to place a gamepass order at all.
 *
 * Discord-side flow is /gamepass (opens amount+method modal) -> bot
 * looks up the Roblox account by the user's ALREADY-LINKED robloxId on
 * their User doc (no soft-login step needed here — unlike the website,
 * a Discord command always comes from an authenticated Discord user, so
 * there's no "soft login" concept to replicate; the discordId is known
 * from message one) -> a second modal/button flow for the gamepass link
 * -> auto-verify against Roblox, same as the website.
 */

function generateId(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

async function showGamepassModal(interaction) {
  const modal = new ModalBuilder().setCustomId("gamepass_create_modal").setTitle("Gamepass Order");

  const amountInput = new TextInputBuilder()
    .setCustomId("gamepass_amount")
    .setLabel("Robux amount")
    .setStyle(TextInputStyle.Short)
    .setRequired(true);

  const taxInput = new TextInputBuilder()
    .setCustomId("gamepass_tax_covered")
    .setLabel("Tax covered? (yes/no)")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder("no = cheaper, ~30% less; yes = full amount");

  const paymentInput = new TextInputBuilder()
    .setCustomId("gamepass_payment_method")
    .setLabel("Payment method (bKash/Nagad/Crypto)")
    .setStyle(TextInputStyle.Short)
    .setRequired(true);

  modal.addComponents(
    new ActionRowBuilder().addComponents(amountInput),
    new ActionRowBuilder().addComponents(taxInput),
    new ActionRowBuilder().addComponents(paymentInput)
  );

  await interaction.showModal(modal);
}

async function handleGamepassCreateModalSubmit(interaction) {
  const { User } = require("../../database/schemas");
  const userDoc = await User.findOne({ discordId: interaction.user.id });
  if (!userDoc) {
    await interaction.reply({ embeds: [error("Run a verification command first so we have your account on file.")], ephemeral: true });
    return;
  }

  const robuxAmount = parseInt(interaction.fields.getTextInputValue("gamepass_amount"), 10);
  const taxCoveredRaw = interaction.fields.getTextInputValue("gamepass_tax_covered").trim().toLowerCase();
  const paymentRaw = interaction.fields.getTextInputValue("gamepass_payment_method").trim().toLowerCase();

  if (!Number.isInteger(robuxAmount) || robuxAmount <= 0) {
    await interaction.reply({ embeds: [error("Robux amount must be a positive whole number.")], ephemeral: true });
    return;
  }
  const taxCovered = taxCoveredRaw === "yes" || taxCoveredRaw === "y" || taxCoveredRaw === "true";
  const paymentMap = { bkash: "bKash", nagad: "Nagad", crypto: "Crypto" };
  const paymentMethod = paymentMap[paymentRaw];
  if (!paymentMethod) {
    await interaction.reply({ embeds: [error("Payment method must be bKash, Nagad, or Crypto.")], ephemeral: true });
    return;
  }
  if (!userDoc.robloxId || !userDoc.robloxName) {
    await interaction.reply({
      embeds: [error("Link your Roblox account first with the verification command before ordering.")],
      ephemeral: true,
    });
    return;
  }

  await interaction.deferReply({ ephemeral: true });

  let priceBDT;
  if (taxCovered) {
    const tier = await GamepassPriceTier.findOne({ robuxAmount });
    if (!tier) {
      await interaction.editReply({
        embeds: [error(`No tax-covered price is set yet for ${robuxAmount} Robux. Contact staff directly for this amount.`)],
      });
      return;
    }
    priceBDT = tier.priceBDT;
  } else {
    const priceConfig = await PriceConfig.findOne({ id: "main" });
    priceBDT = Math.round((robuxAmount / priceConfig.baseRobuxUnit) * priceConfig.baseBDT);
  }

  const gamepassOrder = await GamepassOrder.create({
    gamepassOrderId: generateId("GPO"),
    discordId: userDoc.discordId,
    robloxId: userDoc.robloxId,
    robloxUsername: userDoc.robloxName,
    roblox: robuxAmount,
    taxCovered,
    priceBDT,
    paymentMethod,
    status: "pending-link",
  });

  const expectedGamepassPrice = taxCovered ? Math.ceil(robuxAmount / 0.7) : robuxAmount;

  await interaction.editReply({
    embeds: [
      success(
        `Order ${gamepassOrder.gamepassOrderId} started — ${priceBDT} BDT.\n\n` +
          `Create a Roblox gamepass priced at **${expectedGamepassPrice} Robux**, then run ` +
          `\`/gamepass-link ${gamepassOrder.gamepassOrderId}\` with the link. We verify it before asking you to pay.`
      ),
    ],
  });
}

async function handleGamepassLinkCommand(interaction) {
  const gamepassOrderId = interaction.options.getString("order_id", true);
  const gamepassUrl = interaction.options.getString("link", true);

  await interaction.deferReply({ ephemeral: true });

  const order = await GamepassOrder.findOne({ gamepassOrderId });
  if (!order) {
    await interaction.editReply({ embeds: [error(`Order ${gamepassOrderId} not found.`)] });
    return;
  }
  if (order.discordId !== interaction.user.id) {
    await interaction.editReply({ embeds: [error("This isn't your order.")] });
    return;
  }
  if (order.status !== "pending-link") {
    await interaction.editReply({ embeds: [error(`This order is past the link-submission stage (status: ${order.status}).`)] });
    return;
  }

  const match = gamepassUrl.match(/game-pass\/(\d+)/) || gamepassUrl.match(/gamepass\/(\d+)/) || gamepassUrl.match(/^(\d+)$/);
  const gamepassId = match ? match[1] : null;
  if (!gamepassId) {
    await interaction.editReply({ embeds: [error("Couldn't find a gamepass ID in that link.")] });
    return;
  }

  let verifiedAmount = null;
  try {
    const res = await fetch(`https://economy.roblox.com/v1/game-pass/${gamepassId}/game-pass-product-info`);
    if (res.ok) {
      const data = await res.json();
      verifiedAmount = typeof data.PriceInRobux === "number" ? data.PriceInRobux : null;
    }
  } catch {
    // falls through to unverified, same as the website route
  }

  order.gamepassUrl = gamepassUrl;
  order.gamepassId = gamepassId;
  order.verifiedAmount = verifiedAmount;

  const expectedAmount = order.taxCovered ? Math.ceil(order.roblox / 0.7) : order.roblox;

  if (verifiedAmount === null) {
    order.verificationStatus = "unverified";
  } else if (verifiedAmount === expectedAmount) {
    order.verificationStatus = "auto-verified";
    order.status = "pending-payment";
  } else {
    order.verificationStatus = "mismatch";
  }
  await order.save();

  await postGamepassToChannel(interaction.client, order, expectedAmount);

  const statusMsg =
    order.verificationStatus === "auto-verified"
      ? "Verified! Staff will DM you payment details shortly."
      : order.verificationStatus === "mismatch"
        ? "The gamepass price doesn't match what we expected — a staff member will review this."
        : "Couldn't auto-check that link — a staff member will verify it manually.";

  await interaction.editReply({ embeds: [info(statusMsg)] });
}

async function postGamepassToChannel(client, order, expectedAmount) {
  const channelId = process.env.ORDER_FEED_CHANNEL_ID;
  if (!channelId) return;
  try {
    const channel = await client.channels.fetch(channelId);
    const embed = new EmbedBuilder()
      .setTitle(`Gamepass Link Submitted — ${order.gamepassOrderId}`)
      .setColor(order.verificationStatus === "mismatch" ? 0xef4444 : 0x10b981)
      .addFields(
        { name: "Roblox user", value: order.robloxUsername, inline: true },
        { name: "Expected Robux", value: String(expectedAmount), inline: true },
        { name: "Verified Robux", value: order.verifiedAmount === null ? "couldn't check" : String(order.verifiedAmount), inline: true },
        { name: "Status", value: order.verificationStatus, inline: true },
        { name: "Gamepass link", value: order.gamepassUrl }
      );
    await channel.send({ embeds: [embed] });
  } catch (err) {
    console.error("[gamepass_handler] failed to post to channel", err);
  }
}

module.exports = {
  showGamepassModal,
  handleGamepassCreateModalSubmit,
  handleGamepassLinkCommand,
};
