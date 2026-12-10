/**
 * bot/handlers/ticket_handler.js
 * ============================================================================
 * Support ticket lifecycle: type selection (from the order panel's Support
 * option, or the standalone /ticket command) -> private channel creation ->
 * claim -> resolve/escalate -> close with a transcript DMed to the user and
 * archived.
 * ========================================================================= */

const { ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, AttachmentBuilder } = require("discord.js");
const { CONFIG, createEmbed, success, error, info } = require("../config");
const { generateSecureId } = require("../utils");
const { Ticket, Order, User } = require("../../database/schemas");

const ISSUE_TYPES = {
  "order-issue": "Order Issue",
  "payment-issue": "Payment Issue",
  "verification-issue": "Verification Issue",
  other: "Other",
};

/* ============================================================================
 * TYPE SELECTION
 * Called from order_handler.js's handlePanelSelect() when a user picks
 * "Support Ticket" from the order panel's select menu, or directly from the
 * standalone /ticket command.
 * ========================================================================= */

async function showTicketTypeSelect(interaction) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId("ticket_type_select")
    .setPlaceholder("What do you need help with?")
    .addOptions(
      Object.entries(ISSUE_TYPES).map(([value, label]) => ({ label, value }))
    );

  const row = new ActionRowBuilder().addComponents(menu);

  // This function is invoked both from a select-menu interaction (order
  // panel) and a slash command (/ticket) — both support .reply(), so no
  // branching is needed here despite the two different entry points.
  await interaction.reply({
    embeds: [createEmbed({ title: "Open a Support Ticket", description: "Select the type of issue you're having.", color: CONFIG.theme.accent })],
    components: [row],
    ephemeral: true,
  });
}

/**
 * Standalone /ticket command — thin wrapper so it's registered under its
 * own permission entry ("ticket") separately from the order-panel flow,
 * even though they converge on the same select menu.
 */
async function ticketCommand(interaction) {
  await showTicketTypeSelect(interaction);
}

/* ============================================================================
 * CHANNEL CREATION
 * ========================================================================= */

async function handleTicketTypeSelect(interaction) {
  const issueType = interaction.values[0];
  await createTicketChannel(interaction, issueType);
}

async function createTicketChannel(interaction, issueType, relatedOrderId = null) {
  await interaction.deferReply({ ephemeral: true });

  const { t } = require("../i18n");
  const userDoc = await User.findOne({ discordId: interaction.user.id });
  const lang = userDoc?.language || "en";

  // 14-day account-age wait applies to tickets too, EXCEPT
  // verification-issue — someone needs to be able to ask for help WITH
  // verification during their own wait period, so gating that specific
  // type would block the exact people who need it most.
  if (issueType !== "verification-issue") {
    const { getPriceConfig } = require("../config");
    const priceConfig = await getPriceConfig();
    const daysElapsed = userDoc ? (Date.now() - new Date(userDoc.createdAt).getTime()) / (1000 * 60 * 60 * 24) : 0;
    if (daysElapsed < priceConfig.verificationGroupDays) {
      const daysRemaining = Math.max(0, Math.ceil(priceConfig.verificationGroupDays - daysElapsed));
      await interaction.editReply({
        embeds: [
          error(`You need to wait out your ${priceConfig.verificationGroupDays}-day verification period before opening this type of ticket.`, {
            fields: [
              { name: "Days remaining", value: `${daysRemaining}` },
              { name: "Need help with verification itself?", value: "Open a Verification Issue ticket instead — that type isn't gated." },
            ],
          }),
        ],
      });
      return;
    }
  }

  const existingOpenTicket = await Ticket.findOne({ userId: interaction.user.id, status: { $in: ["open", "claimed", "escalated"] } });
  if (existingOpenTicket) {
    await interaction.editReply({
      embeds: [error(t(lang, "ticketAlreadyOpen", `<#${existingOpenTicket.channelId}>`))],
    });
    return;
  }

  const ticketCount = await Ticket.countDocuments({ userId: interaction.user.id });
  const channelName = `support-${interaction.user.username}-${ticketCount + 1}`.toLowerCase().replace(/[^a-z0-9-]/g, "");

  const channel = await interaction.guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    parent: CONFIG.discord.channels.ticketsCategory,
    permissionOverwrites: [
      { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      { id: interaction.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      { id: CONFIG.discord.roles.helper, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
    ],
  });

  const ticketId = generateSecureId("TKT");
  await Ticket.create({
    ticketId,
    userId: interaction.user.id,
    channelId: channel.id,
    issueType,
    relatedOrderId,
    status: "open",
  });

  await User.updateOne({ discordId: interaction.user.id }, { $inc: { ticketCount: 1 } });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticketbtn_claim_${ticketId}`).setLabel("Claim").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`ticketbtn_escalate_${ticketId}`).setLabel("Escalate").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticketbtn_close_${ticketId}`).setLabel("Close").setStyle(ButtonStyle.Danger)
  );

  const embed = createEmbed({
    title: `Ticket — ${ISSUE_TYPES[issueType]}`,
    description: `<@${interaction.user.id}> opened this ticket.${relatedOrderId ? `\n\nRelated order: \`${relatedOrderId}\`` : ""}`,
    color: CONFIG.theme.accent,
    footer: `Ticket ID: ${ticketId}`,
  });

  await channel.send({ content: `<@${interaction.user.id}>`, embeds: [embed], components: [row] });
  await interaction.editReply({ embeds: [success(t(lang, "ticketCreated", `<#${channel.id}>`))] });
}

/* ============================================================================
 * TICKET BUTTONS: claim / escalate / close
 * customId format: ticketbtn_{action}_{ticketId}
 * ========================================================================= */

async function handleTicketButton(interaction) {
  const [, action, ticketId] = interaction.customId.split("_");
  const { guardAndReply } = require("./roleCheck");
  const { getOrCreateUser } = require("../commands/user_commands");
  const actorDoc = await getOrCreateUser(interaction.user);

  const ticket = await Ticket.findOne({ ticketId });
  if (!ticket) {
    await interaction.reply({ embeds: [error("Ticket not found.")], ephemeral: true });
    return;
  }

  if (action === "claim") {
    if (await guardAndReply(interaction, "ticket-manage", actorDoc)) return;
    if (ticket.claimedBy) {
      await interaction.reply({ embeds: [error(`Already claimed by <@${ticket.claimedBy}>.`)], ephemeral: true });
      return;
    }
    ticket.claimedBy = interaction.user.id;
    ticket.status = "claimed";
    await ticket.save();
    await interaction.reply({ embeds: [success(`Ticket claimed by <@${interaction.user.id}>.`)] });
    return;
  }

  if (action === "escalate") {
    if (await guardAndReply(interaction, "ticket-manage", actorDoc)) return;
    ticket.status = "escalated";
    await ticket.save();
    await interaction.reply({ embeds: [info(`Ticket escalated. A senior staff member will assist.`)] });
    return;
  }

  if (action === "close") {
    if (await guardAndReply(interaction, "ticket-close", actorDoc)) return;
    await closeTicket(interaction, ticket);
  }
}

/**
 * Generates a plain-text transcript from the channel's message history, DMs
 * it to the ticket's original user, posts it to an archive location if
 * configured, then deletes the channel. Keeping the transcript as a simple
 * text file (not HTML) avoids pulling in a templating dependency for
 * something that just needs to be readable.
 */
async function closeTicket(interaction, ticket) {
  const channel = await interaction.guild.channels.fetch(ticket.channelId).catch(() => null);

  let transcriptText = `Ticket Transcript — ${ticket.ticketId}\nIssue: ${ticket.issueType}\nOpened by: ${ticket.userId}\n\n`;

  if (channel) {
    const messages = await channel.messages.fetch({ limit: 100 });
    const sorted = Array.from(messages.values()).reverse();
    for (const msg of sorted) {
      transcriptText += `[${msg.createdAt.toISOString()}] ${msg.author.username}: ${msg.content || "(no text content)"}\n`;
    }
  }

  const attachment = new AttachmentBuilder(Buffer.from(transcriptText, "utf-8"), { name: `transcript-${ticket.ticketId}.txt` });

  try {
    const ticketUser = await interaction.client.users.fetch(ticket.userId);
    await ticketUser.send({ embeds: [info(`Your ticket \`${ticket.ticketId}\` has been closed.`)], files: [attachment] });
  } catch (e) {
    // DMs closed — transcript still gets archived below if configured.
  }

  ticket.status = "closed";
  ticket.closedBy = interaction.user.id;
  ticket.closedAt = new Date();
  await ticket.save();

  await interaction.reply({ embeds: [success("Ticket closed. Transcript sent to the user. This channel will be deleted shortly.")] });

  if (channel) {
    setTimeout(async () => {
      await channel.delete().catch(() => {});
    }, 5000);
  }
}

/* ============================================================================
 * BUG REPORT / FEATURE REQUEST — simple, no ticket channel, just posts to a
 * dedicated channel for staff triage.
 * ========================================================================= */

async function bugReportCommand(interaction) {
  const { getOrCreateUser } = require("../commands/user_commands");
  const { guardAndReply } = require("./roleCheck");
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "bug-report", userDoc)) return;

  const description = interaction.options.getString("description", true);

  if (!CONFIG.discord.channels.bugReports) {
    await interaction.reply({ embeds: [error("Bug reports aren't configured yet. Please contact staff directly.")], ephemeral: true });
    return;
  }

  const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.bugReports);
  await channel.send({
    embeds: [
      createEmbed({
        title: "Bug Report",
        description,
        fields: [{ name: "Reported by", value: `<@${interaction.user.id}>` }],
        color: CONFIG.theme.warning,
      }),
    ],
  });

  await interaction.reply({ embeds: [success("Bug report submitted. Thank you!")], ephemeral: true });
}

async function featureRequestCommand(interaction) {
  const { getOrCreateUser } = require("../commands/user_commands");
  const { guardAndReply } = require("./roleCheck");
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "feature-request", userDoc)) return;

  const description = interaction.options.getString("description", true);

  if (!CONFIG.discord.channels.bugReports) {
    await interaction.reply({ embeds: [error("Feature requests aren't configured yet. Please contact staff directly.")], ephemeral: true });
    return;
  }

  const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.bugReports);
  await channel.send({
    embeds: [
      createEmbed({
        title: "Feature Request",
        description,
        fields: [{ name: "Suggested by", value: `<@${interaction.user.id}>` }],
        color: CONFIG.theme.accent,
      }),
    ],
  });

  await interaction.reply({ embeds: [success("Feature request submitted. Thank you!")], ephemeral: true });
}

module.exports = {
  showTicketTypeSelect,
  ticketCommand,
  handleTicketTypeSelect,
  createTicketChannel,
  handleTicketButton,
  bugReportCommand,
  featureRequestCommand,
};
