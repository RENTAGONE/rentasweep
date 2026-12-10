import mongoose, { Schema, model, models, Document } from "mongoose";

/* ============================================================================
 * TIER SYSTEM CONSTANTS
 * Tiers are calculated from totalRobuxPurchased (cumulative, lifetime), NOT
 * order count — this is deliberate. Counting orders lets someone place fifty
 * 100-Robux orders and hit the top tier without ever spending meaningfully.
 * Keying off cumulative Robux volume means tier reflects actual spend.
 * ========================================================================= */

export const TIERS = ["Bronze", "Silver", "Gold", "Platinum", "Mythic"] as const;
export type Tier = (typeof TIERS)[number];

export const TIER_THRESHOLDS: Record<Tier, number> = {
  Bronze: 0,
  Silver: 1001,
  Gold: 5001,
  Platinum: 15001,
  Mythic: 50001,
};

// Giveaway entry weight per tier. Platinum and Mythic are BOTH capped at 5x
// on purpose — this was an explicit decision to stop the weight curve from
// growing unbounded at the top end, since an uncapped weight would let a
// single whale mathematically dominate every giveaway's odds.
export const TIER_GIVEAWAY_WEIGHT: Record<Tier, number> = {
  Bronze: 1,
  Silver: 2,
  Gold: 4,
  Platinum: 5,
  Mythic: 5,
};

export const TIER_NAME_COLOR: Record<Tier, string> = {
  Bronze: "#808080",
  Silver: "#C0C0C0",
  Gold: "#FFD700",
  Platinum: "#E5E4E6",
  Mythic: "#FF00FF",
};

export function calculateTier(totalRobuxPurchased: number): Tier {
  if (totalRobuxPurchased >= TIER_THRESHOLDS.Mythic) return "Mythic";
  if (totalRobuxPurchased >= TIER_THRESHOLDS.Platinum) return "Platinum";
  if (totalRobuxPurchased >= TIER_THRESHOLDS.Gold) return "Gold";
  if (totalRobuxPurchased >= TIER_THRESHOLDS.Silver) return "Silver";
  return "Bronze";
}

/* ============================================================================
 * USER
 * ========================================================================= */

export interface IUser extends Document {
  discordId: string;
  discordUsername: string;
  privacyAcceptedAt: Date | null; // Section 6.5 — set once they accept while signed in; cookie covers anonymous visitors separately
  robloxId: string | null;
  robloxName: string | null;
  avatar: string | null;
  language: "en" | "bn"; // customer-facing purchase-flow language only — see bot/i18n.js. Staff/admin commands are English-only regardless of this setting.

  // Economy
  coins: number;
  totalSpent: number; // BDT, lifetime
  totalRobuxPurchased: number; // cumulative Robux volume, drives tier

  // Tier & appearance
  tier: Tier;
  nameColor: string;

  // Verification / group membership
  verificationStatus: "unverified" | "pending" | "verified" | "rejected";
  groupJoinDate: Date | null;
  linkedAt: Date | null;

  // Vouching & strikes
  vouchStrikes: number;
  lastDeliveredAt: Date | null; // used to compute the 5h vouch deadline
  vouchDeadlineWarned1h: boolean; // prevents duplicate 1h-warning DMs

  // Referral
  referralCode: string | null;
  referredBy: string | null; // discordId of referrer
  referralRobuxEarned: number; // cumulative, never resets

  // Ticketing
  ticketCount: number;

  // Misc bot state
  groupTimerStarted: Date | null;
  stealthMode: boolean;
  messageCount: number; // for chat-to-earn, resets every 3 messages internally
  lastDaily: Date | null;
  dailyStreak: number;
  ownerPings: number;
  ownerPingsCooldown: Date | null;
  lastUnverifiedReminderAt: Date | null;
  lastMythicOrder: Date | null;
  afk: { isAfk: boolean; reason: string | null; since: Date | null };

  // Preferences
  autoDeletePersonal: boolean | null; // null = defer to global config

  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    discordId: { type: String, required: true, unique: true, index: true },
    discordUsername: { type: String, required: true },
    privacyAcceptedAt: { type: Date, default: null },
    language: { type: String, enum: ["en", "bn"], default: "en" },
    robloxId: { type: String, default: null },
    robloxName: { type: String, default: null },
    avatar: { type: String, default: null },

    coins: { type: Number, default: 0, min: 0 },
    totalSpent: { type: Number, default: 0, min: 0 },
    totalRobuxPurchased: { type: Number, default: 0, min: 0 },

    tier: { type: String, enum: TIERS, default: "Bronze" },
    nameColor: { type: String, default: TIER_NAME_COLOR.Bronze },

    verificationStatus: {
      type: String,
      enum: ["unverified", "pending", "verified", "rejected"],
      default: "unverified",
    },
    groupJoinDate: { type: Date, default: null },
    linkedAt: { type: Date, default: null },

    vouchStrikes: { type: Number, default: 0, min: 0 },
    lastDeliveredAt: { type: Date, default: null },
    vouchDeadlineWarned1h: { type: Boolean, default: false },

    referralCode: { type: String, default: null, unique: true, sparse: true },
    referredBy: { type: String, default: null },
    referralRobuxEarned: { type: Number, default: 0, min: 0 },

    ticketCount: { type: Number, default: 0 },

    groupTimerStarted: { type: Date, default: null },
    stealthMode: { type: Boolean, default: false },
    messageCount: { type: Number, default: 0 },
    lastDaily: { type: Date, default: null },
    dailyStreak: { type: Number, default: 0 },
    ownerPings: { type: Number, default: 0 },
    ownerPingsCooldown: { type: Date, default: null },
    lastUnverifiedReminderAt: { type: Date, default: null },
    lastMythicOrder: { type: Date, default: null },
    afk: {
      isAfk: { type: Boolean, default: false },
      reason: { type: String, default: null },
      since: { type: Date, default: null },
    },

    autoDeletePersonal: { type: Boolean, default: null },
  },
  { timestamps: true }
);

UserSchema.index({ totalRobuxPurchased: -1 }); // leaderboard: top buyers
UserSchema.index({ coins: -1 }); // leaderboard: top coin earners
UserSchema.index({ referralRobuxEarned: -1 }); // leaderboard: top referrers
UserSchema.index({ tier: 1 });

/* ============================================================================
 * ORDER
 * ========================================================================= */

export type OrderMethod = "grouppayout" | "taxcovered";
export type PaymentMethod = "bKash" | "Nagad" | "Crypto";
export type OrderStatus =
  | "pending"
  | "pending_proof"
  | "claimed"
  | "verified"
  | "delivered"
  | "cancelled"
  | "disputed"
  | "refunded";

export interface IOrder extends Document {
  orderId: string; // RAG-XXXXXXXX
  userId: string; // discordId
  robloxId: string;
  robloxUsername: string;
  roblox: number; // amount of Robux
  method: OrderMethod;
  paymentMethod: PaymentMethod;
  trxId: string;
  priceBDT: number;
  status: OrderStatus;
  claimedBy: string | null;
  cancelReason: string | null;
  ticketChannelId: string | null;
  vouched: boolean;
  deliveredAt: Date | null;
  source: "discord" | "website";

  // Escrow proof (see EscrowProof collection for the actual images —
  // these are denormalized pointers for fast order-card rendering)
  buyerProofSubmitted: boolean;
  sellerProofSubmitted: boolean;
  buyerConfirmed: boolean | null; // null = not yet reacted, true = ✅, false = ❌

  // Dispute / refund
  disputeStatus: "none" | "open" | "resolved" | "rejected";
  disputeReason: string | null;
  refundAmount: number | null; // BDT actually refunded
  refundApprovedBy: string | null; // discordId of approving staff

  // Inactivity auto-cancel: last time the customer took any action on this order
  lastActivityAt: Date;

  createdAt: Date;
  updatedAt: Date;
}

const OrderSchema = new Schema<IOrder>(
  {
    orderId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    robloxId: { type: String, required: true },
    robloxUsername: { type: String, required: true },
    roblox: { type: Number, required: true, min: 1 },
    method: { type: String, enum: ["grouppayout", "taxcovered"], required: true },
    paymentMethod: { type: String, enum: ["bKash", "Nagad", "Crypto"], required: true },
    trxId: { type: String, required: true, index: true },
    priceBDT: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: [
        "pending",
        "pending_proof",
        "claimed",
        "verified",
        "delivered",
        "cancelled",
        "disputed",
        "refunded",
      ],
      default: "pending",
      index: true,
    },
    claimedBy: { type: String, default: null },
    cancelReason: { type: String, default: null },
    ticketChannelId: { type: String, default: null },
    vouched: { type: Boolean, default: false },
    deliveredAt: { type: Date, default: null },
    source: { type: String, enum: ["discord", "website"], required: true },

    buyerProofSubmitted: { type: Boolean, default: false },
    sellerProofSubmitted: { type: Boolean, default: false },
    buyerConfirmed: { type: Boolean, default: null },

    disputeStatus: {
      type: String,
      enum: ["none", "open", "resolved", "rejected"],
      default: "none",
    },
    disputeReason: { type: String, default: null },
    refundAmount: { type: Number, default: null },
    refundApprovedBy: { type: String, default: null },

    lastActivityAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Duplicate trxId check only matters across NON-cancelled orders — a
// cancelled order's trxId should be reusable (e.g. customer's order was
// cancelled before payment was actually captured).
OrderSchema.index({ trxId: 1, status: 1 });
OrderSchema.index({ status: 1, createdAt: -1 }); // admin panel filter tabs
OrderSchema.index({ userId: 1, createdAt: -1 }); // customer order history

/* ============================================================================
 * ESCROW PROOF
 * Tracks the buyer-receipt / seller-delivery image pair posted to the public
 * escrow channel, independent of the Order document's denormalized flags.
 * ========================================================================= */

export interface IEscrowProof extends Document {
  orderId: string;
  buyerImageUrl: string | null;
  buyerSubmittedAt: Date | null;
  sellerImageUrl: string | null;
  sellerSubmittedAt: Date | null;
  messageId: string | null; // Discord message ID in the escrow channel
  buyerReaction: "pending" | "approved" | "fraud";
  reactedAt: Date | null;
  timeoutFlagged: boolean; // true once staff has been notified of a stale escrow — prevents re-flagging on every cron tick
  createdAt: Date;
  updatedAt: Date;
}

const EscrowProofSchema = new Schema<IEscrowProof>(
  {
    orderId: { type: String, required: true, unique: true, index: true },
    buyerImageUrl: { type: String, default: null },
    buyerSubmittedAt: { type: Date, default: null },
    sellerImageUrl: { type: String, default: null },
    sellerSubmittedAt: { type: Date, default: null },
    messageId: { type: String, default: null },
    buyerReaction: {
      type: String,
      enum: ["pending", "approved", "fraud"],
      default: "pending",
    },
    reactedAt: { type: Date, default: null },
    timeoutFlagged: { type: Boolean, default: false },
  },
  { timestamps: true }
);

/* ============================================================================
 * VOUCH
 * ========================================================================= */

export interface IVouch extends Document {
  userId: string;
  orderId: string;
  reviewText: string;
  rating: number; // 1-5
  wouldRecommend: boolean;
  imageUrl: string | null;
  approved: boolean;
  approvedBy: string | null;
  isGiveawayVouch: boolean;
  giveawayId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const VouchSchema = new Schema<IVouch>(
  {
    userId: { type: String, required: true, index: true },
    orderId: { type: String, required: true },
    reviewText: { type: String, required: true, minlength: 10, maxlength: 500 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    wouldRecommend: { type: Boolean, required: true },
    imageUrl: { type: String, default: null },
    approved: { type: Boolean, default: false, index: true },
    approvedBy: { type: String, default: null },
    isGiveawayVouch: { type: Boolean, default: false },
    giveawayId: { type: String, default: null },
  },
  { timestamps: true }
);

// This index is what makes "no fake testimonials" enforceable at the data
// layer rather than just a policy promise: the website query for
// testimonials MUST filter on approved:true, and approved is only ever set
// by a staff action in vouch_handler.js — there is no path that creates an
// approved vouch without a real, delivered order behind it.
VouchSchema.index({ approved: 1, createdAt: -1 });

/* ============================================================================
 * DISPUTE
 * ========================================================================= */

export interface IDispute extends Document {
  disputeId: string;
  orderId: string;
  userId: string;
  reason: "robux-not-received" | "wrong-amount" | "seller-issue" | "other";
  description: string;
  status: "open" | "awaiting-robux-return" | "resolved" | "rejected";
  robuxReturned: number | null; // amount buyer sent back, if any
  refundAmountBDT: number | null;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const DisputeSchema = new Schema<IDispute>(
  {
    disputeId: { type: String, required: true, unique: true, index: true },
    orderId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    reason: {
      type: String,
      enum: ["robux-not-received", "wrong-amount", "seller-issue", "other"],
      required: true,
    },
    description: { type: String, required: true, maxlength: 1000 },
    status: {
      type: String,
      enum: ["open", "awaiting-robux-return", "resolved", "rejected"],
      default: "open",
      index: true,
    },
    robuxReturned: { type: Number, default: null },
    refundAmountBDT: { type: Number, default: null },
    resolvedBy: { type: String, default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

/* ============================================================================
 * PROMO
 * ========================================================================= */

export interface IPromo extends Document {
  code: string;
  type: "discount" | "robux" | "coins" | "giveaway-entry";
  value: number; // for discount/robux/coins: the amount. For giveaway-entry: number of bonus entries to grant.
  targetGiveawayId: string | null; // required when type === "giveaway-entry", null otherwise
  maxUses: number | null; // null = unlimited redemptions
  uses: number;
  expiresAt: Date | null; // null = never expires
  active: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const PromoSchema = new Schema<IPromo>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, index: true },
    type: { type: String, enum: ["discount", "robux", "coins", "giveaway-entry"], required: true },
    value: { type: Number, required: true },
    targetGiveawayId: { type: String, default: null },
    maxUses: { type: Number, default: null, min: 1 }, // null = unlimited
    uses: { type: Number, default: 0 },
    expiresAt: { type: Date, default: null }, // null = never expires
    active: { type: Boolean, default: true },
    createdBy: { type: String, required: true },
  },
  { timestamps: true }
);

/* ============================================================================
 * GIVEAWAY
 * ========================================================================= */

export interface IGiveawayEntry {
  userId: string;
  entries: number; // tier-weighted count at time of entry
  enteredAt: Date;
}

export interface IGiveaway extends Document {
  giveawayId: string;
  prize: string;
  description: string;
  durationHours: number;
  entryCostCoins: number;
  minTier: Tier | null;
  maxEntriesPerUser: number | null;
  entries: IGiveawayEntry[];
  status: "active" | "ended" | "cancelled";
  winnerId: string | null;
  winnerVouchId: string | null;
  winnerRejectionCount: number; // tracks giveaway-vouch rejections for the warning-then-strike rule
  discordMessageId: string | null; // the giveaway post's message ID, for the Join button handler
  createdBy: string;
  endsAt: Date;
  endedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const GiveawaySchema = new Schema<IGiveaway>(
  {
    giveawayId: { type: String, required: true, unique: true, index: true },
    prize: { type: String, required: true },
    description: { type: String, default: "" },
    durationHours: { type: Number, required: true },
    entryCostCoins: { type: Number, default: 0 },
    minTier: { type: String, enum: [...TIERS, null], default: null },
    maxEntriesPerUser: { type: Number, default: null },
    entries: [
      {
        userId: { type: String, required: true },
        entries: { type: Number, required: true },
        enteredAt: { type: Date, default: Date.now },
      },
    ],
    status: { type: String, enum: ["active", "ended", "cancelled"], default: "active", index: true },
    winnerId: { type: String, default: null },
    winnerVouchId: { type: String, default: null },
    winnerRejectionCount: { type: Number, default: 0 },
    discordMessageId: { type: String, default: null },
    createdBy: { type: String, required: true },
    endsAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

/* ============================================================================
 * CONFESSION / REMINDER / BLACKLIST / REWARD TOKEN
 * ========================================================================= */

export interface IConfession extends Document {
  confessionId: string;
  userId: string; // stored for moderation, never displayed publicly
  content: string;
  approved: boolean;
  createdAt: Date;
}

const ConfessionSchema = new Schema<IConfession>(
  {
    confessionId: { type: String, required: true, unique: true },
    userId: { type: String, required: true },
    content: { type: String, required: true, maxlength: 1000 },
    approved: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export interface IReminder extends Document {
  userId: string;
  channelId: string;
  message: string;
  remindAt: Date;
  fired: boolean;
  createdAt: Date;
}

const ReminderSchema = new Schema<IReminder>(
  {
    userId: { type: String, required: true, index: true },
    channelId: { type: String, required: true },
    message: { type: String, required: true },
    remindAt: { type: Date, required: true, index: true },
    fired: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export interface IBlacklist extends Document {
  userId: string;
  reason: string;
  strikeCount: number;
  blacklistedBy: string; // "system" for auto-blacklist, or a staff discordId
  appealStatus: "none" | "pending" | "approved" | "rejected";
  createdAt: Date;
}

const BlacklistSchema = new Schema<IBlacklist>(
  {
    userId: { type: String, required: true, unique: true, index: true },
    reason: { type: String, required: true },
    strikeCount: { type: Number, required: true },
    blacklistedBy: { type: String, required: true },
    appealStatus: {
      type: String,
      enum: ["none", "pending", "approved", "rejected"],
      default: "none",
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export interface IRewardToken extends Document {
  tokenId: string;
  userId: string;
  type: "robux" | "coins";
  amount: number;
  redeemed: boolean;
  redeemedAt: Date | null;
  createdAt: Date;
}

const RewardTokenSchema = new Schema<IRewardToken>(
  {
    tokenId: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    type: { type: String, enum: ["robux", "coins"], required: true },
    amount: { type: Number, required: true },
    redeemed: { type: Boolean, default: false },
    redeemedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

/* ============================================================================
 * BAN APPEAL
 * ========================================================================= */

export interface IBanAppeal extends Document {
  appealId: string;
  userId: string;
  banReason: string;
  appealReason: string;
  status: "pending" | "approved" | "rejected" | "needs-info";
  approvals: string[]; // discordIds of staff who approved
  rejections: string[];
  resolvedAt: Date | null;
  createdAt: Date;
}

const BanAppealSchema = new Schema<IBanAppeal>(
  {
    appealId: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    banReason: { type: String, required: true },
    appealReason: { type: String, required: true, maxlength: 500 },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "needs-info"],
      default: "pending",
      index: true,
    },
    approvals: [{ type: String }],
    rejections: [{ type: String }],
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

/* ============================================================================
 * TICKET
 * ========================================================================= */

export interface ITicket extends Document {
  ticketId: string; // support-username-count
  userId: string;
  channelId: string;
  issueType: "order-issue" | "payment-issue" | "verification-issue" | "other";
  relatedOrderId: string | null;
  claimedBy: string | null;
  status: "open" | "claimed" | "escalated" | "closed";
  transcriptUrl: string | null;
  closedBy: string | null;
  closedAt: Date | null;
  createdAt: Date;
}

const TicketSchema = new Schema<ITicket>(
  {
    ticketId: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    channelId: { type: String, required: true },
    issueType: {
      type: String,
      enum: ["order-issue", "payment-issue", "verification-issue", "other"],
      required: true,
    },
    relatedOrderId: { type: String, default: null },
    claimedBy: { type: String, default: null },
    status: { type: String, enum: ["open", "claimed", "escalated", "closed"], default: "open" },
    transcriptUrl: { type: String, default: null },
    closedBy: { type: String, default: null },
    closedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

/* ============================================================================
 * AUDIT LOG
 * Every admin/mod action gets written here. This is what makes
 * "God can override everything, but the system warns other higher-ups" work
 * — force-verify, force-cancel, and similar overrides all write a record
 * here with a `flagged` bool so /audit-log can filter to just the risky ones.
 * ========================================================================= */

export interface IAuditLog extends Document {
  actorId: string;
  action: string; // e.g. "force-verify-order", "config-change", "ban"
  targetId: string | null; // affected user/order/etc ID
  details: string;
  flagged: boolean; // true = this bypassed a normal safety check
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: String, required: true, index: true },
    action: { type: String, required: true, index: true },
    targetId: { type: String, default: null },
    details: { type: String, default: "" },
    flagged: { type: Boolean, default: false, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

/* ============================================================================
 * GLOBAL STAT & PRICE CONFIG
 * PriceConfig is the database-backed pricing table — this is what makes
 * price changes instant across bot + website with no redeploy, per the
 * "universal config" requirement. bot's /config command and the website's
 * /admin/pricing page both read/write THIS collection, not a static file.
 * ========================================================================= */

export interface IGlobalStat extends Document {
  id: string; // always 'main', singleton document
  baseRobuxSold: number; // lifetime running total, for public "Robux sold" stat display
  robuxInStock: number; // currently available Robux inventory — decremented on delivery, increased via .stockupdate
  totalVouches: number; // lifetime approved-vouch count, cached here to avoid a full collection count on every page load
  botLastSeenAt: Date | null; // Section 6.6 heartbeat — the bot writes this on an interval; the
  // website compares it to "now" to detect a crashed bot process, since
  // a dead bot can't fire its own down-notification. See
  // lib/checkBotHeartbeat.ts for the comparison logic.
}

const GlobalStatSchema = new Schema<IGlobalStat>({
  id: { type: String, default: "main", unique: true },
  baseRobuxSold: { type: Number, default: 0 },
  robuxInStock: { type: Number, default: 0 },
  totalVouches: { type: Number, default: 0 },
  botLastSeenAt: { type: Date, default: null },
});

export interface IPriceConfig extends Document {
  id: string; // always 'main', singleton document
  // Base rate: 100 Robux = X BDT = Y USD. All other pricing derives from
  // this linearly, and the web calculator uses this directly.
  baseRobuxUnit: number; // always 100
  baseBDT: number;
  baseUSD: number;
  paymentNumbers: {
    bKash: string;
    nagad: string;
    crypto: string;
  };
  referralRobuxPer500: number;
  verificationGroupDays: number;
  vouchDeadlineHours: number;
  vouchStrikesLimit: number;
  escrowTimeoutHours: number;
  inactivityCancelHours: number;
  prefix: string;
  updatedBy: string;
  updatedAt: Date;
}

/**
 * Commands that can NEVER be dragged below God tier in the website's
 * permission editor, regardless of what gets saved. Enforced in TWO places
 * deliberately, not just the frontend: the API route that saves permission
 * changes (app/api/admin/permissions/route.ts) rejects any attempt to set
 * these below "god" server-side, AND hasPermission()'s runtime check in
 * bot/utils.js re-validates against this same list before trusting whatever
 * is in the database. Two enforcement points because a UI-only restriction
 * is trivially bypassed by anyone who can call the API directly.
 */
export const HARD_LOCKED_GOD_COMMANDS = [
  "reset-db",
  "export-logs",
  "emergency-lock",
  "shutdown-bot",
  "reset-user",
  "set-prefix",
] as const;

export interface ICommandPermission extends Document {
  commandName: string;
  requiredRole: "user" | "helper" | "admin" | "moderator" | "godHelper" | "god";
  updatedBy: string;
  updatedAt: Date;
}

/**
 * CommandOverride layers on TOP of CommandPermission's role-minimum check,
 * as an independent block list. A command's effective availability to a
 * given member is: (their highest role meets the CommandPermission minimum)
 * AND (no matching "role" override blocks their role) AND (no matching
 * "user" override blocks them specifically). This is deliberately
 * block-only, not grant-only — an override can never let someone below the
 * command's minimum role run it; it can only take away access someone
 * would otherwise have. That asymmetry is intentional: a website admin
 * accidentally creating a "grant" override would be a much more dangerous
 * mistake (silently exposing a sensitive command to an unqualified user)
 * than accidentally creating a block override (which just breaks a feature
 * for someone, a far more visible and lower-stakes failure).
 *
 * A "user"-type override with no roleId set blocks that user from the
 * command regardless of their role — this covers both "block this specific
 * user entirely" and "block this specific user even though their role
 * normally allows it," since those are the same check from the command's
 * perspective (does THIS userId have a block on THIS commandName).
 *
 * Hard-locked commands (HARD_LOCKED_GOD_COMMANDS) cannot be blocked for
 * God-tier users via this mechanism either — see the enforcement note on
 * HARD_LOCKED_GOD_COMMANDS above; the same reasoning applies here: locking
 * out the one tier capable of fixing a mistake would be a genuine
 * self-lockout risk with no recovery path from within the system itself.
 */
export interface ICommandOverride extends Document {
  commandName: string;
  type: "role" | "user";
  roleId: string | null; // set when type === "role": one of CONFIG.roleHierarchy's values ("helper", "admin", etc.)
  userId: string | null; // set when type === "user": a Discord snowflake
  reason: string;
  createdBy: string;
  createdAt: Date;
}

const CommandOverrideSchema = new Schema<ICommandOverride>(
  {
    commandName: { type: String, required: true, index: true },
    type: { type: String, enum: ["role", "user"], required: true },
    roleId: { type: String, default: null },
    userId: { type: String, default: null },
    reason: { type: String, default: "" },
    createdBy: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// A given role or user should only ever have ONE active block per command —
// creating a duplicate is almost certainly a mistake (someone re-blocking
// without checking) and would just be redundant data if allowed, so this
// index prevents it outright rather than requiring de-duplication logic at
// every read site.
CommandOverrideSchema.index({ commandName: 1, type: 1, roleId: 1, userId: 1 }, { unique: true });

const CommandPermissionSchema = new Schema<ICommandPermission>({
  commandName: { type: String, required: true, unique: true, index: true },
  requiredRole: {
    type: String,
    enum: ["user", "helper", "admin", "moderator", "godHelper", "god"],
    required: true,
  },
  updatedBy: { type: String, default: "system" },
  updatedAt: { type: Date, default: Date.now },
});

const PriceConfigSchema = new Schema<IPriceConfig>({
  id: { type: String, default: "main", unique: true },
  baseRobuxUnit: { type: Number, default: 100 },
  baseBDT: { type: Number, default: 150 },
  baseUSD: { type: Number, default: 1.5 },
  paymentNumbers: {
    bKash: { type: String, default: "" },
    nagad: { type: String, default: "" },
    crypto: { type: String, default: "" },
  },
  referralRobuxPer500: { type: Number, default: 10 },
  verificationGroupDays: { type: Number, default: 14 },
  vouchDeadlineHours: { type: Number, default: 5 },
  vouchStrikesLimit: { type: Number, default: 3 },
  escrowTimeoutHours: { type: Number, default: 24 },
  inactivityCancelHours: { type: Number, default: 24 },
  prefix: { type: String, default: "." },
  updatedBy: { type: String, default: "system" },
  updatedAt: { type: Date, default: Date.now },
});

/* ============================================================================
 * MODEL EXPORTS
 * The `models.X || model(...)` pattern prevents Mongoose's
 * "OverwriteModelError: Cannot overwrite model once compiled" crash, which
 * happens in Next.js dev mode because hot-reload re-executes this file
 * without restarting the process, and Mongoose refuses to redefine a model
 * that's already registered.
 * ========================================================================= */

export const User = models.User || model<IUser>("User", UserSchema);
export const Order = models.Order || model<IOrder>("Order", OrderSchema);
export const EscrowProof = models.EscrowProof || model<IEscrowProof>("EscrowProof", EscrowProofSchema);
export const Vouch = models.Vouch || model<IVouch>("Vouch", VouchSchema);
export const Dispute = models.Dispute || model<IDispute>("Dispute", DisputeSchema);
export const Promo = models.Promo || model<IPromo>("Promo", PromoSchema);
export const Giveaway = models.Giveaway || model<IGiveaway>("Giveaway", GiveawaySchema);
export const Confession = models.Confession || model<IConfession>("Confession", ConfessionSchema);
export const Reminder = models.Reminder || model<IReminder>("Reminder", ReminderSchema);
export const Blacklist = models.Blacklist || model<IBlacklist>("Blacklist", BlacklistSchema);
export const RewardToken = models.RewardToken || model<IRewardToken>("RewardToken", RewardTokenSchema);
export const BanAppeal = models.BanAppeal || model<IBanAppeal>("BanAppeal", BanAppealSchema);
export const Ticket = models.Ticket || model<ITicket>("Ticket", TicketSchema);
export const AuditLog = models.AuditLog || model<IAuditLog>("AuditLog", AuditLogSchema);

/* ============================================================================
 * INDEFINITE MUTE TRACKING
 * Discord's native timeout caps at 28 days — there is no "permanent" option
 * at the API level. An indefinite mute is implemented as a real timeout
 * that a cron keeps renewing in fresh 28-day chunks until a staff member
 * runs /unmute, which deletes this record AND clears the live timeout.
 * ========================================================================= */

export interface IIndefiniteMute extends Document {
  userId: string;
  mutedBy: string;
  reason: string;
  currentTimeoutExpiresAt: Date; // when the CURRENT 28-day chunk ends — the renewal cron watches this
  createdAt: Date;
}

const IndefiniteMuteSchema = new Schema<IIndefiniteMute>(
  {
    userId: { type: String, required: true, unique: true, index: true },
    mutedBy: { type: String, required: true },
    reason: { type: String, default: "" },
    currentTimeoutExpiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const IndefiniteMute = models.IndefiniteMute || model<IIndefiniteMute>("IndefiniteMute", IndefiniteMuteSchema);
export const GlobalStat = models.GlobalStat || model<IGlobalStat>("GlobalStat", GlobalStatSchema);
export const PriceConfig = models.PriceConfig || model<IPriceConfig>("PriceConfig", PriceConfigSchema);
export const CommandPermission = models.CommandPermission || model<ICommandPermission>("CommandPermission", CommandPermissionSchema);
export const CommandOverride = models.CommandOverride || model<ICommandOverride>("CommandOverride", CommandOverrideSchema);

/**
 * CommandAlias: a DISPLAY-NAME-ONLY override. The real command name (used
 * by the router, permissions, overrides — everything internal) never
 * changes. Only what /help, /commands, and the actual slash command label
 * shown to users displays changes. Renaming "ravatar" to "roblox-avatar"
 * here does not touch COMMAND_PERMISSIONS, CommandOverride, or any code
 * path keyed on the real name.
 */
export interface ICommandAlias extends Document {
  commandName: string; // the real, permanent internal name
  displayName: string; // what's shown instead
  updatedBy: string;
  updatedAt: Date;
}

const CommandAliasSchema = new Schema<ICommandAlias>({
  commandName: { type: String, required: true, unique: true, index: true },
  displayName: { type: String, required: true },
  updatedBy: { type: String, default: "system" },
  updatedAt: { type: Date, default: Date.now },
});

export const CommandAlias = models.CommandAlias || model<ICommandAlias>("CommandAlias", CommandAliasSchema);

/* ============================================================================
 * GAMEPASS ORDER (Section 6.3)
 * A separate collection from Order, NOT a third value on Order.method —
 * per the site owner's answer, TC (tax-covered) and NTC (not-tax-covered)
 * have genuinely different pricing (TC uses a new gamepass-specific price
 * table; NTC reuses the existing grouppayout rate), and the whole flow
 * (soft Roblox-only login -> order -> gamepass link submission ->
 * automated + staff-overridable verification -> hard Discord login to
 * track) doesn't fit Order's existing required-discordId shape at the
 * point the order is first created. A GamepassOrder can exist before a
 * real discordId is attached (soft login only knows a Roblox account);
 * discordId is filled in once the buyer completes hard login, per the
 * site owner's answer that hard login happens AFTER ordering.
 * ========================================================================= */
export interface IGamepassOrder extends Document {
  gamepassOrderId: string; // format GPO-XXXXXXXX
  discordId: string | null; // null until hard login completes post-order
  robloxId: string;
  robloxUsername: string;
  roblox: number;
  taxCovered: boolean; // true = TC (full amount, new price table), false = NTC (grouppayout rate)
  priceBDT: number;
  paymentMethod: "bKash" | "Nagad" | "Crypto";
  trxId: string | null; // set once buyer pays, after verification
  gamepassUrl: string | null;
  gamepassId: string | null; // extracted from the URL once submitted
  verifiedAmount: number | null; // what Roblox's catalog API actually reports the gamepass priced at
  verificationStatus: "unverified" | "auto-verified" | "staff-overridden" | "mismatch";
  verifiedBy: string | null; // discordId of staff, only set when staff-overridden
  status: "pending-link" | "pending-payment" | "pending-purchase" | "pending-robux" | "delivered" | "cancelled";
  purchaseConfirmationUrl: string | null; // the channel post link staff make once they've bought the gamepass
  createdAt: Date;
  updatedAt: Date;
}

const GamepassOrderSchema = new Schema<IGamepassOrder>(
  {
    gamepassOrderId: { type: String, required: true, unique: true, index: true },
    discordId: { type: String, default: null, index: true },
    robloxId: { type: String, required: true },
    robloxUsername: { type: String, required: true },
    roblox: { type: Number, required: true },
    taxCovered: { type: Boolean, required: true },
    priceBDT: { type: Number, required: true },
    paymentMethod: { type: String, enum: ["bKash", "Nagad", "Crypto"], required: true },
    trxId: { type: String, default: null },
    gamepassUrl: { type: String, default: null },
    gamepassId: { type: String, default: null },
    verifiedAmount: { type: Number, default: null },
    verificationStatus: {
      type: String,
      enum: ["unverified", "auto-verified", "staff-overridden", "mismatch"],
      default: "unverified",
    },
    verifiedBy: { type: String, default: null },
    status: {
      type: String,
      enum: ["pending-link", "pending-payment", "pending-purchase", "pending-robux", "delivered", "cancelled"],
      default: "pending-link",
    },
    purchaseConfirmationUrl: { type: String, default: null },
  },
  { timestamps: true }
);
// trxId uniqueness follows the same non-cancelled-only rule as Order —
// a cancelled gamepass order's trxId should be reusable.
GamepassOrderSchema.index({ trxId: 1, status: 1 });

export const GamepassOrder = models.GamepassOrder || model<IGamepassOrder>("GamepassOrder", GamepassOrderSchema);

/* ============================================================================
 * GAMEPASS PRICE TABLE (Section 6.3)
 * Separate from PriceConfig's flat baseBDT/baseUSD rate — TC gamepass
 * economics genuinely differ (site owner: "I'll set the prices for 'em
 * later"), so this is its own small table of Robux-amount -> BDT-price
 * rows, TC only. NTC reuses PriceConfig's existing flat rate directly,
 * no separate table needed for it.
 * ========================================================================= */
export interface IGamepassPriceTier extends Document {
  robuxAmount: number; // exact Robux amount this tier is priced for
  priceBDT: number; // TC price for that exact amount
  updatedBy: string;
  updatedAt: Date;
}

const GamepassPriceTierSchema = new Schema<IGamepassPriceTier>({
  robuxAmount: { type: Number, required: true, unique: true },
  priceBDT: { type: Number, required: true },
  updatedBy: { type: String, default: "system" },
  updatedAt: { type: Date, default: Date.now },
});

export const GamepassPriceTier =
  models.GamepassPriceTier || model<IGamepassPriceTier>("GamepassPriceTier", GamepassPriceTierSchema);

/* ============================================================================
 * CHAT Q&A (Section 6.1)
 * New collection, exact-match only (site owner's choice — "fast and
 * simple"), keyed by a normalized (lowercased, trimmed) question string.
 * botAnswer is what the bot/pattern-matcher originally said; if staff
 * correct it in Discord, correctedAnswer + correctedBy get set and
 * FUTURE exact-match lookups return correctedAnswer instead — the
 * original bot answer is kept for history, never overwritten in place,
 * per the site owner's "won't change [retroactively] but future
 * instances will use the one I said instead."
 * ========================================================================= */
export interface IChatQA extends Document {
  normalizedQuestion: string; // lowercased + trimmed, the actual lookup key
  originalQuestion: string; // as the customer actually typed it
  botAnswer: string;
  correctedAnswer: string | null;
  correctedBy: string | null; // discordId of staff who corrected it
  correctedAt: Date | null;
  timesAsked: number;
  createdAt: Date;
  updatedAt: Date;
}

const ChatQASchema = new Schema<IChatQA>(
  {
    normalizedQuestion: { type: String, required: true, unique: true, index: true },
    originalQuestion: { type: String, required: true },
    botAnswer: { type: String, required: true },
    correctedAnswer: { type: String, default: null },
    correctedBy: { type: String, default: null },
    correctedAt: { type: Date, default: null },
    timesAsked: { type: Number, default: 1 },
  },
  { timestamps: true }
);

export const ChatQA = models.ChatQA || model<IChatQA>("ChatQA", ChatQASchema);

/* ============================================================================
 * LIVE CHAT CONVERSATIONS (Sections 6.1 / 6.2)
 * One document per customer chat session. Messages are embedded rather
 * than a separate collection since a conversation is always read/written
 * as a whole unit (open the widget -> load full history), and volume per
 * conversation is naturally bounded (a support chat, not a chat log).
 * `handoffRequested` distinguishes an ordinary bot-answered chat from one
 * where the customer asked for a real staffer (Section 6.2) — staff only
 * need to see/reply to conversations where this is true or already
 * claimed. `claimedBy` lets a staff member reply from EITHER Discord OR
 * the website admin panel (site owner's requirement), since both surfaces
 * read/write this same document.
 * ========================================================================= */
export interface IChatMessage {
  sender: "customer" | "bot" | "staff";
  senderId: string | null; // discordId if staff, null for customer/bot
  text: string;
  imageUrl: string | null; // Cloudinary URL, per site owner's choice
  sentAt: Date;
}

export interface IChatConversation extends Document {
  conversationId: string; // format CHAT-XXXXXXXX
  discordId: string | null; // null if the customer isn't signed in yet
  handoffRequested: boolean;
  claimedBy: string | null; // discordId of staff, settable from either surface
  status: "bot-only" | "handoff-pending" | "staff-active" | "closed";
  messages: IChatMessage[];
  createdAt: Date;
  updatedAt: Date;
}

const ChatMessageSchema = new Schema<IChatMessage>(
  {
    sender: { type: String, enum: ["customer", "bot", "staff"], required: true },
    senderId: { type: String, default: null },
    text: { type: String, required: true },
    imageUrl: { type: String, default: null },
    sentAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ChatConversationSchema = new Schema<IChatConversation>(
  {
    conversationId: { type: String, required: true, unique: true, index: true },
    discordId: { type: String, default: null, index: true },
    handoffRequested: { type: Boolean, default: false },
    claimedBy: { type: String, default: null },
    status: { type: String, enum: ["bot-only", "handoff-pending", "staff-active", "closed"], default: "bot-only" },
    messages: { type: [ChatMessageSchema], default: [] },
  },
  { timestamps: true }
);

export const ChatConversation =
  models.ChatConversation || model<IChatConversation>("ChatConversation", ChatConversationSchema);

/* ============================================================================
 * STAFF DUTY ASSIGNMENT ("master backend assignment of staff shit")
 * A duty is a named responsibility (e.g. "chat support", "vouch review",
 * "gamepass verification") — separate from the role-tier permission
 * system (CommandPermission/CommandOverride): a duty is about WHO is
 * actively responsible for a task area day-to-day, not about what tier
 * is technically ALLOWED to touch it. A godHelper is allowed to approve
 * vouches by role tier, but that doesn't mean every godHelper should be
 * pinged for every vouch — duties are the "who's actually on this"
 * layer on top of "who's allowed to do this." Per user: many-to-many
 * (one staffer can hold multiple duties, one duty can have multiple
 * staffers), each duty carries a fixed dangerLevel so the admin UI can
 * visually flag "don't put 50 randoms on 50 high-danger duties."
 * ========================================================================= */
export type DutyDangerLevel = "low" | "medium" | "high";

export interface IStaffDuty extends Document {
  dutyKey: string; // stable slug, e.g. "chat-support", "vouch-review"
  name: string; // display name, e.g. "Chat Support"
  description: string;
  dangerLevel: DutyDangerLevel;
  createdAt: Date;
}

const StaffDutySchema = new Schema<IStaffDuty>(
  {
    dutyKey: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    description: { type: String, required: true },
    dangerLevel: { type: String, enum: ["low", "medium", "high"], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const StaffDuty = models.StaffDuty || model<IStaffDuty>("StaffDuty", StaffDutySchema);

export interface IDutyAssignment extends Document {
  dutyKey: string;
  discordId: string;
  assignedBy: string;
  assignedAt: Date;
}

const DutyAssignmentSchema = new Schema<IDutyAssignment>({
  dutyKey: { type: String, required: true, index: true },
  discordId: { type: String, required: true, index: true },
  assignedBy: { type: String, required: true },
  assignedAt: { type: Date, default: Date.now },
});
// One staffer can only be assigned to a given duty once — re-assigning
// is a no-op, not a duplicate row.
DutyAssignmentSchema.index({ dutyKey: 1, discordId: 1 }, { unique: true });

export const DutyAssignment =
  models.DutyAssignment || model<IDutyAssignment>("DutyAssignment", DutyAssignmentSchema);

