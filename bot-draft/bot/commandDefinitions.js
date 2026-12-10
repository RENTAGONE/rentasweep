/**
 * bot/commandDefinitions.js
 * ============================================================================
 * The actual Discord API schema for every slash command — SlashCommandBuilder
 * instances with their options typed and required/optional set correctly.
 * This is intentionally separate from COMMAND_DESCRIPTIONS (bot/commands/
 * user_commands.js), which is human-readable help text, not a wire format
 * Discord can register. buildCommandDefinitions() is called once at startup
 * by registerCommands() in bot/index.js.
 *
 * Every command name here MUST have a matching entry in COMMAND_PERMISSIONS
 * (bot/config.js) — that's what CommandPermission seeds from on first run.
 * Five permission-table entries are deliberately absent from this file
 * because they're button-only, never invoked as a slash command:
 * giveaway-join (confirmed explicitly), vouch-approve, ban-appeal-review,
 * ticket-close, and ticket-manage (all Approve/Reject/Claim/Escalate/Close
 * buttons on their respective embeds). Verified via a cross-check against
 * COMMAND_PERMISSIONS's full key list — any other discrepancy would
 * indicate a real bug, not an intentional exclusion.
 * ========================================================================= */

const { SlashCommandBuilder } = require("discord.js");

function buildCommandDefinitions() {
  const commands = [];

  // ---------------------------------------------------------------- USER
  commands.push(
    new SlashCommandBuilder()
      .setName("verify")
      .setDescription("Link your Roblox account and check group verification status.")
      .addStringOption((o) => o.setName("username").setDescription("Your Roblox username").setRequired(true))
  );
  commands.push(new SlashCommandBuilder().setName("profile").setDescription("View your or someone else's profile.").addUserOption((o) => o.setName("user").setDescription("Whose profile to view").setRequired(false)));
  commands.push(new SlashCommandBuilder().setName("pending").setDescription("See your orders that haven't finished yet."));
  commands.push(new SlashCommandBuilder().setName("daily").setDescription("Claim your daily coin reward."));
  commands.push(new SlashCommandBuilder().setName("coinflip").setDescription("Wager coins on a coinflip.").addIntegerOption((o) => o.setName("amount").setDescription("Coins to wager").setRequired(true).setMinValue(1)));
  commands.push(new SlashCommandBuilder().setName("blackjack").setDescription("Play blackjack with coin wagers.").addIntegerOption((o) => o.setName("amount").setDescription("Coins to wager").setRequired(true).setMinValue(1)));
  commands.push(new SlashCommandBuilder().setName("redeem").setDescription("Redeem a promo code.").addStringOption((o) => o.setName("code").setDescription("The promo code").setRequired(true)));
  commands.push(new SlashCommandBuilder().setName("vouch").setDescription("Leave a review for a delivered order.").addStringOption((o) => o.setName("order_id").setDescription("The order ID").setRequired(true)));
  commands.push(new SlashCommandBuilder().setName("gamepass").setDescription("Start a gamepass order (urgent orders, TC or NTC)."));
  commands.push(new SlashCommandBuilder().setName("gamepass-link").setDescription("Submit your gamepass link for verification.").addStringOption((o) => o.setName("order_id").setDescription("Your gamepass order ID (GPO-XXXXXXXX)").setRequired(true)).addStringOption((o) => o.setName("link").setDescription("The gamepass link").setRequired(true)));
  commands.push(new SlashCommandBuilder().setName("duty-board").setDescription("See who's handling what right now."));
  commands.push(new SlashCommandBuilder().setName("my-duties").setDescription("Check your own assigned duties."));
  commands.push(
    new SlashCommandBuilder()
      .setName("duty-assign")
      .setDescription("Manage staff duty assignments.")
      .addSubcommand((sc) => sc.setName("list").setDescription("List all duties."))
      .addSubcommand((sc) =>
        sc
          .setName("create")
          .setDescription("Create a new duty.")
          .addStringOption((o) => o.setName("key").setDescription("Stable slug, e.g. chat-support").setRequired(true))
          .addStringOption((o) => o.setName("name").setDescription("Display name").setRequired(true))
          .addStringOption((o) => o.setName("description").setDescription("What this duty covers").setRequired(true))
          .addStringOption((o) =>
            o
              .setName("danger")
              .setDescription("Danger level")
              .setRequired(true)
              .addChoices({ name: "low", value: "low" }, { name: "medium", value: "medium" }, { name: "high", value: "high" })
          )
      )
      .addSubcommand((sc) =>
        sc
          .setName("assign")
          .setDescription("Assign a staff member to a duty.")
          .addStringOption((o) => o.setName("key").setDescription("Duty key").setRequired(true))
          .addUserOption((o) => o.setName("user").setDescription("Staff member").setRequired(true))
      )
      .addSubcommand((sc) =>
        sc
          .setName("unassign")
          .setDescription("Remove a staff member from a duty.")
          .addStringOption((o) => o.setName("key").setDescription("Duty key").setRequired(true))
          .addUserOption((o) => o.setName("user").setDescription("Staff member").setRequired(true))
      )
      .addSubcommand((sc) =>
        sc.setName("delete").setDescription("Delete a duty entirely.").addStringOption((o) => o.setName("key").setDescription("Duty key").setRequired(true))
      )
  );
  commands.push(new SlashCommandBuilder().setName("calc").setDescription("Calculate the price for a Robux amount.").addIntegerOption((o) => o.setName("robux").setDescription("Robux amount").setRequired(true).setMinValue(1)));
  commands.push(new SlashCommandBuilder().setName("roblox").setDescription("Look up a Roblox account.").addStringOption((o) => o.setName("username").setDescription("Roblox username").setRequired(true)));
  commands.push(new SlashCommandBuilder().setName("ravatar").setDescription("Show a Roblox avatar and its estimated Robux cost.").addStringOption((o) => o.setName("username").setDescription("Roblox username").setRequired(true)));
  commands.push(
    new SlashCommandBuilder()
      .setName("leaderboard")
      .setDescription("View top buyers, coin earners, or referrers.")
      .addStringOption((o) =>
        o
          .setName("category")
          .setDescription("Which leaderboard to view")
          .setRequired(false)
          .addChoices({ name: "Robux Buyers", value: "robux" }, { name: "Coin Earners", value: "coins" }, { name: "Referrers", value: "referral" })
      )
      .addStringOption((o) =>
        o
          .setName("period")
          .setDescription("Time period (Robux Buyers only — other categories are always all-time)")
          .setRequired(false)
          .addChoices({ name: "All Time", value: "all-time" }, { name: "Today", value: "today" }, { name: "This Week", value: "week" }, { name: "This Month", value: "month" })
      )
  );
  commands.push(new SlashCommandBuilder().setName("referral-link").setDescription("Get your unique referral code."));
  commands.push(new SlashCommandBuilder().setName("inventory").setDescription("View your coins and referral earnings."));
  commands.push(new SlashCommandBuilder().setName("referral-info").setDescription("See your referral stats."));
  commands.push(new SlashCommandBuilder().setName("appeal").setDescription("Appeal a blacklist or ban."));
  commands.push(
    new SlashCommandBuilder()
      .setName("dispute")
      .setDescription("File a dispute on an order.")
      .addStringOption((o) => o.setName("order_id").setDescription("The order ID").setRequired(true))
      .addStringOption((o) =>
        o
          .setName("reason")
          .setDescription("Reason for the dispute")
          .setRequired(true)
          .addChoices(
            { name: "Robux not received", value: "robux-not-received" },
            { name: "Wrong amount received", value: "wrong-amount" },
            { name: "Seller issue", value: "seller-issue" },
            { name: "Other", value: "other" }
          )
      )
  );
  commands.push(new SlashCommandBuilder().setName("giveaway-info").setDescription("View details and your entries for a giveaway.").addStringOption((o) => o.setName("id").setDescription("Giveaway ID").setRequired(true)));
  commands.push(new SlashCommandBuilder().setName("giveaway-claim").setDescription("Claim a giveaway prize you won.").addStringOption((o) => o.setName("id").setDescription("Giveaway ID").setRequired(true)));
  commands.push(new SlashCommandBuilder().setName("ticket").setDescription("Open a support ticket."));
  commands.push(new SlashCommandBuilder().setName("bug-report").setDescription("Report a bug to staff.").addStringOption((o) => o.setName("description").setDescription("Describe the bug").setRequired(true)));
  commands.push(new SlashCommandBuilder().setName("feature-request").setDescription("Suggest a new feature.").addStringOption((o) => o.setName("description").setDescription("Describe your suggestion").setRequired(true)));
  commands.push(new SlashCommandBuilder().setName("help").setDescription("Show the commands available to your role."));
  commands.push(
    new SlashCommandBuilder()
      .setName("commands")
      .setDescription("Preview which commands a specific role can access.")
      .addStringOption((o) =>
        o
          .setName("role")
          .setDescription("Which role tier to preview")
          .setRequired(false)
          .addChoices(
            { name: "User", value: "user" },
            { name: "Helper", value: "helper" },
            { name: "Admin", value: "admin" },
            { name: "Moderator", value: "moderator" },
            { name: "God Helper", value: "godHelper" },
            { name: "God", value: "god" }
          )
      )
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("settings")
      .setDescription("Toggle auto-delete for bot responses.")
      .addStringOption((o) =>
        o.setName("scope").setDescription("personal or universal (God-tier only)").setRequired(true).addChoices({ name: "Personal", value: "personal" }, { name: "Universal", value: "universal" })
      )
      .addBooleanOption((o) => o.setName("auto_delete").setDescription("Enable or disable auto-delete").setRequired(true))
  );
  commands.push(new SlashCommandBuilder().setName("status").setDescription("Check bot uptime and database connection."));
  commands.push(new SlashCommandBuilder().setName("msg").setDescription("See how many tracked messages someone has sent.").addUserOption((o) => o.setName("user").setDescription("Whose count to check").setRequired(false)));
  commands.push(new SlashCommandBuilder().setName("vouch-count").setDescription("See how many approved vouches someone has.").addUserOption((o) => o.setName("user").setDescription("Whose count to check").setRequired(false)));
  commands.push(new SlashCommandBuilder().setName("verify-group").setDescription("Re-check your group membership status."));
  commands.push(
    new SlashCommandBuilder()
      .setName("accuse")
      .setDescription("Report a user to staff.")
      .addUserOption((o) => o.setName("user").setDescription("The user to report").setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Reason for the report").setRequired(true))
  );
  commands.push(new SlashCommandBuilder().setName("confess").setDescription("Submit an anonymous confession.").addStringOption((o) => o.setName("content").setDescription("Your confession").setRequired(true)));
  commands.push(
    new SlashCommandBuilder()
      .setName("remind")
      .setDescription("Set a personal reminder.")
      .addIntegerOption((o) => o.setName("minutes").setDescription("Minutes from now").setRequired(true).setMinValue(1).setMaxValue(43200))
      .addStringOption((o) => o.setName("message").setDescription("What to remind you about").setRequired(true))
  );
  commands.push(new SlashCommandBuilder().setName("afk").setDescription("Mark yourself AFK.").addStringOption((o) => o.setName("reason").setDescription("AFK reason").setRequired(false)));
  commands.push(
    new SlashCommandBuilder()
      .setName("language")
      .setDescription("Set your preferred language for order/verification/vouch messages.")
      .addStringOption((o) => o.setName("language").setDescription("Language").setRequired(true).addChoices({ name: "English", value: "en" }, { name: "বাংলা (Bangla)", value: "bn" }))
  );
  commands.push(new SlashCommandBuilder().setName("stock").setDescription("Check how much Robux is currently in stock."));
  commands.push(new SlashCommandBuilder().setName("stats").setDescription("View combined business stats: stock, lifetime sold, and approved vouches."));

  // --------------------------------------------------------------- HELPER
  commands.push(
    new SlashCommandBuilder()
      .setName("warn")
      .setDescription("Issue a warning strike to a user.")
      .addUserOption((o) => o.setName("user").setDescription("The user to warn").setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Reason for the warning").setRequired(true))
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("mute")
      .setDescription('Timeout a user. Use "infinite" for an indefinite mute.')
      .addUserOption((o) => o.setName("user").setDescription("The user to mute").setRequired(true))
      .addStringOption((o) => o.setName("duration").setDescription('e.g. "2h", "7d", or "infinite"').setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Reason for the mute").setRequired(false))
  );

  // ---------------------------------------------------------------- ADMIN
  commands.push(new SlashCommandBuilder().setName("force-verify").setDescription("Manually approve a user's verification.").addUserOption((o) => o.setName("user").setDescription("The user to verify").setRequired(true)));
  commands.push(
    new SlashCommandBuilder()
      .setName("ban")
      .setDescription("Ban a user from the server.")
      .addUserOption((o) => o.setName("user").setDescription("The user to ban").setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Reason for the ban").setRequired(true))
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("kick")
      .setDescription("Kick a user from the server.")
      .addUserOption((o) => o.setName("user").setDescription("The user to kick").setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Reason for the kick").setRequired(true))
  );
  commands.push(new SlashCommandBuilder().setName("unban").setDescription("Reverse a server ban.").addStringOption((o) => o.setName("user_id").setDescription("The banned user's ID").setRequired(true)));
  commands.push(
    new SlashCommandBuilder()
      .setName("mod")
      .setDescription("Moderation tools.")
      .addSubcommand((sc) => sc.setName("purge").setDescription("Bulk delete messages").addIntegerOption((o) => o.setName("amount").setDescription("How many messages").setRequired(true).setMinValue(1).setMaxValue(100)))
      .addSubcommand((sc) => sc.setName("lock").setDescription("Lock the current channel"))
      .addSubcommand((sc) => sc.setName("unlock").setDescription("Unlock the current channel"))
      .addSubcommand((sc) => sc.setName("lockdown").setDescription("Lock every text channel in the server"))
  );
  commands.push(new SlashCommandBuilder().setName("snipe").setDescription("View recently deleted messages.").addIntegerOption((o) => o.setName("count").setDescription("How many to show").setRequired(false).setMinValue(1).setMaxValue(10)));

  // ------------------------------------------------------------ MODERATOR
  commands.push(new SlashCommandBuilder().setName("ghostping").setDescription("View ghost-ping history for this channel."));
  commands.push(new SlashCommandBuilder().setName("raid-defense").setDescription("Toggle automatic raid defense.").addBooleanOption((o) => o.setName("enabled").setDescription("On or off").setRequired(true)));
  commands.push(new SlashCommandBuilder().setName("spam-monitor").setDescription("Toggle automatic spam monitoring.").addBooleanOption((o) => o.setName("enabled").setDescription("On or off").setRequired(true)));
  commands.push(
    new SlashCommandBuilder()
      .setName("slowmode")
      .setDescription("Set a channel's message cooldown.")
      .addChannelOption((o) => o.setName("channel").setDescription("The channel").setRequired(true))
      .addIntegerOption((o) => o.setName("seconds").setDescription("Cooldown in seconds (0-21600)").setRequired(true).setMinValue(0).setMaxValue(21600))
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("audit-log")
      .setDescription("View recent staff actions.")
      .addUserOption((o) => o.setName("user").setDescription("Filter by user").setRequired(false))
      .addBooleanOption((o) => o.setName("flagged_only").setDescription("Only show flagged/overridden actions").setRequired(false))
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("note")
      .setDescription("Add an internal note to a user's record.")
      .addUserOption((o) => o.setName("user").setDescription("The user").setRequired(true))
      .addStringOption((o) => o.setName("text").setDescription("The note").setRequired(true))
  );
  commands.push(new SlashCommandBuilder().setName("unmute").setDescription("Remove an active timeout from a user.").addUserOption((o) => o.setName("user").setDescription("The user to unmute").setRequired(true)));

  // ------------------------------------------------------------ GODHELPER
  commands.push(
    new SlashCommandBuilder()
      .setName("config")
      .setDescription("View or edit live pricing/settings.")
      .addSubcommand((sc) => sc.setName("view").setDescription("View current config"))
      .addSubcommand((sc) =>
        sc
          .setName("set")
          .setDescription("Edit a config field")
          .addStringOption((o) => o.setName("field").setDescription("Field name").setRequired(true))
          .addStringOption((o) => o.setName("value").setDescription("New value").setRequired(true))
      )
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("price-update")
      .setDescription("Update the base Robux price (BDT and/or USD).")
      .addNumberOption((o) => o.setName("bdt").setDescription("New BDT price for the base Robux unit").setRequired(false).setMinValue(0.01))
      .addNumberOption((o) => o.setName("usd").setDescription("New USD price for the base Robux unit").setRequired(false).setMinValue(0.01))
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("promo")
      .setDescription("Manage promo codes.")
      .addSubcommand((sc) =>
        sc
          .setName("create")
          .setDescription("Create a promo code")
          .addStringOption((o) =>
            o
              .setName("type")
              .setDescription("Reward type")
              .setRequired(true)
              .addChoices({ name: "Discount", value: "discount" }, { name: "Robux", value: "robux" }, { name: "Coins", value: "coins" }, { name: "Giveaway Entry", value: "giveaway-entry" })
          )
          .addIntegerOption((o) => o.setName("value").setDescription("Amount/percentage/entries").setRequired(true))
          .addStringOption((o) => o.setName("code").setDescription("Custom code (auto-generated if omitted)").setRequired(false))
          .addIntegerOption((o) => o.setName("max_uses").setDescription("Max redemptions (omit for unlimited)").setRequired(false).setMinValue(1))
          .addIntegerOption((o) => o.setName("duration_hours").setDescription("Expires after this many hours (omit for never)").setRequired(false).setMinValue(1))
          .addStringOption((o) => o.setName("giveaway_id").setDescription("Required if type is giveaway-entry").setRequired(false))
      )
      .addSubcommand((sc) => sc.setName("delete").setDescription("Deactivate a promo code").addStringOption((o) => o.setName("code").setDescription("The code").setRequired(true)))
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("blacklist")
      .setDescription("Manually blacklist a user.")
      .addUserOption((o) => o.setName("user").setDescription("The user").setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Reason").setRequired(true))
  );
  commands.push(new SlashCommandBuilder().setName("unblacklist").setDescription("Manually remove a user from the blacklist.").addUserOption((o) => o.setName("user").setDescription("The user").setRequired(true)));
  commands.push(
    new SlashCommandBuilder()
      .setName("announce")
      .setDescription("Post an announcement.")
      .addStringOption((o) => o.setName("title").setDescription("Title").setRequired(true))
      .addStringOption((o) => o.setName("content").setDescription("Content").setRequired(true))
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("giveaway-create")
      .setDescription("Create a new giveaway.")
      .addStringOption((o) => o.setName("prize").setDescription("What's being given away").setRequired(true))
      .addIntegerOption((o) => o.setName("duration_hours").setDescription("How long it runs").setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName("description").setDescription("Extra details").setRequired(false))
      .addIntegerOption((o) => o.setName("entry_cost").setDescription("Coins to enter (0 = free)").setRequired(false).setMinValue(0))
      .addStringOption((o) =>
        o
          .setName("min_tier")
          .setDescription("Minimum tier to join")
          .setRequired(false)
          .addChoices({ name: "Bronze", value: "Bronze" }, { name: "Silver", value: "Silver" }, { name: "Gold", value: "Gold" }, { name: "Platinum", value: "Platinum" }, { name: "Mythic", value: "Mythic" })
      )
      .addIntegerOption((o) => o.setName("max_entries").setDescription("Cap on entries per person").setRequired(false).setMinValue(1))
  );
  commands.push(new SlashCommandBuilder().setName("giveaway-list").setDescription("List all active giveaways."));
  commands.push(new SlashCommandBuilder().setName("giveaway-end").setDescription("Manually end a giveaway and select a winner.").addStringOption((o) => o.setName("id").setDescription("Giveaway ID").setRequired(true)));
  commands.push(
    new SlashCommandBuilder()
      .setName("giveaway-cancel")
      .setDescription("Cancel a giveaway and refund entries.")
      .addStringOption((o) => o.setName("id").setDescription("Giveaway ID").setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Reason").setRequired(true))
  );
  commands.push(new SlashCommandBuilder().setName("giveaway-stats").setDescription("View entry breakdown for a giveaway.").addStringOption((o) => o.setName("id").setDescription("Giveaway ID").setRequired(true)));
  commands.push(
    new SlashCommandBuilder()
      .setName("command-override")
      .setDescription("Block a command for a specific role or user.")
      .addSubcommand((sc) =>
        sc
          .setName("block-role")
          .setDescription("Block a command for an entire role")
          .addStringOption((o) => o.setName("command").setDescription("Command name").setRequired(true))
          .addStringOption((o) =>
            o
              .setName("role")
              .setDescription("Role tier")
              .setRequired(true)
              .addChoices(
                { name: "Helper", value: "helper" },
                { name: "Admin", value: "admin" },
                { name: "Moderator", value: "moderator" },
                { name: "God Helper", value: "godHelper" }
              )
          )
          .addStringOption((o) => o.setName("reason").setDescription("Why").setRequired(false))
      )
      .addSubcommand((sc) =>
        sc
          .setName("block-user")
          .setDescription("Block a command for one specific user")
          .addStringOption((o) => o.setName("command").setDescription("Command name").setRequired(true))
          .addUserOption((o) => o.setName("user").setDescription("The user").setRequired(true))
          .addStringOption((o) => o.setName("reason").setDescription("Why").setRequired(false))
      )
      .addSubcommand((sc) =>
        sc
          .setName("unblock")
          .setDescription("Remove a block")
          .addStringOption((o) => o.setName("command").setDescription("Command name").setRequired(true))
          .addStringOption((o) => o.setName("role").setDescription("Role tier (if unblocking a role)").setRequired(false))
          .addUserOption((o) => o.setName("user").setDescription("User (if unblocking a user)").setRequired(false))
      )
      .addSubcommand((sc) => sc.setName("list").setDescription("List active overrides").addStringOption((o) => o.setName("command").setDescription("Filter by command").setRequired(false)))
  );

  commands.push(
    new SlashCommandBuilder()
      .setName("command-rename")
      .setDescription("Change how a command's name is displayed (does not change what you type in Discord).")
      .addSubcommand((sc) =>
        sc
          .setName("set")
          .setDescription("Set a display name")
          .addStringOption((o) => o.setName("command").setDescription("Real command name").setRequired(true))
          .addStringOption((o) => o.setName("display_name").setDescription("New display name").setRequired(true))
      )
      .addSubcommand((sc) =>
        sc.setName("reset").setDescription("Reset to default name").addStringOption((o) => o.setName("command").setDescription("Real command name").setRequired(true))
      )
  );

  // ----------------------------------------------------------------- GOD
  commands.push(
    new SlashCommandBuilder()
      .setName("export-logs")
      .setDescription("Export logs as CSV.")
      .addStringOption((o) =>
        o
          .setName("type")
          .setDescription("What to export")
          .setRequired(true)
          .addChoices({ name: "Orders", value: "orders" }, { name: "Vouches", value: "vouches" }, { name: "Strikes", value: "strikes" }, { name: "Bans", value: "bans" }, { name: "Appeals", value: "appeals" })
      )
      .addStringOption((o) =>
        o
          .setName("range")
          .setDescription("Date range")
          .setRequired(false)
          .addChoices({ name: "Today", value: "today" }, { name: "This Week", value: "week" }, { name: "This Month", value: "month" }, { name: "All Time", value: "all" })
      )
  );
  commands.push(new SlashCommandBuilder().setName("shutdown-bot").setDescription("Gracefully shut down the bot."));
  commands.push(
    new SlashCommandBuilder()
      .setName("maintenance-mode")
      .setDescription("Enable or disable maintenance mode.")
      .addBooleanOption((o) => o.setName("enabled").setDescription("On or off").setRequired(true))
      .addStringOption((o) => o.setName("reason").setDescription("Why (e.g. restock, fix, update)").setRequired(false))
      .addStringOption((o) => o.setName("duration").setDescription('Expected duration, e.g. "2h"').setRequired(false))
  );
  commands.push(
    new SlashCommandBuilder()
      .setName("reset-db")
      .setDescription("Log confirmed intent to reset the database (does not execute a drop).")
      .addStringOption((o) => o.setName("confirm").setDescription('Type exactly "CONFIRM RESET"').setRequired(true))
  );
  commands.push(new SlashCommandBuilder().setName("emergency-lock").setDescription("Lock down the entire server immediately."));
  commands.push(
    new SlashCommandBuilder()
      .setName("reset-user")
      .setDescription("Reset a specific field on a user's record.")
      .addUserOption((o) => o.setName("user").setDescription("The user").setRequired(true))
      .addStringOption((o) =>
        o
          .setName("field")
          .setDescription("What to reset")
          .setRequired(true)
          .addChoices(
            { name: "Coins", value: "coins" },
            { name: "Robux purchase history", value: "robux-history" },
            { name: "Message count", value: "message-count" },
            { name: "Strikes", value: "strikes" },
            { name: "Referral earnings", value: "referral-earnings" },
            { name: "All of the above", value: "all" }
          )
      )
  );
  commands.push(new SlashCommandBuilder().setName("set-prefix").setDescription("Change the bot's prefix-command trigger.").addStringOption((o) => o.setName("prefix").setDescription("New prefix (1-3 characters, no spaces)").setRequired(true)));
  commands.push(
    new SlashCommandBuilder()
      .setName("stock-update")
      .setDescription("Set or adjust the current Robux stock amount.")
      .addStringOption((o) => o.setName("mode").setDescription("set or add").setRequired(true).addChoices({ name: "Set to exact amount", value: "set" }, { name: "Add/subtract from current", value: "add" }))
      .addIntegerOption((o) => o.setName("amount").setDescription("Amount (negative allowed with 'add' to subtract)").setRequired(true))
  );

  return commands.map((c) => c.toJSON());
}

module.exports = { buildCommandDefinitions };
