const { EmbedBuilder } = require("discord.js");
const { success, error, info } = require("../config");
const { StaffDuty, DutyAssignment, User } = require("../../database/schemas");

/**
 * Bot-side mirror of the website's duty assignment system
 * (database/schemas.ts's StaffDuty/DutyAssignment) — same 3 collections,
 * so a duty assigned from Discord shows up on the website's /admin/duties
 * and public /duty-board instantly, and vice versa. Three tiers, per
 * user's spec:
 *   /duty-board   (user)  — anyone checks who does what
 *   /my-duties    (admin) — a staffer checks their OWN assignments
 *   /duty-assign  (god)   — assign/unassign staff to duties
 */

async function handleDutyBoardCommand(interaction) {
  await interaction.deferReply();

  const duties = await StaffDuty.find({}).sort({ name: 1 });
  if (duties.length === 0) {
    await interaction.editReply({ embeds: [info("Nothing assigned yet.")] });
    return;
  }

  const assignments = await DutyAssignment.find({});
  const discordIds = [...new Set(assignments.map((a) => a.discordId))];
  const users = await User.find({ discordId: { $in: discordIds } }).select("discordId discordUsername");
  const nameMap = new Map(users.map((u) => [u.discordId, u.discordUsername]));

  const embed = new EmbedBuilder().setTitle("Duty Board").setColor(0x10b981);
  for (const d of duties) {
    const assignees = assignments
      .filter((a) => a.dutyKey === d.dutyKey)
      .map((a) => nameMap.get(a.discordId) || "staff");
    embed.addFields({
      name: d.name,
      value: `${d.description}\n**${assignees.length > 0 ? assignees.join(", ") : "unassigned"}**`,
    });
  }

  await interaction.editReply({ embeds: [embed] });
}

async function handleMyDutiesCommand(interaction) {
  await interaction.deferReply({ ephemeral: true });

  const assignments = await DutyAssignment.find({ discordId: interaction.user.id });
  if (assignments.length === 0) {
    await interaction.editReply({ embeds: [info("You're not assigned to any duties right now.")] });
    return;
  }

  const duties = await StaffDuty.find({ dutyKey: { $in: assignments.map((a) => a.dutyKey) } });

  const embed = new EmbedBuilder().setTitle("Your Duties").setColor(0x10b981);
  for (const d of duties) {
    embed.addFields({ name: `${d.name} (${d.dangerLevel})`, value: d.description });
  }

  await interaction.editReply({ embeds: [embed] });
}

/**
 * /duty-assign subcommands: list, create, assign, unassign, delete.
 * God-tier only (CommandPermission gates this at the router level before
 * this even runs) — matches the website's duty editor's own bar, since
 * defining who's responsible for what is a permission-adjacent decision.
 */
async function handleDutyAssignCommand(interaction) {
  const sub = interaction.options.getSubcommand();

  if (sub === "list") {
    await interaction.deferReply({ ephemeral: true });
    const duties = await StaffDuty.find({}).sort({ name: 1 });
    if (duties.length === 0) {
      await interaction.editReply({ embeds: [info("No duties defined yet. Use `/duty-assign create` to add one.")] });
      return;
    }
    const embed = new EmbedBuilder().setTitle("All Duties").setColor(0x10b981);
    for (const d of duties) {
      embed.addFields({ name: `${d.name} — ${d.dangerLevel}`, value: `\`${d.dutyKey}\`: ${d.description}` });
    }
    await interaction.editReply({ embeds: [embed] });
    return;
  }

  if (sub === "create") {
    const dutyKey = interaction.options.getString("key", true);
    const name = interaction.options.getString("name", true);
    const description = interaction.options.getString("description", true);
    const dangerLevel = interaction.options.getString("danger", true);

    await interaction.deferReply({ ephemeral: true });
    const existing = await StaffDuty.findOne({ dutyKey });
    if (existing) {
      await interaction.editReply({ embeds: [error(`Duty \`${dutyKey}\` already exists.`)] });
      return;
    }
    await StaffDuty.create({ dutyKey, name, description, dangerLevel });
    await interaction.editReply({ embeds: [success(`Created duty "${name}" (\`${dutyKey}\`, ${dangerLevel} danger).`)] });
    return;
  }

  if (sub === "assign" || sub === "unassign") {
    const dutyKey = interaction.options.getString("key", true);
    const target = interaction.options.getUser("user", true);

    await interaction.deferReply({ ephemeral: true });
    const duty = await StaffDuty.findOne({ dutyKey });
    if (!duty) {
      await interaction.editReply({ embeds: [error(`Duty \`${dutyKey}\` doesn't exist. Check \`/duty-assign list\`.`)] });
      return;
    }

    if (sub === "assign") {
      await DutyAssignment.findOneAndUpdate(
        { dutyKey, discordId: target.id },
        { dutyKey, discordId: target.id, assignedBy: interaction.user.id, assignedAt: new Date() },
        { upsert: true }
      );
      await interaction.editReply({ embeds: [success(`Assigned ${target.username} to "${duty.name}".`)] });
    } else {
      await DutyAssignment.deleteOne({ dutyKey, discordId: target.id });
      await interaction.editReply({ embeds: [success(`Unassigned ${target.username} from "${duty.name}".`)] });
    }
    return;
  }

  if (sub === "delete") {
    const dutyKey = interaction.options.getString("key", true);
    await interaction.deferReply({ ephemeral: true });
    const duty = await StaffDuty.findOne({ dutyKey });
    if (!duty) {
      await interaction.editReply({ embeds: [error(`Duty \`${dutyKey}\` doesn't exist.`)] });
      return;
    }
    await StaffDuty.deleteOne({ dutyKey });
    await DutyAssignment.deleteMany({ dutyKey });
    await interaction.editReply({ embeds: [success(`Deleted duty "${duty.name}" and all its assignments.`)] });
    return;
  }
}

module.exports = {
  handleDutyBoardCommand,
  handleMyDutiesCommand,
  handleDutyAssignCommand,
};
