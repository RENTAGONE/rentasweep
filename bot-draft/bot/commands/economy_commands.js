/**
 * bot/commands/economy_commands.js
 * ============================================================================
 * Coin-based mini-games and the promo redemption flow. All user-tier
 * commands. Coin wagers here are deliberately small-stakes — this is meant
 * to be light engagement, not a real-money gambling surface, and none of
 * these commands touch Robux balances directly (only the `coins` field).
 * ========================================================================= */

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { CONFIG, createEmbed, success, error, info } = require("../config");
const { User, Promo } = require("../../database/schemas");
const { guardAndReply } = require("../handlers/roleCheck");
const { getOrCreateUser } = require("./user_commands");

/* ============================================================================
 * /daily
 * ========================================================================= */

const DAILY_BASE_REWARD = 50;
const DAILY_STREAK_BONUS = 10; // per consecutive day, capped below

async function dailyCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "daily", userDoc)) return;

  const now = new Date();
  const last = userDoc.lastDaily;

  if (last) {
    const hoursSince = (now.getTime() - new Date(last).getTime()) / (1000 * 60 * 60);
    if (hoursSince < 20) {
      // 20h rather than a strict 24h gives a little slack for people who
      // claim slightly earlier each day without letting them claim twice
      // in one calendar day.
      const hoursRemaining = Math.ceil(20 - hoursSince);
      await interaction.reply({
        embeds: [error(`You've already claimed today. Try again in about ${hoursRemaining}h.`)],
        ephemeral: true,
      });
      return;
    }
    if (hoursSince > 48) {
      // Missed a full day — streak resets.
      userDoc.dailyStreak = 0;
    }
  }

  userDoc.dailyStreak += 1;
  const streakBonus = Math.min(userDoc.dailyStreak * DAILY_STREAK_BONUS, 200); // capped so streaks can't runaway
  const reward = DAILY_BASE_REWARD + streakBonus;

  userDoc.coins += reward;
  userDoc.lastDaily = now;
  await userDoc.save();

  await interaction.reply({
    embeds: [
      success(`Daily reward claimed!`, {
        fields: [
          { name: "Reward", value: `${reward} coins`, inline: true },
          { name: "Streak", value: `${userDoc.dailyStreak} days`, inline: true },
          { name: "New balance", value: `${userDoc.coins} coins`, inline: true },
        ],
      }),
    ],
  });
}

/* ============================================================================
 * /coinflip
 * ========================================================================= */

async function coinflipCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "coinflip", userDoc)) return;

  const wager = interaction.options.getInteger("amount", true);
  if (wager <= 0) {
    await interaction.reply({ embeds: [error("Wager must be a positive amount.")], ephemeral: true });
    return;
  }
  if (wager > userDoc.coins) {
    await interaction.reply({
      embeds: [error(`You only have ${userDoc.coins} coins.`)],
      ephemeral: true,
    });
    return;
  }

  const won = Math.random() < 0.5;
  userDoc.coins += won ? wager : -wager;
  await userDoc.save();

  await interaction.reply({
    embeds: [
      won
        ? success(`Heads! You won ${wager} coins.`, { fields: [{ name: "New balance", value: `${userDoc.coins} coins` }] })
        : error(`Tails! You lost ${wager} coins.`, { fields: [{ name: "New balance", value: `${userDoc.coins} coins` }] }),
    ],
  });
}

/* ============================================================================
 * /blackjack — interactive button-based, dynamic Ace handling
 * ========================================================================= */

const SUITS = ["♠", "♥", "♦", "♣"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function drawCard() {
  const suit = SUITS[Math.floor(Math.random() * SUITS.length)];
  const rank = RANKS[Math.floor(Math.random() * RANKS.length)];
  return { suit, rank };
}

function cardValue(rank) {
  if (rank === "A") return 11; // handled specially in hand value calc
  if (["K", "Q", "J"].includes(rank)) return 10;
  return parseInt(rank, 10);
}

/**
 * Hand value with dynamic Ace handling: each Ace counts as 11 unless that
 * would bust the hand, in which case it drops to 1 — repeated per Ace
 * until the total is 21 or under, or all Aces have been reduced.
 */
function handValue(hand) {
  let total = hand.reduce((sum, card) => sum + cardValue(card.rank), 0);
  let aces = hand.filter((c) => c.rank === "A").length;
  while (total > 21 && aces > 0) {
    total -= 10; // convert one Ace from 11 to 1
    aces -= 1;
  }
  return total;
}

function formatHand(hand) {
  return hand.map((c) => `${c.rank}${c.suit}`).join(" ");
}

// In-memory session store — blackjack hands don't need to survive a bot
// restart, and persisting active game state to Mongo for a card game adds
// complexity with no real benefit here.
const activeGames = new Map(); // key: userId, value: { wager, playerHand, dealerHand }

async function blackjackCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "blackjack", userDoc)) return;

  if (activeGames.has(interaction.user.id)) {
    await interaction.reply({ embeds: [error("You already have a blackjack game in progress.")], ephemeral: true });
    return;
  }

  const wager = interaction.options.getInteger("amount", true);
  if (wager <= 0) {
    await interaction.reply({ embeds: [error("Wager must be a positive amount.")], ephemeral: true });
    return;
  }
  if (wager > userDoc.coins) {
    await interaction.reply({ embeds: [error(`You only have ${userDoc.coins} coins.`)], ephemeral: true });
    return;
  }

  const playerHand = [drawCard(), drawCard()];
  const dealerHand = [drawCard(), drawCard()];

  activeGames.set(interaction.user.id, { wager, playerHand, dealerHand });

  const playerTotal = handValue(playerHand);

  if (playerTotal === 21) {
    // Natural blackjack — instant win at 1.5x payout.
    const payout = Math.floor(wager * 1.5);
    userDoc.coins += payout;
    await userDoc.save();
    activeGames.delete(interaction.user.id);
    await interaction.reply({
      embeds: [
        success(`Blackjack! You won ${payout} coins.`, {
          fields: [
            { name: "Your hand", value: `${formatHand(playerHand)} (21)` },
            { name: "New balance", value: `${userDoc.coins} coins` },
          ],
        }),
      ],
    });
    return;
  }

  const embed = createEmbed({
    title: "Blackjack",
    fields: [
      { name: "Your hand", value: `${formatHand(playerHand)} (${playerTotal})`, inline: true },
      { name: "Dealer shows", value: `${dealerHand[0].rank}${dealerHand[0].suit} ?`, inline: true },
      { name: "Wager", value: `${wager} coins`, inline: true },
    ],
    color: CONFIG.theme.accent,
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("blackjackbtn_hit").setLabel("Hit").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("blackjackbtn_stand").setLabel("Stand").setStyle(ButtonStyle.Secondary)
  );

  await interaction.reply({ embeds: [embed], components: [row] });
}

async function handleBlackjackButton(interaction) {
  const game = activeGames.get(interaction.user.id);
  if (!game) {
    await interaction.reply({ embeds: [error("No active game found — it may have timed out.")], ephemeral: true });
    return;
  }

  const action = interaction.customId.split("_")[1]; // "hit" or "stand"
  const userDoc = await getOrCreateUser(interaction.user);

  if (action === "hit") {
    game.playerHand.push(drawCard());
    const playerTotal = handValue(game.playerHand);

    if (playerTotal > 21) {
      userDoc.coins -= game.wager;
      await userDoc.save();
      activeGames.delete(interaction.user.id);
      await interaction.update({
        embeds: [
          error(`Bust! You lost ${game.wager} coins.`, {
            fields: [
              { name: "Your hand", value: `${formatHand(game.playerHand)} (${playerTotal})` },
              { name: "New balance", value: `${userDoc.coins} coins` },
            ],
          }),
        ],
        components: [],
      });
      return;
    }

    const embed = createEmbed({
      title: "Blackjack",
      fields: [
        { name: "Your hand", value: `${formatHand(game.playerHand)} (${playerTotal})`, inline: true },
        { name: "Dealer shows", value: `${game.dealerHand[0].rank}${game.dealerHand[0].suit} ?`, inline: true },
        { name: "Wager", value: `${game.wager} coins`, inline: true },
      ],
      color: CONFIG.theme.accent,
    });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("blackjackbtn_hit").setLabel("Hit").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("blackjackbtn_stand").setLabel("Stand").setStyle(ButtonStyle.Secondary)
    );

    await interaction.update({ embeds: [embed], components: [row] });
    return;
  }

  if (action === "stand") {
    // Dealer draws to 17 or higher, standard house rules.
    while (handValue(game.dealerHand) < 17) {
      game.dealerHand.push(drawCard());
    }

    const playerTotal = handValue(game.playerHand);
    const dealerTotal = handValue(game.dealerHand);

    let resultEmbed;
    if (dealerTotal > 21 || playerTotal > dealerTotal) {
      userDoc.coins += game.wager;
      resultEmbed = success(`You won ${game.wager} coins!`);
    } else if (playerTotal === dealerTotal) {
      resultEmbed = info("Push — your wager is returned.");
    } else {
      userDoc.coins -= game.wager;
      resultEmbed = error(`You lost ${game.wager} coins.`);
    }
    await userDoc.save();
    activeGames.delete(interaction.user.id);

    resultEmbed.addFields(
      { name: "Your hand", value: `${formatHand(game.playerHand)} (${playerTotal})`, inline: true },
      { name: "Dealer hand", value: `${formatHand(game.dealerHand)} (${dealerTotal})`, inline: true },
      { name: "New balance", value: `${userDoc.coins} coins`, inline: true }
    );

    await interaction.update({ embeds: [resultEmbed], components: [] });
  }
}

/* ============================================================================
 * /redeem
 * ========================================================================= */

async function redeemCommand(interaction) {
  const userDoc = await getOrCreateUser(interaction.user);
  if (await guardAndReply(interaction, "redeem", userDoc)) return;

  const code = interaction.options.getString("code", true).trim().toUpperCase();

  const promo = await Promo.findOne({ code });
  if (!promo) {
    await interaction.reply({ embeds: [error("That code doesn't exist.")], ephemeral: true });
    return;
  }
  if (!promo.active) {
    await interaction.reply({ embeds: [error("That code is no longer active.")], ephemeral: true });
    return;
  }
  if (promo.expiresAt && new Date() > new Date(promo.expiresAt)) {
    promo.active = false;
    await promo.save();
    await interaction.reply({ embeds: [error("That code has expired.")], ephemeral: true });
    return;
  }
  // maxUses === null means unlimited — only enforce the cap when one is set.
  // (Comparing against null directly, rather than promo.uses >= promo.maxUses
  // unconditionally, matters here: JS coerces null to 0 in a >= comparison,
  // which would incorrectly block EVERY redemption on an unlimited code.)
  if (promo.maxUses !== null && promo.uses >= promo.maxUses) {
    await interaction.reply({ embeds: [error("That code has reached its maximum uses.")], ephemeral: true });
    return;
  }

  promo.uses += 1;
  if (promo.maxUses !== null && promo.uses >= promo.maxUses) promo.active = false;
  await promo.save();

  let rewardText;
  if (promo.type === "coins") {
    userDoc.coins += promo.value;
    rewardText = `${promo.value} coins`;
  } else if (promo.type === "robux") {
    // Robux promo rewards are tracked via referralRobuxEarned's sibling
    // concept — credited as a RewardToken rather than directly touching
    // totalRobuxPurchased, since that field specifically means "purchased,"
    // not "received free." See RewardToken in database/schemas.ts.
    const { RewardToken } = require("../../database/schemas");
    const { generateSecureId } = require("../utils");
    await RewardToken.create({
      tokenId: generateSecureId("TOK"),
      userId: interaction.user.id,
      type: "robux",
      amount: promo.value,
      redeemed: false,
    });
    rewardText = `${promo.value} Robux (issued as a claimable token — contact staff to claim)`;
  } else if (promo.type === "discount") {
    rewardText = `${promo.value}% discount on your next order (mention this code to staff when ordering)`;
  } else if (promo.type === "giveaway-entry") {
    const { Giveaway } = require("../../database/schemas");
    const giveaway = await Giveaway.findOne({ giveawayId: promo.targetGiveawayId, status: "active" });
    if (!giveaway) {
      // Refund the use — the code itself was valid, but its target
      // giveaway has ended or doesn't exist, so redeeming should not
      // silently consume a use for nothing.
      promo.uses -= 1;
      if (promo.uses < (promo.maxUses ?? Infinity)) promo.active = true;
      await promo.save();
      await interaction.reply({
        embeds: [error("This code's giveaway is no longer active. Your redemption was not consumed.")],
        ephemeral: true,
      });
      return;
    }
    const existingEntry = giveaway.entries.find((e) => e.userId === interaction.user.id);
    if (existingEntry) {
      existingEntry.entries += promo.value;
    } else {
      giveaway.entries.push({ userId: interaction.user.id, entries: promo.value, enteredAt: new Date() });
    }
    await giveaway.save();
    rewardText = `+${promo.value} bonus entries in giveaway \`${giveaway.giveawayId}\` (${giveaway.prize})`;
  }

  await userDoc.save();

  await interaction.reply({
    embeds: [success(`Code redeemed!`, { fields: [{ name: "Reward", value: rewardText }] })],
    ephemeral: true,
  });
}

module.exports = {
  dailyCommand,
  coinflipCommand,
  blackjackCommand,
  handleBlackjackButton,
  redeemCommand,
};
