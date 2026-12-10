/**
 * bot/handlers/order_handler.js
 * ============================================================================
 * Covers the full order lifecycle from the Discord side:
 *   setupPanel -> order modal -> group verification check -> order created
 *   -> posted to #order-feed -> staff claims/verifies/delivers/cancels
 *   -> delivery starts the vouch deadline clock (see vouch_handler.js)
 *
 * The website's /api/order route (built in pass 4) creates Order documents
 * through the same Mongoose model with the same field names, so an order
 * placed on the web and one placed via this modal are indistinguishable
 * once they're in the database — the ONLY difference is the `source` field.
 * ========================================================================= */

const {
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
} = require("discord.js");
const { CONFIG, createEmbed, success, error, info, getPriceConfig } = require("../config");
const {
  generateSecureId,
  getRobloxId,
  checkGroupVerification,
  calculatePriceBDT,
  calculateReferralEarning,
} = require("../utils");
const { Order, User, calculateTier } = require("../../database/schemas");

/* ============================================================================
 * SETUP PANEL
 * ========================================================================= */

async function setupPanel(interaction) {
  if (interaction.channel.type !== ChannelType.GuildText) {
    await interaction.reply({
      embeds: [error("This command can only be used in a server text channel.")],
      ephemeral: true,
    });
    return;
  }

  const { t } = require("../i18n");

  // This panel is posted ONCE by staff and viewed by every customer — it
  // can't be personalized per-viewer the way a modal reply can, so it
  // shows English AND Bangla together rather than picking one. Everything
  // downstream of a click (the modal, its validation, confirmations) DOES
  // respect the clicking user's /language preference — see
  // handleOrderModalSubmit below.
  const embed = createEmbed({
    title: `${t("en", "orderPanelTitle")} / ${t("bn", "orderPanelTitle").replace("🛒 RENTAGONE — ", "")}`,
    description: `${t("en", "orderPanelDescription")}\n\n---\n\n${t("bn", "orderPanelDescription")}`,
    color: CONFIG.theme.primary,
  });

  const menu = new StringSelectMenuBuilder()
    .setCustomId("order_panel_select")
    .setPlaceholder("Choose an option... / একটি অপশন বেছে নিন...")
    .addOptions([
      { label: "Buy Robux / Robux কিনুন", description: "Place a new order / নতুন অর্ডার করুন", value: "order_robux", emoji: "💎" },
      { label: "Support Ticket / সাপোর্ট টিকেট", description: "Get help from staff / স্টাফের সাহায্য নিন", value: "support_ticket", emoji: "🎫" },
    ]);

  const row = new ActionRowBuilder().addComponents(menu);
  await interaction.channel.send({ embeds: [embed], components: [row] });
  await interaction.reply({ embeds: [success("Order panel deployed.")], ephemeral: true });
}

/**
 * Handles the select menu interaction from setupPanel(). Routes to the order
 * modal or hands off to the ticket creation flow.
 */
async function handlePanelSelect(interaction) {
  const choice = interaction.values[0];
  if (choice === "order_robux") {
    await showOrderModal(interaction);
  } else if (choice === "support_ticket") {
    // Ticket creation lives in ticket_handler.js (built in pass 3) — imported
    // lazily here to avoid a circular require, since ticket_handler also
    // needs order context for "order-issue" tickets.
    const { showTicketTypeSelect } = require("./ticket_handler");
    await showTicketTypeSelect(interaction);
  }
}

/* ============================================================================
 * ORDER MODAL
 * ========================================================================= */

async function showOrderModal(interaction) {
  const modal = new ModalBuilder().setCustomId("order_modal").setTitle("Place an Order — RENTAGONE");

  const robloxUsername = new TextInputBuilder()
    .setCustomId("roblox_username")
    .setLabel("Your Roblox Username")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(50);

  const robuxAmount = new TextInputBuilder()
    .setCustomId("robux_amount")
    .setLabel("Robux Amount")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder("e.g. 1000");

  const method = new TextInputBuilder()
    .setCustomId("order_method")
    .setLabel("Method: grouppayout or taxcovered")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder("grouppayout");

  const paymentMethod = new TextInputBuilder()
    .setCustomId("payment_method")
    .setLabel("Payment: bKash, Nagad, or Crypto")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setPlaceholder("bKash");

  const trxId = new TextInputBuilder()
    .setCustomId("trx_id")
    .setLabel("Transaction ID (or promo code)")
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(100);

  modal.addComponents(
    new ActionRowBuilder().addComponents(robloxUsername),
    new ActionRowBuilder().addComponents(robuxAmount),
    new ActionRowBuilder().addComponents(method),
    new ActionRowBuilder().addComponents(paymentMethod),
    new ActionRowBuilder().addComponents(trxId)
  );

  await interaction.showModal(modal);
}

/**
 * Handles order_modal submission. This is the core validation gate:
 * Roblox lookup -> group verification -> duplicate trxId check -> order
 * creation -> feed post. Any failure returns an ephemeral error and creates
 * NOTHING — a half-created order is worse than a rejected one.
 */
async function handleOrderModalSubmit(interaction) {
  await interaction.deferReply({ ephemeral: true });

  const { t } = require("../i18n");
  // Fetched FIRST, before any validation, specifically so every error
  // message below — not just the ones after the Roblox lookup — can be
  // shown in the customer's preferred language.
  let userDoc = await User.findOne({ discordId: interaction.user.id });
  const lang = userDoc?.language || "en";

  const robloxUsernameInput = interaction.fields.getTextInputValue("roblox_username").trim();
  const robuxAmountRaw = interaction.fields.getTextInputValue("robux_amount").trim();
  const methodRaw = interaction.fields.getTextInputValue("order_method").trim().toLowerCase();
  const paymentMethodRaw = interaction.fields.getTextInputValue("payment_method").trim();
  const trxId = interaction.fields.getTextInputValue("trx_id").trim();

  // --- Input validation ---
  const robuxAmount = parseInt(robuxAmountRaw, 10);
  if (!Number.isInteger(robuxAmount) || robuxAmount <= 0) {
    await interaction.editReply({ embeds: [error(t(lang, "invalidRobuxAmount"))] });
    return;
  }

  if (!["grouppayout", "taxcovered"].includes(methodRaw)) {
    await interaction.editReply({
      embeds: [error(t(lang, "invalidMethod"))],
    });
    return;
  }

  const paymentMethodMap = { bkash: "bKash", nagad: "Nagad", crypto: "Crypto" };
  const paymentMethod = paymentMethodMap[paymentMethodRaw.toLowerCase()];
  if (!paymentMethod) {
    await interaction.editReply({
      embeds: [error(t(lang, "invalidPaymentMethod"))],
    });
    return;
  }

  // --- Roblox lookup ---
  let robloxUser;
  try {
    robloxUser = await getRobloxId(robloxUsernameInput);
  } catch (e) {
    await interaction.editReply({
      embeds: [error(t(lang, "robloxLookupFailed"))],
    });
    return;
  }
  if (!robloxUser) {
    await interaction.editReply({
      embeds: [error(t(lang, "robloxUserNotFound", robloxUsernameInput))],
    });
    return;
  }

  // --- Duplicate trxId check ---
  // Only checked against non-cancelled orders — a cancelled order's trxId
  // is fair game to reuse, since the payment behind it was never captured.
  const existingOrder = await Order.findOne({ trxId, status: { $ne: "cancelled" } });
  if (existingOrder) {
    await interaction.editReply({
      embeds: [
        error("This transaction ID has already been used on another order.", {
          fields: [{ name: "Existing order", value: existingOrder.orderId }],
        }),
      ],
    });
    return;
  }

  // --- Get or create user doc (already fetched above for language lookup;
  // this just fills in Roblox info if the doc didn't exist yet) ---
  if (!userDoc) {
    userDoc = await User.create({
      discordId: interaction.user.id,
      discordUsername: interaction.user.username,
      robloxId: robloxUser.id.toString(),
      robloxName: robloxUser.name,
    });
  }

  // --- Group verification (14-day hold from account creation) — grouppayout ONLY, taxcovered bypasses ---
  const priceConfig = await getPriceConfig();
  if (methodRaw === "grouppayout") {
    let groupCheck;
    try {
      groupCheck = await checkGroupVerification(
        robloxUser.id,
        CONFIG.discord.groupId,
        userDoc.createdAt,
        priceConfig.verificationGroupDays
      );
    } catch (e) {
      await interaction.editReply({
        embeds: [error("Couldn't verify your Roblox group membership right now. Please try again shortly.")],
      });
      return;
    }

    if (!groupCheck.inGroup) {
      await interaction.editReply({
        embeds: [
          error(t(lang, "mustJoinGroup"), {
            fields: [{ name: "Join here", value: CONFIG.branding.groupJoinUrl }],
          }),
        ],
      });
      return;
    }

    if (!groupCheck.eligible) {
      await interaction.editReply({
        embeds: [
          error(t(lang, "stillWaiting", groupCheck.daysRemaining), {
            fields: [{ name: "Days remaining", value: `${groupCheck.daysRemaining}` }],
          }),
        ],
      });
      return;
    }
    // eligible === true: falls through to order creation below.
  }

  // --- Price calculation ---
  const priceBDT = await calculatePriceBDT(robuxAmount);

  // --- Create order ---
  const orderId = await generateUniqueOrderId();
  const order = await Order.create({
    orderId,
    userId: interaction.user.id,
    robloxId: robloxUser.id.toString(),
    robloxUsername: robloxUser.name,
    roblox: robuxAmount,
    method: methodRaw,
    paymentMethod,
    trxId,
    priceBDT,
    status: "pending",
    source: "discord",
  });

  // --- Post to order feed ---
  await postOrderToFeed(interaction.client, order);

  await interaction.editReply({
    embeds: [
      success(t(lang, "orderPlaced", orderId), {
        fields: [
          { name: "Robux", value: robuxAmount.toString(), inline: true },
          { name: "Price", value: `${priceBDT} BDT`, inline: true },
          { name: "Payment method", value: paymentMethod, inline: true },
          { name: "Status", value: t(lang, "orderPending"), inline: false },
        ],
      }),
    ],
  });
}

/**
 * Generates an order ID and re-rolls on the (astronomically unlikely)
 * chance of a collision against existing orders. crypto.randomBytes(4)
 * gives 4.3 billion combinations per prefix, but we check anyway because
 * "unlikely" isn't "impossible" for something as important as an order ID.
 */
async function generateUniqueOrderId() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateSecureId("RAG");
    const exists = await Order.findOne({ orderId: candidate });
    if (!exists) return candidate;
  }
  throw new Error("Failed to generate a unique order ID after 5 attempts — this should never happen.");
}

/* ============================================================================
 * ORDER FEED
 * ========================================================================= */

async function postOrderToFeed(client, order) {
  const priceConfig = await getPriceConfig();
  const paymentNumber =
    priceConfig.paymentNumbers[order.paymentMethod.toLowerCase()] || "Not configured — contact staff";

  const embed = createEmbed({
    title: `New Order — ${order.orderId}`,
    color: CONFIG.theme.primary,
    fields: [
      { name: "Buyer", value: `<@${order.userId}>`, inline: true },
      { name: "Roblox User", value: order.robloxUsername, inline: true },
      { name: "Robux", value: order.roblox.toString(), inline: true },
      { name: "Price", value: `${order.priceBDT} BDT`, inline: true },
      { name: "Method", value: order.method, inline: true },
      { name: "Payment", value: order.paymentMethod, inline: true },
      { name: "Trx ID", value: order.trxId, inline: false },
      { name: "Receiving number used", value: paymentNumber.toString(), inline: false },
      { name: "Status", value: order.status, inline: true },
      { name: "Source", value: order.source, inline: true },
    ],
    footer: `Order ID: ${order.orderId}`,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`orderbtn_claim_${order.orderId}`)
      .setLabel("Claim")
      .setStyle(ButtonStyle.Primary)
      .setEmoji("🙋"),
    new ButtonBuilder()
      .setCustomId(`orderbtn_verify_${order.orderId}`)
      .setLabel("Verify")
      .setStyle(ButtonStyle.Secondary)
      .setEmoji("🔍"),
    new ButtonBuilder()
      .setCustomId(`orderbtn_deliver_${order.orderId}`)
      .setLabel("Deliver")
      .setStyle(ButtonStyle.Success)
      .setEmoji("📦"),
    new ButtonBuilder()
      .setCustomId(`orderbtn_cancel_${order.orderId}`)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Danger)
      .setEmoji("✖️")
  );

  const channel = await client.channels.fetch(CONFIG.discord.channels.orderFeed);
  await channel.send({ embeds: [embed], components: [row] });
}

/* ============================================================================
 * ORDER FEED BUTTON HANDLERS
 * customId format: orderbtn_{action}_{orderId}
 * We use a fixed "orderbtn" prefix (rather than "order") specifically so
 * splitting on "_" is unambiguous — order IDs themselves contain no
 * underscores (format RAG-XXXXXXXX, hyphen not underscore), so
 * customId.split("_") always yields exactly ["orderbtn", action, orderId].
 * ========================================================================= */

async function handleOrderButton(interaction) {
  const { guardAndReply } = require("./roleCheck");
  const [, action, orderId] = interaction.customId.split("_");

  const order = await Order.findOne({ orderId });
  if (!order) {
    await interaction.reply({ embeds: [error(`Order \`${orderId}\` not found.`)], ephemeral: true });
    return;
  }

  const actorUserDoc = await User.findOne({ discordId: interaction.user.id });
  // All order feed actions (claim/verify/deliver/cancel) require Admin+ —
  // "force-verify" is the permission-table entry for staff-side order
  // management, reused here since these buttons are exactly that.
  if (await guardAndReply(interaction, "force-verify", actorUserDoc)) return;

  if (action === "claim") {
    await handleClaim(interaction, order);
  } else if (action === "verify") {
    await handleVerify(interaction, order);
  } else if (action === "deliver") {
    await handleDeliver(interaction, order);
  } else if (action === "cancel") {
    await handleCancelPrompt(interaction, order);
  }
}

async function handleClaim(interaction, order) {
  if (order.claimedBy) {
    await interaction.reply({
      embeds: [error(`Already claimed by <@${order.claimedBy}>.`)],
      ephemeral: true,
    });
    return;
  }
  order.claimedBy = interaction.user.id;
  order.status = "claimed";
  order.lastActivityAt = new Date();
  await order.save();

  await interaction.reply({ embeds: [success(`Order \`${order.orderId}\` claimed by <@${interaction.user.id}>.`)] });
}

async function handleVerify(interaction, order) {
  order.status = "verified";
  order.lastActivityAt = new Date();
  await order.save();
  await interaction.reply({ embeds: [success(`Order \`${order.orderId}\` marked as verified.`)] });
}

async function handleDeliver(interaction, order) {
  order.status = "delivered";
  order.deliveredAt = new Date();
  order.lastActivityAt = new Date();
  await order.save();

  // Decrement live stock and increment the lifetime-sold counter — both on
  // the same GlobalStat singleton the public /stock command and the
  // website's public stats display read from. Stock is floored at 0
  // rather than allowed to go negative (if staff sell ahead of an
  // inventory update, that's a real oversell situation staff should see
  // reflected as "0 in stock," not a negative number that looks broken).
  const { GlobalStat } = require("../../database/schemas");
  let stat = await GlobalStat.findOne({ id: "main" });
  if (!stat) stat = await GlobalStat.create({ id: "main" });
  stat.robuxInStock = Math.max(0, stat.robuxInStock - order.roblox);
  stat.baseRobuxSold += order.roblox;
  await stat.save();

  // Update the buyer's totalRobuxPurchased and lastDeliveredAt — this is
  // what starts the vouch deadline clock (see vouch_handler.js's cron) and
  // what feeds tier calculation.
  const buyer = await User.findOne({ discordId: order.userId });
  if (buyer) {
    buyer.totalRobuxPurchased += order.roblox;
    buyer.totalSpent += order.priceBDT;
    buyer.tier = calculateTier(buyer.totalRobuxPurchased);
    buyer.lastDeliveredAt = new Date();
    buyer.vouchDeadlineWarned1h = false;
    await buyer.save();

    // Referral payout, if this buyer was referred by someone.
    if (buyer.referredBy) {
      const earning = await calculateReferralEarning(order.roblox);
      if (earning > 0) {
        const referrer = await User.findOne({ discordId: buyer.referredBy });
        if (referrer) {
          referrer.referralRobuxEarned += earning;
          await referrer.save();
          try {
            const referrerUser = await interaction.client.users.fetch(referrer.discordId);
            await referrerUser.send({
              embeds: [
                success(`You earned ${earning} Robux from a referral!`, {
                  fields: [{ name: "From order", value: order.orderId }],
                }),
              ],
            });
          } catch (e) {
            // DMs closed — referral credit still applied, just not notified.
          }
        }
      }
    }

    try {
      const buyerUser = await interaction.client.users.fetch(order.userId);
      const priceConfig = await getPriceConfig();
      await buyerUser.send({
        embeds: [
          success(`Your order \`${order.orderId}\` has been delivered!`, {
            fields: [
              {
                name: `⏰ Vouch within ${priceConfig.vouchDeadlineHours} hours`,
                value: "Use `/vouch` to leave a review. Missing the deadline results in a strike.",
              },
            ],
          }),
        ],
      });
    } catch (e) {
      // DMs closed — order is still marked delivered.
    }
  }

  await interaction.reply({ embeds: [success(`Order \`${order.orderId}\` marked as delivered.`)] });
}

async function handleCancelPrompt(interaction, order) {
  const modal = new ModalBuilder()
    .setCustomId(`ordercancelmodal_${order.orderId}`)
    .setTitle(`Cancel Order ${order.orderId}`);

  const reasonInput = new TextInputBuilder()
    .setCustomId("cancel_reason")
    .setLabel("Reason for cancellation")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(500);

  modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
  await interaction.showModal(modal);
}

async function handleCancelModalSubmit(interaction, orderId) {
  const reason = interaction.fields.getTextInputValue("cancel_reason").trim();
  const order = await Order.findOne({ orderId });
  if (!order) {
    await interaction.reply({ embeds: [error(`Order \`${orderId}\` not found.`)], ephemeral: true });
    return;
  }

  order.status = "cancelled";
  order.cancelReason = reason;
  order.lastActivityAt = new Date();
  await order.save();

  await interaction.reply({ embeds: [success(`Order \`${orderId}\` cancelled.`)] });

  try {
    const buyerUser = await interaction.client.users.fetch(order.userId);
    await buyerUser.send({
      embeds: [
        error(`Your order \`${orderId}\` was cancelled.`, {
          fields: [{ name: "Reason", value: reason }],
        }),
      ],
    });
  } catch (e) {
    // DMs closed.
  }
}

module.exports = {
  setupPanel,
  handlePanelSelect,
  showOrderModal,
  handleOrderModalSubmit,
  generateUniqueOrderId,
  postOrderToFeed,
  handleOrderButton,
  handleCancelModalSubmit,
};
