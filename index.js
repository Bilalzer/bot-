const { Client, GatewayIntentBits, Events, Partials, REST, Routes, SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');

// ⚠️ Remplace par ton Token secret réinitialisé
const TOKEN = 'MTU3MDA1MDQzMDQ5MzM5MzAwNw.G21jCT.H6AGaPPXwPIK55N4YJUgl51mZJSYajnmsIY0Pk'

// Ton ID Discord (Seul utilisateur autorisé pour /say et !say)
const OWNER_ID = '710969639974207630';

// Remplace par l'ID du message des rôles une fois qu'il est posté sur Discord
const ROLES_MESSAGE_ID = 'ID_DU_MESSAGE_ICI';

// Associations Emoji -> Nom exact du rôle sur ton serveur Discord
const REACTION_ROLES = {
  // Rangs
  '💎': 'Diamant',
  '🟢': 'Émeraude',
  '🔵': 'Platine',
  '🥇': 'Gold',
  '🥈': 'Silver',
  '🥉': 'Bronze',
  '⚫': 'Iron',

  // Lanes / Postes
  '🗡️': 'Top',
  '🌲': 'Jungle',
  '🧙': 'Mid',
  '🏹': 'Adc',
  '🛡️': 'Support',
};

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

// -------------------------------------------------------------
// 1. DÉFINITION DES COMMANDES SLASH
// -------------------------------------------------------------
const commands = [
  // Commande /say (Propriétaire uniquement)
  new SlashCommandBuilder()
    .setName('say')
    .setDescription('Fait parler le bot à ta place (Propriétaire uniquement)')
    .addStringOption(option =>
      option.setName('message')
        .setDescription('Le message que le bot doit envoyer')
        .setRequired(true)
    ),

  // Commande /clear
  new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Supprime un nombre spécifique de messages')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(option =>
      option.setName('nombre')
        .setDescription('Nombre de messages à supprimer (1 à 100)')
        .setRequired(true)
    ),

  // Commande /kick
  new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Expulser un membre du serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addUserOption(option =>
      option.setName('membre')
        .setDescription('Le membre à expulser')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('raison')
        .setDescription('Raison de l\'expulsion')
        .setRequired(false)
    ),

  // Commande /ban
  new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Bannir un membre du serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption(option =>
      option.setName('membre')
        .setDescription('Le membre à bannir')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('raison')
        .setDescription('Raison du ban')
        .setRequired(false)
    ),
].map(command => command.toJSON());

// -------------------------------------------------------------
// 2. INITIALISATION & ENREGISTREMENT DES COMMANDES SLASH
// -------------------------------------------------------------
client.once(Events.ClientReady, async (readyClient) => {
  console.log(`Connecté en tant que ${readyClient.user.tag} !`);

  const rest = new REST({ version: '10' }).setToken(TOKEN);
  try {
    await rest.put(
      Routes.applicationCommands(readyClient.user.id),
      { body: commands }
    );
    console.log('Commandes Slash enregistrées avec succès !');
  } catch (error) {
    console.error('Erreur lors de l\'enregistrement des commandes :', error);
  }
});

// -------------------------------------------------------------
// 3. AUTO-ROLE À L'ARRIVÉE DES NOUVEAUX (Rôle "Humain")
// -------------------------------------------------------------
client.on(Events.GuildMemberAdd, async (member) => {
  try {
    const role = member.guild.roles.cache.find(r => r.name === 'Humain');
    if (role) {
      await member.roles.add(role);
      console.log(`Rôle "Humain" attribué automatiquement à ${member.user.tag}`);
    } else {
      console.log('Le rôle "Humain" est introuvable sur le serveur.');
    }
  } catch (error) {
    console.error('Erreur lors de l\'attribution du rôle Humain :', error);
  }
});

// -------------------------------------------------------------
// 4. PREMIER MOYEN : PARLER VIA LE TEXTE (!say) + ÉMOJIS AUTO
// -------------------------------------------------------------
client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot || message.author.id !== OWNER_ID) return;

  if (message.content.startsWith('!say ')) {
    const textToSay = message.content.slice(5).trim();
    if (!textToSay) return;

    await message.delete().catch(() => {});
    const sentMessage = await message.channel.send(textToSay);

    if (textToSay.toLowerCase().includes('role') || textToSay.toLowerCase().includes('rôle')) {
      console.log(`Ajout automatique des réactions sous le message (ID: ${sentMessage.id})...`);
      for (const emoji of Object.keys(REACTION_ROLES)) {
        await sentMessage.react(emoji).catch(err => console.error(`Erreur réaction ${emoji}:`, err));
      }
      console.log(`Copie cet ID dans ton code pour ROLES_MESSAGE_ID : ${sentMessage.id}`);
    }
  }
});

// -------------------------------------------------------------
// 5. AJOUT / RETRAIT DE RÔLES PAR RÉACTION
// -------------------------------------------------------------
client.on(Events.MessageReactionAdd, async (reaction, user) => {
  if (user.bot) return;

  if (reaction.partial) {
    try { await reaction.fetch(); } catch (err) { return; }
  }

  if (reaction.message.id !== ROLES_MESSAGE_ID) return;

  const roleName = REACTION_ROLES[reaction.emoji.name];
  if (!roleName) return;

  const guild = reaction.message.guild;
  const member = await guild.members.fetch(user.id);
  const role = guild.roles.cache.find(r => r.name === roleName);

  if (role) {
    await member.roles.add(role);
    console.log(`Rôle ${role.name} ajouté à ${user.tag}`);
  }
});

client.on(Events.MessageReactionRemove, async (reaction, user) => {
  if (user.bot) return;

  if (reaction.partial) {
    try { await reaction.fetch(); } catch (err) { return; }
  }

  if (reaction.message.id !== ROLES_MESSAGE_ID) return;

  const roleName = REACTION_ROLES[reaction.emoji.name];
  if (!roleName) return;

  const guild = reaction.message.guild;
  const member = await guild.members.fetch(user.id);
  const role = guild.roles.cache.find(r => r.name === roleName);

  if (role) {
    await member.roles.remove(role);
    console.log(`Rôle ${role.name} retiré à ${user.tag}`);
  }
});

// -------------------------------------------------------------
// 6. GESTION DES COMMANDES SLASH (/say, /clear, /kick, /ban)
// -------------------------------------------------------------
client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const { commandName, options, user } = interaction;

  // --- /say (Propriétaire uniquement) ---
  if (commandName === 'say') {
    if (user.id !== OWNER_ID) {
      return interaction.reply({
        content: '❌ Seul le propriétaire du bot peut utiliser cette commande !',
        flags: MessageFlags.Ephemeral
      });
    }

    const textToSay = options.getString('message');
    await interaction.reply({ content: 'Message envoyé avec succès !', flags: MessageFlags.Ephemeral });
    const sentMessage = await interaction.channel.send(textToSay);

    if (textToSay.toLowerCase().includes('role') || textToSay.toLowerCase().includes('rôle')) {
      for (const emoji of Object.keys(REACTION_ROLES)) {
        await sentMessage.react(emoji).catch(err => console.error(`Erreur réaction ${emoji}:`, err));
      }
      console.log(`Copie cet ID dans ton code pour ROLES_MESSAGE_ID : ${sentMessage.id}`);
    }
  }

  // --- /clear ---
  if (commandName === 'clear') {
    const amount = options.getInteger('nombre');
    if (amount < 1 || amount > 100) {
      return interaction.reply({ content: 'Veuillez indiquer un nombre entre 1 et 100.', flags: MessageFlags.Ephemeral });
    }

    try {
      const deleted = await interaction.channel.bulkDelete(amount, true);
      await interaction.reply({ content: `🧹 **${deleted.size}** messages supprimés.`, flags: MessageFlags.Ephemeral });
    } catch (err) {
      await interaction.reply({ content: 'Impossible de supprimer des messages datant de plus de 14 jours.', flags: MessageFlags.Ephemeral });
    }
  }

  // --- /kick ---
  if (commandName === 'kick') {
    const member = options.getMember('membre');
    const reason = options.getString('raison') || 'Aucune raison fournie';

    if (!member || !member.kickable) {
      return interaction.reply({ content: 'Impossible d\'expulser ce membre.', flags: MessageFlags.Ephemeral });
    }

    await member.kick(reason);
    await interaction.reply({ content: `🚪 **${member.user.tag}** a été expulsé. Raison : ${reason}` });
  }

  // --- /ban ---
  if (commandName === 'ban') {
    const member = options.getMember('membre');
    const reason = options.getString('raison') || 'Aucune raison fournie';

    if (!member || !member.bannable) {
      return interaction.reply({ content: 'Impossible de bannir ce membre.', flags: MessageFlags.Ephemeral });
    }

    await member.ban({ reason });
    await interaction.reply({ content: `🔨 **${member.user.tag}** a été banni. Raison : ${reason}` });
  }
});

// Mini-serveur web pour garder le bot éveillé 24/7 sur Render
const express = require('express');
const app = express();
const port = process.env.PORT || 3000;

app.get('/', (req, res) => res.send('Bot Ultimate Gohan est en ligne 24/7 !'));
app.listen(port, () => console.log(`Serveur web actif sur le port ${port}`));

client.login(TOKEN);