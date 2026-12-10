/**
 * bot/commands/user_commands.js
 * ============================================================================
 * Every command here has "user" as its minimum permission tier in
 * CONFIG.commandPermissions — meaning guardAndReply() lets anyone through
 * the role check, though some can still be blocked by strike-based
 * privilege loss inside guardCommand's step 2.
 *
 * Each exported function is a slash command handler with signature
 * (interaction) — bot/index.js's interactionCreate router dispatches to
 * these by command name. See bot/index.js in pass 3 for the actual mapping.
 * ========================================================================= */

const { EmbedBuilder } = require("discord.js");
const { CONFIG, createEmbed, success, error, info, getPriceConfig } = require("../config");
const {
  getRobloxId,
  getPlayerInfo,
  getHeadshot,
  getGroupRank,
  getFullQuote,
  checkGroupVerification,
} = require("../utils");
const { User, Order, TIER_NAME_COLOR, TIER_GIVEAWAY_WEIGHT, Blacklist } = require("../../database/schemas");
const { guardAndReply } = require("../handlers/roleCheck");

/**
 * Helper used by nearly every command here: fetch or create the caller's
 * User document. Centralized so "first command ever run creates your
 * profile" behavior is consistent everywhere rather than reimplemented
 * per-command with subtly different defaults.
 */
async function getOrCreateUser(discordUser) {
  let doc = await User.findOne({ discordId: discordUser.id });
  if (!doc) {
    doc = await User.create({
      discordId: discordUser.id,
      discordUsername: discordUser.username,
    });
  }
  return doc;
}

/* ============================================================================
 * /verify — link Roblox account, check group status
 * ========================================================================= */

/**
 * Swaps a member's verification-stage role to match exactly one target
 * status, removing the other two stage roles if present. Centralized here
 * so every place that changes verification status (verify command, force-
 * verify, the guildMemberAdd listener in bot/index.js) does the swap
 * identically — a member should never hold two of these three roles at
 * once, and this is the one function responsible for guaranteeing that.
 */
async function syncVerificationRole(member, targetStatus) {
  const roleIds = {
    unverified: CONFIG.discord.roles.unverified,
    pending: CONFIG.discord.roles.pendingVerification,
    verified: CONFIG.discord.roles.verified,
  };

  for (const [status, roleId] of Object.entries(roleIds)) {
    const hasRole = member.roles.cache.has(roleId);
    if (status === targetStatus && !hasRole) {
      const role = await member.guild.roles.fetch(roleId).catch(() => null);
      if (role) await member.roles.add(role).catch(() => {});
    } else if (status !== targetStatus && hasRole) {
      await member.roles.remove(roleId).catch(() => {});
    }
  }
}

async function verifyCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "verify", userDoc)) return;

  const robloxUsername = interaction.options.getString("username", true);
  await interaction.deferReply({ ephemeral: true });

  let robloxUser;
  try {
    robloxUser = await getRobloxId(robloxUsername);
  } catch (e) {
    await interaction.editReply({ embeds: [error("Couldn't reach Roblox right now. Try again shortly.")] });
    return;
  }
  if (!robloxUser) {
    await interaction.editReply({ embeds: [error(`No Roblox user found with username \`${robloxUsername}\`.`)] });
    return;
  }

  userDoc.robloxId = robloxUser.id.toString();
  userDoc.robloxName = robloxUser.name;
  userDoc.linkedAt = new Date();

  const priceConfig = await getPriceConfig();
  let groupCheck;
  try {
    groupCheck = await checkGroupVerification(
      robloxUser.id,
      CONFIG.discord.groupId,
      userDoc.createdAt,
      priceConfig.verificationGroupDays
    );
  } catch (e) {
    await userDoc.save();
    await interaction.editReply({
      embeds: [
        info("Roblox account linked, but we couldn't check your group status right now.", {
          fields: [{ name: "Try again", value: "Run `/verify` again shortly to check group status." }],
        }),
      ],
    });
    return;
  }

  if (!groupCheck.inGroup) {
    userDoc.verificationStatus = "unverified";
    await userDoc.save();
    await interaction.editReply({
      embeds: [
        error("Roblox account linked, but you're not in our group yet.", {
          fields: [{ name: "Join here", value: CONFIG.branding.groupJoinUrl }],
        }),
      ],
    });
    return;
  }

  if (!groupCheck.eligible) {
    userDoc.verificationStatus = "pending";
    await userDoc.save();
    await syncVerificationRole(interaction.member, "pending");
    await interaction.editReply({
      embeds: [
        info(`Roblox linked. Still waiting on your group membership period.`, {
          fields: [{ name: "Days remaining", value: `${groupCheck.daysRemaining}` }],
        }),
      ],
    });
    return;
  }

  // Eligible!
  userDoc.verificationStatus = "verified";
  await userDoc.save();
  await syncVerificationRole(interaction.member, "verified");

  await interaction.editReply({ embeds: [success("You're fully verified! You can now place orders.")] });
}

/* ============================================================================
 * /profile
 * ========================================================================= */

async function profileCommand(interaction) {
  const targetUser = interaction.options.getUser("user") || interaction.user;
  const userDoc = await getOrCreateUser(targetUser);
  if (await guardAndReply(interaction, "profile", userDoc)) return;

  const orderCount = await Order.countDocuments({ userId: targetUser.id, status: "delivered" });

  const embed = new EmbedBuilder()
    .setColor(parseInt(TIER_NAME_COLOR[userDoc.tier].replace("#", ""), 16))
    .setTitle(`${targetUser.username}'s Profile`)
    .setThumbnail(targetUser.displayAvatarURL())
    .addFields(
      { name: "Tier", value: `${userDoc.tier} (${TIER_GIVEAWAY_WEIGHT[userDoc.tier]}x giveaway weight)`, inline: true },
      { name: "Coins", value: userDoc.coins.toString(), inline: true },
      { name: "Strikes", value: `${userDoc.vouchStrikes}/3`, inline: true },
      { name: "Total Robux purchased", value: userDoc.totalRobuxPurchased.toString(), inline: true },
      { name: "Total spent", value: `${userDoc.totalSpent} BDT`, inline: true },
      { name: "Orders delivered", value: orderCount.toString(), inline: true },
      { name: "Roblox account", value: userDoc.robloxName || "Not linked", inline: true },
      { name: "Verification", value: userDoc.verificationStatus, inline: true },
      { name: "Referral Robux earned", value: userDoc.referralRobuxEarned.toString(), inline: true }
    )
    .setTimestamp();

  await interaction.reply({ embeds: [embed] });
}

/* ============================================================================
 * /pending — ephemeral list of the caller's non-final orders
 * ========================================================================= */

async function pendingCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "pending", userDoc)) return;

  const orders = await Order.find({
    userId: interaction.user.id,
    status: { $in: ["pending", "pending_proof", "claimed", "verified"] },
  }).sort({ createdAt: -1 });

  if (orders.length === 0) {
    await interaction.reply({ embeds: [info("You have no pending orders.")], ephemeral: true });
    return;
  }

  const fields = orders.map((o) => ({
    name: o.orderId,
    value: `${o.roblox} Robux — ${o.priceBDT} BDT — Status: **${o.status}**`,
  }));

  await interaction.reply({
    embeds: [createEmbed({ title: "Your Pending Orders", fields, color: CONFIG.theme.accent })],
    ephemeral: true,
  });
}

/* ============================================================================
 * /calc — public price calculator
 * ========================================================================= */

async function calcCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "calc", userDoc)) return;

  const { t } = require("../i18n");
  const lang = userDoc.language || "en";

  const robuxAmount = interaction.options.getInteger("robux", true);
  if (robuxAmount <= 0) {
    await interaction.reply({ embeds: [error(t(lang, "invalidRobuxAmount"))], ephemeral: true });
    return;
  }

  const quote = await getFullQuote(robuxAmount);
  await interaction.reply({
    embeds: [
      createEmbed({
        title: t(lang, "priceQuoteTitle", robuxAmount),
        fields: [
          { name: "BDT", value: `${quote.priceBDT} BDT`, inline: true },
          { name: "USD", value: `$${quote.priceUSD}`, inline: true },
          { name: "Base rate", value: quote.baseRate },
        ],
        color: CONFIG.theme.primary,
      }),
    ],
  });
}

/* ============================================================================
 * /ravatar — Roblox avatar + estimated Robux cost of worn items
 * ========================================================================= */

async function ravatarCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "ravatar", userDoc)) return;

  const username = interaction.options.getString("username", true);
  await interaction.deferReply();

  let robloxUser;
  try {
    robloxUser = await getRobloxId(username);
  } catch (e) {
    await interaction.editReply({ embeds: [error("Couldn't reach Roblox right now.")] });
    return;
  }
  if (!robloxUser) {
    await interaction.editReply({ embeds: [error(`No Roblox user found with username \`${username}\`.`)] });
    return;
  }

  const { getFullAvatar, getAvatarRobuxCost, getFullQuote } = require("../utils");

  let avatarUrl, cost;
  try {
    [avatarUrl, cost] = await Promise.all([getFullAvatar(robloxUser.id), getAvatarRobuxCost(robloxUser.id)]);
  } catch (e) {
    await interaction.editReply({ embeds: [error("Couldn't fetch that avatar's details right now.")] });
    return;
  }

  const quote = cost.totalRobux > 0 ? await getFullQuote(cost.totalRobux) : null;
  const priceLine =
    cost.totalRobux > 0
      ? `**${cost.totalRobux.toLocaleString()}** Robux  ·  ${quote.priceBDT} BDT  ·  $${quote.priceUSD}`
      : "No priced catalog items detected on this avatar.";

  const embed = createEmbed({
    title: `${robloxUser.displayName || robloxUser.name}'s Avatar`,
    description: `@${robloxUser.name}`,
    fields: [
      { name: "💎 Estimated Outfit Cost", value: priceLine },
      { name: "Items priced", value: `${cost.pricedItemCount} of ${cost.itemCount} worn items`, inline: true },
    ],
    color: CONFIG.theme.primary,
  });
  if (avatarUrl) embed.setImage(avatarUrl);

  await interaction.editReply({ embeds: [embed] });
}

/* ============================================================================
 * /roblox — public lookup
 * ========================================================================= */

async function robloxCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "roblox", userDoc)) return;

  const username = interaction.options.getString("username", true);
  await interaction.deferReply();

  let robloxUser;
  try {
    robloxUser = await getRobloxId(username);
  } catch (e) {
    await interaction.editReply({ embeds: [error("Couldn't reach Roblox right now.")] });
    return;
  }
  if (!robloxUser) {
    await interaction.editReply({ embeds: [error(`No Roblox user found with username \`${username}\`.`)] });
    return;
  }

  let playerInfo, headshot, groupInfo;
  try {
    [playerInfo, headshot, groupInfo] = await Promise.all([
      getPlayerInfo(robloxUser.id),
      getHeadshot(robloxUser.id).catch(() => null),
      getGroupRank(robloxUser.id, CONFIG.discord.groupId).catch(() => ({ inGroup: false, role: null })),
    ]);
  } catch (e) {
    await interaction.editReply({ embeds: [error("Couldn't fetch full Roblox account details right now.")] });
    return;
  }

  const accountAgeDays = Math.floor((Date.now() - new Date(playerInfo.created).getTime()) / (1000 * 60 * 60 * 24));

  const embed = createEmbed({
    title: playerInfo.displayName ? `${playerInfo.displayName} (@${playerInfo.name})` : playerInfo.name,
    fields: [
      { name: "Roblox ID", value: playerInfo.id.toString(), inline: true },
      { name: "Account age", value: `${accountAgeDays} days`, inline: true },
      { name: "In our group?", value: groupInfo.inGroup ? `Yes (${groupInfo.role})` : "No", inline: true },
      { name: "Profile", value: `https://www.roblox.com/users/${playerInfo.id}/profile` },
    ],
    thumbnail: headshot || undefined,
    color: CONFIG.theme.primary,
  });

  await interaction.editReply({ embeds: [embed] });
}

/* ============================================================================
 * /leaderboard — public, category-selectable
 * ========================================================================= */

const LEADERBOARD_CATEGORIES = {
  robux: { field: "totalRobuxPurchased", label: "💰 Top Robux Buyers", suffix: " Robux" },
  coins: { field: "coins", label: "🪙 Top Coin Earners", suffix: " coins" },
  referral: { field: "referralRobuxEarned", label: "🎁 Top Referrers", suffix: " Robux earned" },
};

const LEADERBOARD_PERIODS = {
  today: { hours: 24, label: "Today" },
  week: { hours: 24 * 7, label: "This Week" },
  month: { hours: 24 * 30, label: "This Month" },
};

/**
 * Time-boxed Robux leaderboards can't be answered from User.totalRobuxPurchased
 * — that field is a lifetime running total with no per-purchase timestamp,
 * so it has no way to express "bought the most in the last 24 hours." This
 * aggregates directly from Order.deliveredAt instead, grouping by buyer
 * within the requested window — a genuinely different query from the
 * all-time leaderboard's simple User field sort, not just a filter bolted
 * onto it.
 */
async function showTimeBoxedRobuxLeaderboard(interaction, period) {
  const periodConfig = LEADERBOARD_PERIODS[period];
  if (!periodConfig) {
    await interaction.reply({
      embeds: [error(`Period must be one of: ${Object.keys(LEADERBOARD_PERIODS).join(", ")}`)],
      ephemeral: true,
    });
    return;
  }

  const cutoff = new Date(Date.now() - periodConfig.hours * 60 * 60 * 1000);

  const results = await Order.aggregate([
    { $match: { status: "delivered", deliveredAt: { $gte: cutoff } } },
    { $group: { _id: "$userId", totalRobux: { $sum: "$roblox" } } },
    { $sort: { totalRobux: -1 } },
    { $limit: 10 },
  ]);

  if (results.length === 0) {
    await interaction.reply({ embeds: [info(`No delivered orders in this period (${periodConfig.label}).`)] });
    return;
  }

  // Aggregate gives raw discordId + total, not tier/username — fetch the
  // matching User docs in one query rather than one lookup per row.
  const userDocs = await User.find({ discordId: { $in: results.map((r) => r._id) } });
  const userMap = new Map(userDocs.map((u) => [u.discordId, u]));

  const medals = ["🥇", "🥈", "🥉"];
  const description = results
    .map((r, i) => {
      const rank = medals[i] || `${i + 1}.`;
      const user = userMap.get(r._id);
      const displayName = user ? user.discordUsername : `<@${r._id}>`;
      const tier = user ? ` (${user.tier})` : "";
      return `${rank} **${displayName}**${tier} — ${r.totalRobux} Robux`;
    })
    .join("\n");

  await interaction.reply({
    embeds: [
      createEmbed({
        title: `💰 Top Robux Buyers — ${periodConfig.label}`,
        description,
        color: CONFIG.theme.primary,
      }),
    ],
  });
}

async function leaderboardCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "leaderboard", userDoc)) return;

  const category = interaction.options?.getString?.("category") || "robux";
  const period = interaction.options?.getString?.("period") || "all-time";

  if (period !== "all-time" && category === "robux") {
    await showTimeBoxedRobuxLeaderboard(interaction, period);
    return;
  }

  const config = LEADERBOARD_CATEGORIES[category] || LEADERBOARD_CATEGORIES.robux;

  const topUsers = await User.find({ [config.field]: { $gt: 0 } })
    .sort({ [config.field]: -1 })
    .limit(10);

  if (topUsers.length === 0) {
    await interaction.reply({ embeds: [info("No leaderboard data yet.")] });
    return;
  }

  const medals = ["🥇", "🥈", "🥉"];
  const description = topUsers
    .map((u, i) => {
      const rank = medals[i] || `${i + 1}.`;
      return `${rank} **${u.discordUsername}** (${u.tier}) — ${u[config.field]}${config.suffix}`;
    })
    .join("\n");

  await interaction.reply({
    embeds: [createEmbed({ title: config.label, description, color: CONFIG.theme.primary })],
  });
}

/* ============================================================================
 * REFERRAL COMMANDS
 * ========================================================================= */

function generateReferralCode() {
  const random = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `REF-${random}`;
}

async function referralLinkCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "referral-link", userDoc)) return;

  if (!userDoc.referralCode) {
    let code;
    let attempts = 0;
    do {
      code = generateReferralCode();
      attempts++;
    } while ((await User.findOne({ referralCode: code })) && attempts < 5);
    userDoc.referralCode = code;
    await userDoc.save();
  }

  await interaction.reply({
    embeds: [
      createEmbed({
        title: "Your Referral Code",
        fields: [
          { name: "Code", value: userDoc.referralCode },
          {
            name: "How it works",
            value: "Share this code with new buyers. When they place an order and it's delivered, you earn Robux automatically.",
          },
        ],
        color: CONFIG.theme.primary,
      }),
    ],
    ephemeral: true,
  });
}

async function inventoryCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "inventory", userDoc)) return;

  await interaction.reply({
    embeds: [
      createEmbed({
        title: "Your Inventory",
        fields: [
          { name: "Coins", value: userDoc.coins.toString(), inline: true },
          { name: "Referral Robux earned", value: userDoc.referralRobuxEarned.toString(), inline: true },
          { name: "Tier", value: userDoc.tier, inline: true },
        ],
        color: CONFIG.theme.primary,
      }),
    ],
    ephemeral: true,
  });
}

async function referralInfoCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "referral-info", userDoc)) return;

  const referredUsers = await User.find({ referredBy: interaction.user.id });

  const embed = createEmbed({
    title: "Your Referral Stats",
    fields: [
      { name: "Total Robux earned from referrals", value: userDoc.referralRobuxEarned.toString(), inline: true },
      { name: "People you've referred", value: referredUsers.length.toString(), inline: true },
    ],
    color: CONFIG.theme.primary,
  });

  await interaction.reply({ embeds: [embed], ephemeral: true });
}

/* ============================================================================
 * /appeal
 * ========================================================================= */

async function appealCommand(interaction) {
  // Note: appeal is intentionally reachable even while blacklisted — see
  // roleCheck.js's exemptCommands list. getOrCreateUser + guardAndReply
  // still run normally; blacklist status doesn't block THIS command.
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "appeal", userDoc)) return;

  const blacklistEntry = await Blacklist.findOne({ userId: interaction.user.id });
  if (!blacklistEntry) {
    await interaction.reply({ embeds: [info("You're not currently blacklisted — no appeal needed.")], ephemeral: true });
    return;
  }
  if (blacklistEntry.appealStatus === "pending") {
    await interaction.reply({
      embeds: [info("You already have a pending appeal. Please wait for staff review.")],
      ephemeral: true,
    });
    return;
  }

  const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require("discord.js");
  const modal = new ModalBuilder().setCustomId("appealmodal").setTitle("Ban/Blacklist Appeal");
  const reasonInput = new TextInputBuilder()
    .setCustomId("appeal_reason")
    .setLabel("Why should we reconsider?")
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(500);
  modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
  await interaction.showModal(modal);
}

/* ============================================================================
 * /help and /commands — role-gated command visibility
 * ========================================================================= */

const COMMAND_DESCRIPTIONS = {
  verify: { desc: "Link your Roblox account and check group verification status.", usage: "/verify [roblox-username]" },
  profile: { desc: "View your (or someone else's) profile: tier, coins, strikes, spend.", usage: "/profile [user]" },
  pending: { desc: "See your orders that haven't finished yet.", usage: "/pending" },
  daily: { desc: "Claim your daily coin reward and build a streak.", usage: "/daily" },
  coinflip: { desc: "Wager coins on a coinflip.", usage: "/coinflip [amount]" },
  blackjack: { desc: "Play interactive blackjack with coin wagers.", usage: "/blackjack [amount]" },
  redeem: { desc: "Redeem a promo code.", usage: "/redeem [code]" },
  vouch: { desc: "Leave a review for a delivered order.", usage: "/vouch [order-id]" },
  gamepass: { desc: "Start an urgent order via Roblox gamepass (tax-covered or not).", usage: "/gamepass" },
  "gamepass-link": { desc: "Submit your gamepass link for verification after starting a gamepass order.", usage: "/gamepass-link [order-id] [link]" },
  "duty-board": { desc: "See who's handling what right now.", usage: "/duty-board" },
  calc: { desc: "Calculate the BDT/USD price for a Robux amount.", usage: "/calc [robux]" },
  roblox: { desc: "Look up a Roblox account's age, avatar, and group status.", usage: "/roblox [username]" },
  ravatar: { desc: "Show a Roblox avatar and the estimated Robux cost of what they're wearing.", usage: "/ravatar [username]" },
  leaderboard: { desc: "View top buyers, coin earners, or referrers. Robux Buyers supports Today/Week/Month time periods.", usage: "/leaderboard [category] [period]" },
  "vouch-count": { desc: "See how many approved vouches you (or someone else) have.", usage: "/vouch-count [user]" },
  "referral-link": { desc: "Get your unique referral code.", usage: "/referral-link" },
  inventory: { desc: "View your coins and referral earnings.", usage: "/inventory" },
  "referral-info": { desc: "See your referral stats and who you've referred.", usage: "/referral-info" },
  appeal: { desc: "Appeal a blacklist or ban.", usage: "/appeal" },
  dispute: { desc: "File a dispute on an order.", usage: "/dispute [order-id] [reason]" },
  "giveaway-join": { desc: "Join an active giveaway (click the Join button on the giveaway post).", usage: "Button-based, on the giveaway embed in #giveaways" },
  "giveaway-info": { desc: "View details and your entries for a giveaway.", usage: "/giveaway-info [giveaway-id]" },
  "giveaway-claim": { desc: "Claim a giveaway prize you won.", usage: "/giveaway-claim [giveaway-id]" },
  ticket: { desc: "Open a support ticket.", usage: "/ticket [issue-type]" },
  "bug-report": { desc: "Report a bug to staff.", usage: "/bug-report [description]" },
  "feature-request": { desc: "Suggest a new feature.", usage: "/feature-request [description]" },
  help: { desc: "Show the commands available to your role.", usage: "/help" },
  commands: { desc: "Preview which commands a specific role tier can access.", usage: "/commands [role]" },
  settings: { desc: "Toggle auto-delete for bot responses (personal, or universal if you're God-tier).", usage: "/settings [scope] [auto_delete]" },
  status: { desc: "Check bot uptime and database connection.", usage: "/status" },
  msg: { desc: "See how many tracked messages you (or someone else) have sent.", usage: "/msg [user]" },
  "verify-group": { desc: "Re-check your group membership status without re-entering your Roblox username.", usage: "/verify-group" },
  accuse: { desc: "Report a user to staff for review.", usage: "/accuse [user] [reason]" },
  confess: { desc: "Submit an anonymous confession for staff approval.", usage: "/confess [content]" },
  remind: { desc: "Set a personal reminder.", usage: "/remind [minutes] [message]" },
  afk: { desc: "Mark yourself AFK with an optional reason; clears on your next message.", usage: "/afk [reason]" },
  language: { desc: "Set your preferred language for order/verification/vouch messages (English or Bangla).", usage: "/language [en|bn]" },
  stock: { desc: "Check how much Robux is currently in stock.", usage: "/stock" },
  stats: { desc: "View combined business stats: stock, lifetime sold, and approved vouches.", usage: "/stats" },
  "vouch-approve": { desc: "Approve or reject a pending vouch.", usage: "Button-based, in #vouch-approval" },
  "ticket-close": { desc: "Close and archive a support ticket.", usage: "/ticket-close" },
  "my-duties": { desc: "Check your own assigned staff duties.", usage: "/my-duties" },
  warn: { desc: "Issue a warning strike to a user.", usage: "/warn [user] [reason]" },
  mute: { desc: "Timeout a user. Use a duration like 2h, 7d, or \"infinite\" for an indefinite mute (auto-renewed every 28 days until unmuted).", usage: "/mute [user] [duration] [reason]" },
  "force-verify": { desc: "Manually approve a user's verification.", usage: "/force-verify [user]" },
  ban: { desc: "Ban a user from the server.", usage: "/ban [user] [reason]" },
  kick: { desc: "Kick a user from the server.", usage: "/kick [user] [reason]" },
  unban: { desc: "Reverse a server ban.", usage: "/unban [user_id]" },
  mod: { desc: "Moderation tools: purge, lock, lockdown.", usage: "/mod [action]" },
  snipe: { desc: "View recently deleted messages.", usage: "/snipe [count]" },
  ghostping: { desc: "View ghost-ping history.", usage: "/ghostping" },
  "raid-defense": { desc: "Toggle automatic raid defense.", usage: "/raid-defense [on/off]" },
  "spam-monitor": { desc: "Toggle automatic spam monitoring.", usage: "/spam-monitor [on/off]" },
  slowmode: { desc: "Set a channel's message cooldown.", usage: "/slowmode [channel] [duration]" },
  "audit-log": { desc: "View recent staff actions.", usage: "/audit-log [filter]" },
  note: { desc: "Add an internal note to a user's record.", usage: "/note [user] [text]" },
  unmute: { desc: "Remove an active timeout from a user.", usage: "/unmute [user]" },
  "ticket-manage": { desc: "Manage an open support ticket (claim, escalate).", usage: "/ticket-manage [action]" },
  config: { desc: "View or edit live pricing/settings.", usage: "/config [setting] [value]" },
  "price-update": { desc: "Update the base Robux price (BDT and/or USD) — the friendly shortcut for the most commonly changed setting.", usage: "/price-update [bdt] [usd]" },
  promo: { desc: "Create or delete promo codes — supports unlimited uses, expiration, and giveaway bonus entries.", usage: "/promo create type:[discount|robux|coins|giveaway-entry] value:[n] max_uses:[n, omit for unlimited] duration_hours:[n, omit for never] code:[optional]" },
  blacklist: { desc: "Manually blacklist a user.", usage: "/blacklist [user] [reason]" },
  unblacklist: { desc: "Manually remove a user from the blacklist.", usage: "/unblacklist [user]" },
  announce: { desc: "Post an announcement.", usage: "/announce [title] [content]" },
  "giveaway-create": { desc: "Create a new giveaway.", usage: "/giveaway-create ..." },
  "giveaway-list": { desc: "List all active/upcoming giveaways.", usage: "/giveaway-list" },
  "giveaway-end": { desc: "Manually end a giveaway and select a winner.", usage: "/giveaway-end [id]" },
  "giveaway-cancel": { desc: "Cancel a giveaway and refund entries.", usage: "/giveaway-cancel [id] [reason]" },
  "giveaway-stats": { desc: "View entry breakdown for a giveaway.", usage: "/giveaway-stats [id]" },
  "ban-appeal-review": { desc: "Review a pending ban/blacklist appeal.", usage: "Button-based, in #appeals" },
  "command-override": { desc: "Block a command for a specific role or user, on top of its normal minimum role.", usage: "/command-override [block-role|block-user|unblock|list] ..." },
  "command-rename": { desc: "Change how a command's name is displayed in /help and /commands (does not change what you type in Discord).", usage: "/command-rename [set|reset] ..." },
  "export-logs": { desc: "Export order/vouch/strike/ban logs as CSV.", usage: "/export-logs [type] [range]" },
  "duty-assign": { desc: "Create, delete, and assign/unassign staff duties.", usage: "/duty-assign [list|create|assign|unassign|delete]" },
  "shutdown-bot": { desc: "Gracefully shut down the bot process.", usage: "/shutdown-bot" },
  "maintenance-mode": { desc: "Enable/disable maintenance mode with a reason.", usage: "/maintenance-mode [reason] [duration]" },
  "reset-db": { desc: "Reset the database (backup first!).", usage: "/reset-db" },
  "stock-update": { desc: "Set or adjust the current Robux stock amount.", usage: "/stock-update [set|add] [amount]" },
  "emergency-lock": { desc: "Lock down the entire server immediately.", usage: "/emergency-lock" },
};

async function helpCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "help", userDoc)) return;

  const { getHighestRole } = require("../utils");
  const userRole = getHighestRole(interaction.member);
  const hierarchy = ["user", ...CONFIG.roleHierarchy];
  const userRoleIndex = hierarchy.indexOf(userRole);

  const availableCommands = Object.entries(CONFIG.commandPermissions).filter(([, requiredRole]) => {
    const requiredIndex = hierarchy.indexOf(requiredRole);
    return requiredIndex <= userRoleIndex;
  });

  const { CommandAlias } = require("../../database/schemas");
  const aliases = await CommandAlias.find({});
  const aliasMap = new Map(aliases.map((a) => [a.commandName, a.displayName]));

  const fields = availableCommands.slice(0, 25).map(([cmdName]) => {
    const details = COMMAND_DESCRIPTIONS[cmdName];
    const label = aliasMap.get(cmdName) || `/${cmdName}`;
    return {
      name: label,
      value: details ? `${details.desc}\n\`${details.usage}\`` : "No description available.",
    };
  });

  await interaction.reply({
    embeds: [
      createEmbed({
        title: `Commands available to you (${userRole})`,
        fields,
        color: CONFIG.theme.primary,
        footer: "Use /commands [role] to preview what other tiers can access.",
      }),
    ],
    ephemeral: true,
  });
}

async function commandsCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "commands", userDoc)) return;

  const targetRole = interaction.options.getString("role") || "user";
  const validRoles = ["user", ...CONFIG.roleHierarchy];
  if (!validRoles.includes(targetRole)) {
    await interaction.reply({
      embeds: [error(`Role must be one of: ${validRoles.join(", ")}`)],
      ephemeral: true,
    });
    return;
  }

  const commandsForRole = Object.entries(CONFIG.commandPermissions).filter(([, req]) => req === targetRole);

  if (commandsForRole.length === 0) {
    await interaction.reply({
      embeds: [info(`No commands are specifically gated at the \`${targetRole}\` tier.`)],
      ephemeral: true,
    });
    return;
  }

  const { CommandAlias } = require("../../database/schemas");
  const aliases = await CommandAlias.find({});
  const aliasMap = new Map(aliases.map((a) => [a.commandName, a.displayName]));

  const fields = commandsForRole.map(([cmdName]) => {
    const details = COMMAND_DESCRIPTIONS[cmdName];
    const label = aliasMap.get(cmdName) || `/${cmdName}`;
    return { name: label, value: details ? details.desc : "No description available." };
  });

  const roleDesc = CONFIG.roleDescriptions[targetRole];
  await interaction.reply({
    embeds: [
      createEmbed({
        title: `Commands for: ${targetRole}`,
        description: roleDesc || "Base commands available to all users.",
        fields,
        color: CONFIG.theme.accent,
      }),
    ],
    ephemeral: true,
  });
}

/* ============================================================================
 * /settings — auto-delete toggle (personal or, for God, universal)
 * ========================================================================= */

async function settingsCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "settings", userDoc)) return;

  const scope = interaction.options.getString("scope", true); // "personal" or "universal"
  const value = interaction.options.getBoolean("auto_delete", true);

  if (scope === "universal") {
    const { hasPermission } = require("../utils");
    if (!(await hasPermission(interaction.member, "config"))) {
      await interaction.reply({
        embeds: [error("Only God-tier staff can change the universal auto-delete default.")],
        ephemeral: true,
      });
      return;
    }
    const { PriceConfig } = require("../../database/schemas");
    const priceDoc = await PriceConfig.findOne({ id: "main" });
    if (priceDoc) {
      priceDoc.updatedBy = interaction.user.id;
      priceDoc.updatedAt = new Date();
      await priceDoc.save();
    }
    await interaction.reply({ embeds: [success(`Universal auto-delete default set to ${value}.`)], ephemeral: true });
    return;
  }

  userDoc.autoDeletePersonal = value;
  await userDoc.save();
  await interaction.reply({ embeds: [success(`Your personal auto-delete preference set to ${value}.`)], ephemeral: true });
}

/* ============================================================================
 * /stats — public, combined business stats (stock, lifetime sold, vouches)
 * ========================================================================= */

async function statsCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "stats", userDoc)) return;

  const { GlobalStat } = require("../../database/schemas");
  const stat = await GlobalStat.findOne({ id: "main" });

  await interaction.reply({
    embeds: [
      createEmbed({
        title: `${CONFIG.branding.officialName} Stats`,
        fields: [
          { name: "In stock", value: `${(stat?.robuxInStock ?? 0).toLocaleString()} Robux`, inline: true },
          { name: "Lifetime sold", value: `${(stat?.baseRobuxSold ?? 0).toLocaleString()} Robux`, inline: true },
          { name: "Approved vouches", value: `${stat?.totalVouches ?? 0}`, inline: true },
        ],
        color: CONFIG.theme.primary,
      }),
    ],
  });
}

/* ============================================================================
 * /stock — public, read-only current Robux inventory.
 * ========================================================================= */

async function stockCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "stock", userDoc)) return;

  const { GlobalStat } = require("../../database/schemas");
  const { t } = require("../i18n");
  const stat = await GlobalStat.findOne({ id: "main" });
  const inStock = stat?.robuxInStock ?? 0;
  const lang = userDoc.language || "en";

  await interaction.reply({
    embeds: [
      createEmbed({
        title: "Current Robux Stock",
        description: inStock > 0 ? t(lang, "stockAvailable", inStock.toLocaleString()) : t(lang, "stockOut"),
        color: inStock > 0 ? CONFIG.theme.primary : CONFIG.theme.warning,
      }),
    ],
  });
}

/* ============================================================================
 * /status
 * ========================================================================= */

async function statusCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "status", userDoc)) return;

  const mongoose = require("mongoose");
  const dbState = mongoose.connection.readyState; // 1 = connected
  const dbStatus = dbState === 1 ? "✅ Connected" : "⚠️ Disconnected";

  const uptimeSeconds = Math.floor(interaction.client.uptime / 1000);
  const hours = Math.floor(uptimeSeconds / 3600);
  const minutes = Math.floor((uptimeSeconds % 3600) / 60);

  const orderCount = await Order.countDocuments({});
  const userCount = await User.countDocuments({});

  await interaction.reply({
    embeds: [
      createEmbed({
        title: "RENTAGONE Bot Status",
        fields: [
          { name: "Uptime", value: `${hours}h ${minutes}m`, inline: true },
          { name: "Database", value: dbStatus, inline: true },
          { name: "Ping", value: `${interaction.client.ws.ping}ms`, inline: true },
          { name: "Total orders", value: orderCount.toString(), inline: true },
          { name: "Total users", value: userCount.toString(), inline: true },
        ],
        color: dbState === 1 ? CONFIG.theme.primary : CONFIG.theme.danger,
      }),
    ],
  });
}

/* ============================================================================
 * /msg — message count lookup, self or another user
 * ========================================================================= */

/* ============================================================================
 * /vouch-count — public, read-only approved-vouch count for a user
 * ========================================================================= */

async function vouchCountCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "vouch-count", actorDoc)) return;

  const targetUser = interaction.options.getUser("user") || interaction.user;
  const { Vouch } = require("../../database/schemas");
  const count = await Vouch.countDocuments({ userId: targetUser.id, approved: true });

  await interaction.reply({
    embeds: [
      createEmbed({
        title: "Vouch Count",
        description: `**${targetUser.username}** has **${count}** approved vouch${count === 1 ? "" : "es"}.`,
        color: CONFIG.theme.accent,
      }),
    ],
  });
}

async function msgCommand(interaction) {
  const actorDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "msg", actorDoc)) return;

  const targetUser = interaction.options.getUser("user") || interaction.user;
  const targetDoc = targetUser.id === interaction.user.id ? actorDoc : await getOrCreateUser(targetUser);

  await interaction.reply({
    embeds: [
      createEmbed({
        title: `Message count`,
        description: `**${targetUser.username}** has sent **${targetDoc.messageCount}** tracked messages.`,
        color: CONFIG.theme.accent,
      }),
    ],
  });
}

/* ============================================================================
 * /verify-group — standalone group-membership check, separate from /verify.
 * /verify links a Roblox account AND checks group status in one step;
 * /verify-group is a lighter-weight re-check for someone who's already
 * linked and just wants to see their current countdown without re-entering
 * their username.
 * ========================================================================= */

async function verifyGroupCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "verify-group", userDoc)) return;

  if (!userDoc.robloxId) {
    await interaction.reply({
      embeds: [error("You haven't linked a Roblox account yet. Use `/verify` first.")],
      ephemeral: true,
    });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const priceConfig = await getPriceConfig();

  let groupCheck;
  try {
    groupCheck = await checkGroupVerification(
      userDoc.robloxId,
      CONFIG.discord.groupId,
      userDoc.createdAt,
      priceConfig.verificationGroupDays
    );
  } catch (e) {
    await interaction.editReply({ embeds: [error("Couldn't reach Roblox to check your group status right now.")] });
    return;
  }

  if (!groupCheck.inGroup) {
    await interaction.editReply({
      embeds: [error("You're not currently in our group.", { fields: [{ name: "Join here", value: CONFIG.branding.groupJoinUrl }] })],
    });
    return;
  }

  if (groupCheck.eligible) {
    await interaction.editReply({ embeds: [success("You're fully verified and eligible to order.")] });
  } else {
    await interaction.editReply({
      embeds: [info(`Still waiting on your group membership period.`, { fields: [{ name: "Days remaining", value: `${groupCheck.daysRemaining}` }] })],
    });
  }
}

/* ============================================================================
 * /accuse — report a user to staff, posts to #mod-log with 1-click buttons
 * ========================================================================= */

async function accuseCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "accuse", userDoc)) return;

  const targetUser = interaction.options.getUser("user", true);
  const reason = interaction.options.getString("reason", true);

  if (targetUser.id === interaction.user.id) {
    await interaction.reply({ embeds: [error("You can't report yourself.")], ephemeral: true });
    return;
  }

  const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
  const embed = createEmbed({
    title: "User Report",
    fields: [
      { name: "Reporter", value: `<@${interaction.user.id}>`, inline: true },
      { name: "Reported user", value: `<@${targetUser.id}>`, inline: true },
      { name: "Reason", value: reason },
    ],
    color: CONFIG.theme.warning,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`accusebtn_warn_${targetUser.id}`).setLabel("Warn").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`accusebtn_mute_${targetUser.id}`).setLabel("Mute").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`accusebtn_dismiss_${targetUser.id}`).setLabel("Dismiss").setStyle(ButtonStyle.Success)
  );

  const channel = await interaction.client.channels.fetch(CONFIG.discord.channels.modLog);
  await channel.send({ embeds: [embed], components: [row] });

  await interaction.reply({ embeds: [success("Your report has been submitted to staff.")], ephemeral: true });
}

/* ============================================================================
 * /confess — anonymous confession with high-entropy ID, posted for staff
 * approval before appearing publicly (Confession schema already tracks
 * approved: false by default — see database/schemas.ts).
 * ========================================================================= */

async function confessCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "confess", userDoc)) return;

  const content = interaction.options.getString("content", true);
  if (content.length > 1000) {
    await interaction.reply({ embeds: [error("Confession must be 1000 characters or fewer.")], ephemeral: true });
    return;
  }

  const { Confession } = require("../../database/schemas");
  const { generateSecureId } = require("../utils");
  const confessionId = generateSecureId("CONF");

  await Confession.create({ confessionId, userId: interaction.user.id, content, approved: false });

  await interaction.reply({
    embeds: [success(`Confession submitted anonymously.`, { fields: [{ name: "ID", value: confessionId }] })],
    ephemeral: true,
  });
}

/* ============================================================================
 * /remind — set a personal reminder
 * ========================================================================= */

async function remindCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "remind", userDoc)) return;

  const minutesFromNow = interaction.options.getInteger("minutes", true);
  const message = interaction.options.getString("message", true);

  if (minutesFromNow <= 0 || minutesFromNow > 43200) {
    // Capped at 30 days (43200 minutes) — an unbounded reminder window
    // means the Reminder collection accumulates far-future entries that
    // the cron has to keep scanning past indefinitely.
    await interaction.reply({ embeds: [error("Minutes must be between 1 and 43200 (30 days).")], ephemeral: true });
    return;
  }

  const { Reminder } = require("../../database/schemas");
  const remindAt = new Date(Date.now() + minutesFromNow * 60 * 1000);

  await Reminder.create({
    userId: interaction.user.id,
    channelId: interaction.channel.id,
    message,
    remindAt,
    fired: false,
  });

  await interaction.reply({
    embeds: [success(`Reminder set for <t:${Math.floor(remindAt.getTime() / 1000)}:R>.`)],
    ephemeral: true,
  });
}

/* ============================================================================
 * /afk — mark yourself AFK with an optional reason; cleared automatically
 * on your next message (wired in bot/index.js's messageCreate listener)
 * ========================================================================= */

/* ============================================================================
 * /language — sets the customer's preferred language for purchase-flow
 * text ONLY (order panel, verification, vouch, dispute, tickets, calc,
 * stock). Staff/admin commands are never translated, regardless of this
 * setting — see bot/i18n.js's scope note.
 * ========================================================================= */

async function languageCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "language", userDoc)) return;

  const choice = interaction.options.getString("language", true); // "en" or "bn"
  userDoc.language = choice;
  await userDoc.save();

  const { t } = require("../i18n");
  await interaction.reply({ embeds: [success(t(choice, "languageChanged"))], ephemeral: true });
}

async function afkCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "afk", userDoc)) return;

  const reason = interaction.options.getString("reason") || "AFK";

  userDoc.afk = { isAfk: true, reason, since: new Date() };
  await userDoc.save();

  await interaction.reply({ embeds: [success(`You're now marked AFK: ${reason}`)] });
}

module.exports = {
  getOrCreateUser,
  syncVerificationRole,
  verifyCommand,
  profileCommand,
  pendingCommand,
  calcCommand,
  robloxCommand,
  ravatarCommand,
  leaderboardCommand,
  referralLinkCommand,
  inventoryCommand,
  referralInfoCommand,
  appealCommand,
  helpCommand,
  commandsCommand,
  settingsCommand,
  statusCommand,
  msgCommand,
  vouchCountCommand,
  verifyGroupCommand,
  accuseCommand,
  confessCommand,
  remindCommand,
  afkCommand,
  languageCommand,
  statsCommand,
  stockCommand,
  COMMAND_DESCRIPTIONS,
};
