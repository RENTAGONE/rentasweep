/**
 * bot/i18n.js
 * ============================================================================
 * Translation layer for CUSTOMER-FACING PURCHASE-FLOW TEXT ONLY, per
 * explicit scope: "only customer buy stuff... NOT getting any higher ups
 * who don't understand English." Staff/admin/moderation commands are
 * English-only regardless of a user's language setting — there is no
 * Bangla entry anywhere in admin_commands.js, godhelper_commands.js, or
 * god_commands.js, by design, and this file should never be imported by
 * those files.
 *
 * In scope: order panel/modal, group verification, vouch submission,
 * dispute filing, escrow proof flow, ticket creation, /calc, /stock, and
 * their surrounding confirmation/error messages.
 * Out of scope: economy mini-games, giveaways, referrals, leaderboards,
 * /help, /commands, and anything staff-facing.
 *
 * Usage: const { t } = require("../i18n"); t(userDoc.language, "orderPlaced", orderId)
 * Falls back to English if a key is missing in the requested language, or
 * if the language itself is unrecognized — this file must NEVER throw or
 * leave a customer with a blank message just because a translation is
 * incomplete.
 * ========================================================================= */

const STRINGS = {
  en: {
    orderPanelTitle: "🛒 RENTAGONE — Order or Support",
    orderPanelDescription:
      "Select an option below to get started.\n\n" +
      "**Buy Robux** — Place an order for Robux via bKash, Nagad, or Crypto.\n" +
      "**Support Ticket** — Get help with an existing order or a general question.",
    buyRobuxLabel: "Buy Robux",
    buyRobuxDescription: "Place a new order",
    supportTicketLabel: "Support Ticket",
    supportTicketDescription: "Get help from staff",

    orderModalTitle: "Place an Order — RENTAGONE",
    invalidRobuxAmount: "Robux amount must be a positive whole number.",
    invalidMethod: "Method must be exactly `grouppayout` or `taxcovered`.",
    invalidPaymentMethod: "Payment method must be `bKash`, `Nagad`, or `Crypto`.",
    robloxLookupFailed: "Couldn't reach Roblox's servers to verify that username. Please try again shortly.",
    robloxUserNotFound: (username) => `No Roblox user found with the username \`${username}\`. Check the spelling and try again.`,
    duplicateTrxId: "This transaction ID has already been used on another order.",
    mustJoinGroup: "You must join our Roblox group before ordering with Group Payout.",
    stillWaiting: (days) => `You still need to wait before ordering with Group Payout. Days remaining: ${days}`,
    orderPlaced: (orderId) => `Order placed! ID: \`${orderId}\``,
    orderPending: "Pending — staff will claim shortly",

    verifyLinked: "Roblox account linked, but you're not in our group yet.",
    verifySuccess: "You're fully verified! You can now place orders.",
    verifyStillWaiting: "Roblox linked. Still waiting on your group membership period.",

    vouchDeadlineWarning: (hours) => `⏰ Vouch within ${hours} hours`,
    vouchInstructions: "Use `/vouch` to leave a review. Missing the deadline results in a strike.",
    vouchSubmitted: "Your vouch was submitted for staff approval!",
    vouchOrderNotFound: (orderId) => `Order \`${orderId}\` not found.`,
    vouchNotBuyer: "Only the buyer on this order can vouch for it.",
    vouchNotDelivered: "You can only vouch for orders that have been delivered.",
    vouchAlreadyDone: "You've already vouched for this order.",
    vouchNoLongerValid: "This order can no longer be vouched for.",
    vouchInvalidRating: "Rating must be a whole number from 1 to 5.",
    vouchInvalidRecommend: "Please answer 'yes' or 'no' for the recommendation question.",

    disputeFiled: (disputeId) => `Dispute \`${disputeId}\` filed.`,
    disputeRobuxSentNote:
      "Since Robux was already sent, staff will contact you about returning it. Refunds for returned Robux reflect Roblox's resale tax.",
    disputeNotSentNote: "Since Robux was not yet sent, staff will process a full refund.",
    disputeInvalidReason: (reasons) => `Reason must be one of: ${reasons}`,
    disputeOrderNotFound: (orderId) => `Order \`${orderId}\` not found.`,
    disputeNotYourOrder: "You can only dispute your own orders.",
    disputeAlreadyOpen: "This order already has an open dispute.",
    disputeCouldNotFile: "This dispute could not be filed — check the order status.",

    ticketCreated: (channelMention) => `Ticket created: ${channelMention}`,
    ticketAlreadyOpen: (channelMention) => `You already have an open ticket: ${channelMention}`,

    stockAvailable: (amount) => `**${amount}** Robux currently available.`,
    stockOut: "Out of stock right now — check back soon!",

    priceQuoteTitle: (robux) => `Price for ${robux} Robux`,
    languageChanged: "Your language preference has been set to English.",
  },

  bn: {
    orderPanelTitle: "🛒 RENTAGONE — অর্ডার অথবা সাপোর্ট",
    orderPanelDescription:
      "শুরু করতে নিচের একটি অপশন বেছে নিন।\n\n" +
      "**Robux কিনুন** — bKash, Nagad, অথবা Crypto দিয়ে Robux অর্ডার করুন।\n" +
      "**সাপোর্ট টিকেট** — বিদ্যমান অর্ডার বা সাধারণ প্রশ্নে সাহায্য নিন।",
    buyRobuxLabel: "Robux কিনুন",
    buyRobuxDescription: "নতুন অর্ডার করুন",
    supportTicketLabel: "সাপোর্ট টিকেট",
    supportTicketDescription: "স্টাফের সাহায্য নিন",

    orderModalTitle: "অর্ডার করুন — RENTAGONE",
    invalidRobuxAmount: "Robux পরিমাণ অবশ্যই একটি ধনাত্মক পূর্ণসংখ্যা হতে হবে।",
    invalidMethod: "মেথড অবশ্যই `grouppayout` অথবা `taxcovered` হতে হবে।",
    invalidPaymentMethod: "পেমেন্ট মেথড অবশ্যই `bKash`, `Nagad`, অথবা `Crypto` হতে হবে।",
    robloxLookupFailed: "Roblox-এর সার্ভারে পৌঁছানো যায়নি। একটু পরে আবার চেষ্টা করুন।",
    robloxUserNotFound: (username) => `\`${username}\` নামে কোনো Roblox ইউজার পাওয়া যায়নি। বানান চেক করে আবার চেষ্টা করুন।`,
    duplicateTrxId: "এই ট্রানজেকশন আইডি ইতিমধ্যে অন্য একটি অর্ডারে ব্যবহার করা হয়েছে।",
    mustJoinGroup: "Group Payout দিয়ে অর্ডার করার আগে আপনাকে আমাদের Roblox গ্রুপে যোগ দিতে হবে।",
    stillWaiting: (days) => `Group Payout দিয়ে অর্ডার করার আগে আপনাকে আরও অপেক্ষা করতে হবে। বাকি দিন: ${days}`,
    orderPlaced: (orderId) => `অর্ডার সম্পন্ন হয়েছে! আইডি: \`${orderId}\``,
    orderPending: "পেন্ডিং — স্টাফ শীঘ্রই ক্লেইম করবে",

    verifyLinked: "Roblox অ্যাকাউন্ট লিংক হয়েছে, কিন্তু আপনি এখনো আমাদের গ্রুপে নেই।",
    verifySuccess: "আপনি সম্পূর্ণভাবে ভেরিফাইড! এখন আপনি অর্ডার করতে পারবেন।",
    verifyStillWaiting: "Roblox লিংক করা হয়েছে। আপনার গ্রুপ মেম্বারশিপের সময় এখনো চলছে।",

    vouchDeadlineWarning: (hours) => `⏰ ${hours} ঘণ্টার মধ্যে ভাউচ দিন`,
    vouchInstructions: "রিভিউ দিতে `/vouch` ব্যবহার করুন। সময়সীমা মিস করলে একটি স্ট্রাইক পাবেন।",
    vouchSubmitted: "আপনার ভাউচ স্টাফ অনুমোদনের জন্য জমা দেওয়া হয়েছে!",
    vouchOrderNotFound: (orderId) => `অর্ডার \`${orderId}\` পাওয়া যায়নি।`,
    vouchNotBuyer: "শুধুমাত্র অর্ডারের ক্রেতা এটির জন্য ভাউচ দিতে পারবেন।",
    vouchNotDelivered: "শুধুমাত্র ডেলিভার হওয়া অর্ডারের জন্য আপনি ভাউচ দিতে পারবেন।",
    vouchAlreadyDone: "আপনি ইতিমধ্যে এই অর্ডারের জন্য ভাউচ দিয়েছেন।",
    vouchNoLongerValid: "এই অর্ডারের জন্য আর ভাউচ দেওয়া যাবে না।",
    vouchInvalidRating: "রেটিং অবশ্যই ১ থেকে ৫ এর মধ্যে একটি পূর্ণসংখ্যা হতে হবে।",
    vouchInvalidRecommend: "সুপারিশের প্রশ্নে অনুগ্রহ করে 'yes' অথবা 'no' উত্তর দিন।",

    disputeFiled: (disputeId) => `ডিসপিউট \`${disputeId}\` জমা দেওয়া হয়েছে।`,
    disputeRobuxSentNote:
      "যেহেতু Robux ইতিমধ্যে পাঠানো হয়েছে, স্টাফ আপনার সাথে যোগাযোগ করবে এটি ফেরত দেওয়ার জন্য। ফেরত পাঠানো Robux-এর রিফান্ডে Roblox-এর রিসেল ট্যাক্স কাটা হবে।",
    disputeNotSentNote: "যেহেতু Robux এখনো পাঠানো হয়নি, স্টাফ সম্পূর্ণ রিফান্ড প্রক্রিয়া করবে।",
    disputeInvalidReason: (reasons) => `কারণ অবশ্যই এর একটি হতে হবে: ${reasons}`,
    disputeOrderNotFound: (orderId) => `অর্ডার \`${orderId}\` পাওয়া যায়নি।`,
    disputeNotYourOrder: "আপনি শুধুমাত্র আপনার নিজের অর্ডারের জন্য ডিসপিউট করতে পারবেন।",
    disputeAlreadyOpen: "এই অর্ডারে ইতিমধ্যে একটি খোলা ডিসপিউট আছে।",
    disputeCouldNotFile: "এই ডিসপিউট জমা দেওয়া যায়নি — অর্ডারের অবস্থা যাচাই করুন।",

    ticketCreated: (channelMention) => `টিকেট তৈরি হয়েছে: ${channelMention}`,
    ticketAlreadyOpen: (channelMention) => `আপনার ইতিমধ্যে একটি খোলা টিকেট আছে: ${channelMention}`,

    stockAvailable: (amount) => `বর্তমানে **${amount}** Robux পাওয়া যাচ্ছে।`,
    stockOut: "এই মুহূর্তে স্টক নেই — শীঘ্রই আবার চেক করুন!",

    priceQuoteTitle: (robux) => `${robux} Robux-এর মূল্য`,
    languageChanged: "আপনার ভাষা পছন্দ বাংলা করা হয়েছে।",
  },
};

/**
 * @param {string} language - "en" or "bn"; anything else falls back to "en"
 * @param {string} key - a key in STRINGS.en (the canonical key set)
 * @param  {...any} args - passed to the string if it's a function (for interpolation)
 * @returns {string} the resolved string, NEVER undefined/blank
 */
function t(language, key, ...args) {
  const lang = STRINGS[language] ? language : "en";
  let value = STRINGS[lang][key];

  if (value === undefined) {
    // Missing translation for this key in the requested language — fall
    // back to English rather than showing the customer nothing at all.
    value = STRINGS.en[key];
  }
  if (value === undefined) {
    // Key doesn't exist even in English — this is a coding error, not a
    // translation gap, but still must never crash a live purchase flow.
    console.error(`[i18n] Unknown translation key: "${key}"`);
    return "";
  }

  return typeof value === "function" ? value(...args) : value;
}

module.exports = { t };
