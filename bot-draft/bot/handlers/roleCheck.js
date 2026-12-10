/**
 * bot/handlers/roleCheck.js
 * ============================================================================
 * The single gate every command passes through before executing. Three
 * independent checks happen here, in order, and any one of them can block
 * execution:
 *
 * 1. Blacklist check — 3+ strikes means most commands are blocked outright,
 *    regardless of role (a blacklisted Admin, if that ever happened, still
 *    can't place orders — blacklist is a user-state check, not a role gate).
 * 2. Strike-based privilege loss — 1-2 strikes disable specific commands
 *    per CONFIG.strikePrivilegeLoss without a full blacklist.
 * 3. Role hierarchy check — does the member's highest staff role meet the
 *    command's minimum requirement.
 *
 * Every command file calls `await guardCommand(interaction, "command-name")`
 * as its first line. It returns null if the command may proceed, or a
 * reply-ready embed + ephemeral flag if it should be blocked — the command
 * file is responsible for actually sending that reply and returning, this
 * function never replies to the interaction itself, so it stays reusable
 * across slash commands, prefix commands, and buttons alike.
 * ========================================================================= */

const { CONFIG, error, warning } = require("../config");
const { hasPermission, getHighestRole, getRequiredRole } = require("../utils");

/**
 * @param {import('discord.js').GuildMember} member
 * @param {string} commandName - must match a key in CONFIG.commandPermissions
 * @param {object} userDoc - the Mongo User document for this member (or null
 *   if none exists yet — commands that require a User doc should create one
 *   before calling this, since roleCheck doesn't create documents itself)
 * @returns {Promise<{blocked: boolean, embed?: object, ephemeral?: boolean}>}
 */
async function guardCommand(member, commandName, userDoc) {
  // --- 1. Blacklist check ---
  // Uses the Blacklist collection rather than just checking vouchStrikes >= 3,
  // because a strike-count reset via /remove-strike should also clear an
  // active blacklist record — the two are related but not the same source
  // of truth, so we check the actual Blacklist document.
  if (userDoc) {
    const { Blacklist } = require("../../database/schemas");
    const blacklistEntry = await Blacklist.findOne({ userId: userDoc.discordId });
    if (blacklistEntry && blacklistEntry.appealStatus !== "approved") {
      // Blacklist blocks everything except the commands a blacklisted user
      // needs to contest it or get basic info — appeal, help, status.
      const exemptCommands = ["appeal", "help", "commands", "status", "profile"];
      if (!exemptCommands.includes(commandName)) {
        return {
          blocked: true,
          ephemeral: true,
          embed: error("You're currently blacklisted and can't use this command.", {
            fields: [
              { name: "Reason", value: blacklistEntry.reason },
              { name: "What you can do", value: "Use `/appeal` to contest this decision." },
            ],
          }),
        };
      }
    }
  }

  // --- 2. Strike-based privilege loss ---
  if (userDoc && userDoc.vouchStrikes > 0) {
    const strikeLevel = Math.min(userDoc.vouchStrikes, 3);
    const lossConfig = CONFIG.strikePrivilegeLoss[strikeLevel];
    if (lossConfig && lossConfig.lostCommands.includes(commandName)) {
      return {
        blocked: true,
        ephemeral: true,
        embed: warning("This command is currently unavailable to you.", {
          fields: [
            { name: "Strikes", value: `${userDoc.vouchStrikes}/3` },
            { name: "Why", value: lossConfig.warning },
          ],
        }),
      };
    }
  }

  // --- 3. Role hierarchy + override check ---
  const required = await getRequiredRole(commandName);
  if (!required) {
    // Fail closed — see hasPermission()'s matching comment in utils.js.
    return {
      blocked: true,
      ephemeral: true,
      embed: error(`\`${commandName}\` has no permission entry and can't be run.`, {
        fields: [{ name: "Detail", value: "Contact a God-tier admin to configure this command." }],
      }),
    };
  }

  // hasPermission is now ALWAYS called, even for "user"-tier commands —
  // this is deliberate. hasPermission internally checks CommandOverride
  // blocks BEFORE checking role tier, and a "user"-tier command must still
  // be blockable for one specific troublesome account. Short-circuiting
  // past hasPermission for required === "user" (the old behavior) would
  // have made every user-tier command permanently un-blockable, silently
  // defeating the entire override system for the majority of commands.
  if (!(await hasPermission(member, commandName))) {
    return {
      blocked: true,
      ephemeral: true,
      embed: error("You don't have permission to use this command.", {
        fields: [
          { name: "Required role", value: required },
          { name: "Your role", value: getHighestRole(member) },
        ],
      }),
    };
  }

  return { blocked: false };
}

/**
 * Convenience wrapper for slash command handlers: runs guardCommand, and if
 * blocked, sends the ephemeral reply itself and returns true (caller should
 * `if (await guardAndReply(...)) return;`). If not blocked, returns false
 * and sends nothing, letting the command proceed.
 */
async function guardAndReply(interaction, commandName, userDoc) {
  const result = await guardCommand(interaction.member, commandName, userDoc);
  if (result.blocked) {
    await interaction.reply({ embeds: [result.embed], ephemeral: result.ephemeral !== false });
    return true;
  }
  return false;
}

module.exports = {
  guardCommand,
  guardAndReply,
};
