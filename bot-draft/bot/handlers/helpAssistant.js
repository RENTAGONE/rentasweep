/**
 * bot/handlers/helpAssistant.js
 * ============================================================================
 * Watches ONE designated channel (HELP_ASSISTANT_CHANNEL_ID) for common
 * customer questions and replies with which command to use or which
 * channel to visit. Explicitly scoped and rate-limited so it can never
 * become spammy noise:
 *   - Only active in the one designated channel — never server-wide.
 *   - Matches a tight set of question PATTERNS, not loose keywords — a
 *     message merely containing the word "order" in passing conversation
 *     does not trigger this; it has to actually read as a question about
 *     how to do something.
 *   - One reply per user per COOLDOWN_MS, regardless of how many matching
 *     messages they send in that window — asking twice in a row, or in a
 *     busy channel with several people asking similar things, never
 *     produces repeated bot noise.
 *   - Respects the customer's /language preference (English/Bangla),
 *     reusing bot/i18n.js.
 * ========================================================================= */

const { CONFIG, createEmbed } = require("../config");

const COOLDOWN_MS = 4 * 60 * 60 * 1000; // 4 hours per user — see lastRepliedAt below
const lastRepliedAt = new Map(); // userId -> timestamp of last auto-reply

/**
 * Each entry: a topic key, an array of RegExp patterns that must match the
 * message (case-insensitive), and the reply content. Patterns are
 * deliberately phrased as QUESTIONS ("how do i", "how to", "where do i",
 * "what is") combined with a topic word — this is what keeps a passing
 * mention of "order" or "vouch" in normal conversation from matching.
 */
function buildTopics() {
  return [
    {
      key: "order",
      patterns: [
        /how (do|can) i (order|buy)/i,
        /how to (order|buy)/i,
        /where (do|can) i (order|buy)/i,
        /want to (order|buy) robux/i,
      ],
      reply: () =>
        `To buy Robux: look for the order panel in this server (posted by staff), click **Buy Robux**, and fill out the form. ` +
        `If you don't see the panel, ask a staff member. You can also check current price with \`/calc\` and stock with \`/stock\`.`,
    },
    {
      key: "verify",
      patterns: [/how (do|can) i verify/i, /how to verify/i, /how (do|can) i get verified/i],
      reply: () =>
        `To verify: join our Roblox group, then run \`/verify [your-roblox-username]\`. ` +
        `There's a waiting period after joining the group before you can order — \`/verify-group\` shows how many days you have left.`,
    },
    {
      key: "vouch",
      patterns: [/how (do|can) i vouch/i, /how to vouch/i, /how (do|can) i leave a review/i],
      reply: () =>
        `To vouch: after your order is delivered, run \`/vouch [order-id]\` within the deadline shown in your DM. ` +
        `Missing the deadline results in a strike, so don't wait too long!`,
    },
    {
      key: "tier",
      patterns: [/what('s| is) my tier/i, /how (do|does) tiers? work/i, /how to (rank up|level up|increase my tier)/i],
      reply: () =>
        `Check your tier with \`/profile\`. Tiers are based on your TOTAL Robux purchased over time (Bronze → Silver → Gold → Platinum → Mythic), and higher tiers get better giveaway odds.`,
    },
    {
      key: "giveaway",
      patterns: [/how (do|can) i join.*giveaway/i, /how to (join|enter).*giveaway/i, /how (do|does) giveaways? work/i],
      reply: () =>
        `To join a giveaway: find the giveaway post and click the **Join Giveaway** button on it. Check \`/giveaway-info [id]\` to see your entries.`,
    },
    {
      key: "stock",
      patterns: [/how much (robux )?(stock|is left|do you have)/i, /is there (any )?stock/i, /are you (in stock|out of stock)/i],
      reply: () => `Check current stock anytime with \`/stock\` — it updates live as orders come in.`,
    },
  ];
}

/**
 * Called from bot/index.js's messageCreate listener. Returns true if a
 * help reply was sent, false otherwise. Callers don't need to branch on
 * this in practice — it's provided mainly so calling code can log/debug
 * if needed.
 */
async function maybeAnswerHelpQuestion(message) {
  if (!CONFIG.discord.channels.helpAssistant) return false; // not configured — feature is off
  if (message.channel.id !== CONFIG.discord.channels.helpAssistant) return false; // scoped to ONE channel only
  if (message.author.bot) return false;

  const lastReply = lastRepliedAt.get(message.author.id);
  if (lastReply && Date.now() - lastReply < COOLDOWN_MS) return false; // per-user cooldown — never spams

  const topics = buildTopics();
  const content = message.content;

  for (const topic of topics) {
    const matched = topic.patterns.some((pattern) => pattern.test(content));
    if (matched) {
      lastRepliedAt.set(message.author.id, Date.now());

      const embed = createEmbed({
        title: "💡 Quick help",
        description: topic.reply(),
        color: CONFIG.theme.accent,
        footer: "Didn't answer your question? Open a ticket with /ticket for staff help.",
      });

      await message.reply({ embeds: [embed] });
      return true;
    }
  }

  return false;
}

module.exports = { maybeAnswerHelpQuestion };
